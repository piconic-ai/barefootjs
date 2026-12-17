import ts from 'typescript'
import { isAssignmentTarget, isTransparentWrapper } from './assignment-target.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { isArrayIterationCallee, runsInPlace } from './in-place-function.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import { readLiteralMember, staticConstValue, staticIndexKey } from './static-const-member.ts'
import type { ConstantInfo } from './types.ts'

type MemberAccess = ts.PropertyAccessExpression | ts.ElementAccessExpression
type Call = ts.CallExpression | ts.NewExpression
type ScopeOf = (id: ts.Identifier) => ts.Node | undefined

export function memberAccess(node: ts.Node): node is MemberAccess {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
}

export function memberKey(access: MemberAccess): string | null {
  if (ts.isPropertyAccessExpression(access)) return access.name.text
  const key = unwrap(access.argumentExpression)
  return ts.isStringLiteralLike(key) || ts.isNumericLiteral(key) ? key.text : null
}

function unwrap(expr: ts.Expression): ts.Expression {
  while (isTransparentWrapper(expr)) expr = expr.expression
  return expr
}

const MUTATING_METHODS = new Set([
  'push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin',
  'set', 'add', 'delete', 'clear',
])
const MUTATING_CALLS = new Set(['Object.assign', 'Object.defineProperty', 'Object.setPrototypeOf', 'Reflect.set'])
const STORE_ARGUMENT_OFFSETS = new Map([
  ['push', 0], ['unshift', 0], ['splice', 2], ['fill', 0], ['set', 1], ['add', 0],
])
const COLLECTION_CONSTRUCTORS = new Set(['Map', 'Set'])
const READ_ONLY_CALLS = new Set(['Object.keys', 'Object.freeze', 'JSON.stringify', 'Array.isArray', 'structuredClone'])

function globalCalleeName(call: Call, scopeOf: ScopeOf): string | undefined {
  const callee = unwrap(call.expression)
  if (ts.isIdentifier(callee) && !scopeOf(callee)) return callee.text
  if (!memberAccess(callee)) return
  const namespace = unwrap(callee.expression)
  const key = memberKey(callee)
  if (key !== null && ts.isIdentifier(namespace) && !scopeOf(namespace)) return `${namespace.text}.${key}`
}

export function argumentCall(value: ts.Expression): Call | undefined {
  const argument = ts.isSpreadElement(value.parent) ? value.parent : value
  const call = argument.parent
  if ((ts.isCallExpression(call) || ts.isNewExpression(call)) && call.arguments?.includes(argument)) return call
}

export function mutatingArgument(call: Call, value: ts.Expression, scopeOf: ScopeOf): boolean {
  return MUTATING_CALLS.has(globalCalleeName(call, scopeOf) ?? '') &&
    (call.arguments?.[0] === value || call.arguments?.[0] === value.parent)
}

export function mutatingMethod(access: MemberAccess): boolean {
  const method = memberKey(access)
  let callee: ts.Expression = access
  while (isTransparentWrapper(callee.parent)) callee = callee.parent
  return method !== null && MUTATING_METHODS.has(method) &&
    ts.isCallExpression(callee.parent) && callee.parent.expression === callee
}

export function writesMember(value: MemberAccess): boolean {
  let target: ts.Expression = value
  while (isTransparentWrapper(target.parent)) target = target.parent
  return ts.isDeleteExpression(target.parent) || isAssignmentTarget(value)
}

interface Binding {
  root?: Reference
  reassigned?: true
  aliases: Reference[]
}

type Reference = {
  origin: ConstantInfo
  kind: 'root' | 'member' | 'container-of-members' | 'unknown'
  depth: number
  literal?: ParsedExpr
  direct: boolean
  destructures: readonly ts.VariableDeclaration[]
}

type References = readonly Reference[]
type Storage = ConstantInfo | ParsedExpr
interface AliasMap {
  binding: (id: ts.Identifier) => Binding | undefined
  scope: (id: ts.Identifier) => ts.Node | undefined
  cache: WeakMap<ts.Expression, References>
  stores: Map<Storage, Map<string | null, Reference[]>>
}

function isScalar(value: ParsedExpr | undefined): boolean {
  return value?.kind === 'literal' || (value?.kind === 'identifier' && value.name === 'undefined') ||
    (value?.kind === 'unary' && staticIndexKey(value) !== null)
}

export function isAggregateLiteral(constant: ConstantInfo): boolean {
  return constant.parsed?.kind === 'object-literal' || constant.parsed?.kind === 'array-literal'
}

/**
 * A reference describes what storage an expression can reach, relative to
 * each tracked binding. The empty set is the scalar case: no reference to
 * tracked storage survives a scalar read, arithmetic, or string construction.
 *
 * A root names the original object. A member names storage under that
 * object. A container-of-members owns its slots, but its elements still
 * reach shared storage. Depth counts fresh slots on the path to that
 * storage, so entries add a second slot and destructuring consumes slots
 * just like member reads. A write changes the receiver of a slot, while
 * escaping a container exposes all its members.
 *
 * Unknown references keep their possible origins, without trusting a
 * literal member value. A store joins the values that a destination slot
 * may hold, including through aliases of that destination. A populated
 * slot no longer proves a scalar merely because its initializer did.
 *
 * classifyWriteTarget and classifyEscape decide whether folded storage
 * can change. Module emission also keeps syntactically rooted writes,
 * including when the receiver has no surviving reference to folded storage.
 */
function classifyReference(expr: ts.Expression, aliasMap: AliasMap): References {
  const value = unwrap(expr)
  const cached = aliasMap.cache.get(value)
  if (cached) return cached
  const refs = expressionReferences(value, aliasMap)
  aliasMap.cache.set(value, refs)
  return refs
}

function expressionReferences(value: ts.Expression, map: AliasMap): References {
  if (ts.isIdentifier(value)) return bindingReferences(map.binding(value))
  if (memberAccess(value)) return project(classifyReference(value.expression, map), memberKey(value), map)
  if (ts.isArrayLiteralExpression(value)) return value.elements.flatMap(item => literalEntry(item, map))
  if (ts.isObjectLiteralExpression(value)) return value.properties.flatMap(item => objectEntry(item, map))
  if (ts.isCallExpression(value) || ts.isNewExpression(value)) return callResult(value, map)
  if (ts.isConditionalExpression(value)) {
    return [...classifyReference(value.whenTrue, map), ...classifyReference(value.whenFalse, map)]
  }
  if (ts.isBinaryExpression(value)) return binaryResult(value, map)
  return []
}

function bindingReferences(binding: Binding | undefined): References {
  if (!binding) return []
  const root = binding.root
  const refs = root && !isScalar(root.literal) ? [root, ...binding.aliases] : binding.aliases
  return binding.reassigned ? refs.map(unknownReference) : refs
}

function binaryResult(value: ts.BinaryExpression, map: AliasMap): References {
  switch (value.operatorToken.kind) {
    case ts.SyntaxKind.BarBarToken:
    case ts.SyntaxKind.AmpersandAmpersandToken:
    case ts.SyntaxKind.QuestionQuestionToken:
      return [...classifyReference(value.left, map), ...classifyReference(value.right, map)]
    case ts.SyntaxKind.EqualsToken:
    case ts.SyntaxKind.CommaToken:
      return classifyReference(value.right, map)
    default:
      return []
  }
}

function objectEntry(item: ts.ObjectLiteralElementLike, map: AliasMap): References {
  if (ts.isSpreadAssignment(item)) return copyMembers(classifyReference(item.expression, map), map)
  if (ts.isPropertyAssignment(item)) return literalEntry(item.initializer, map)
  if (ts.isShorthandPropertyAssignment(item)) return literalEntry(item.name, map)
  if (ts.isGetAccessorDeclaration(item) && item.body) return box(returnReferences(item.body, map))
  return []
}

function literalEntry(item: ts.Expression, map: AliasMap): References {
  if (ts.isSpreadElement(item)) return copyMembers(classifyReference(item.expression, map), map)
  return box(classifyReference(item, map))
}

function unknownReference(ref: Reference): Reference {
  return { ...ref, kind: 'unknown', depth: 0, literal: undefined }
}

function box(refs: References, levels = 1): References {
  return refs.map(ref => {
    const depth = ref.depth + levels
    // Recursive aliases may wrap themselves. Widen to unknown at finite depth.
    if (depth > 8) return unknownReference(ref)
    return { ...ref, kind: 'container-of-members', depth, direct: false }
  })
}

function storageOf(ref: Reference): Storage | undefined {
  if (ref.kind === 'root') return ref.literal ?? ref.origin
  if (ref.kind === 'member') return ref.literal
}

function project(refs: References, key: string | null, map: AliasMap): References {
  return refs.flatMap(ref => {
    const storage = storageOf(ref)
    const slots = storage && map.stores.get(storage)
    const written = key === null ? slots?.values() : [slots?.get(key), slots?.get(null)]
    const stored = [...written ?? []].filter(values => values !== undefined)
    if (!stored.length) return projectOne(ref, key)
    // Keep previous members too: the store may be conditional.
    return [...stored.flat(), ...projectOne(ref, key), unknownReference(ref)]
  })
}

function projectOne(ref: Reference, key: string | null): References {
  if (ref.depth > 0) {
    const depth = ref.depth - 1
    return [{ ...ref, depth, kind: depth ? 'container-of-members' : 'member' }]
  }
  if (!ref.literal || ref.kind === 'unknown') return [unknownReference(ref)]
  if (key === null) return unknownMember(ref)
  const member = readLiteralMember(ref.literal, key)
  if (member?.kind !== 'value') return [unknownReference(ref)]
  if (isScalar(member.expr)) return []
  return [{ ...ref, kind: 'member', literal: member.expr }]
}

function unknownMember(ref: Reference): References {
  const literal = ref.literal
  if (literal?.kind === 'array-literal' && literal.elements.every(isScalar)) return []
  if (literal?.kind === 'object-literal' && literal.properties.every(p =>
    p.kind === 'prop' && p.key !== '__proto__' && isScalar(p.value))) return []
  return [unknownReference(ref)]
}

function copyMembers(refs: References, map: AliasMap, levels = 1): References {
  return box(project(refs, null, map), levels)
}

function callResult(call: Call, map: AliasMap): References {
  const name = globalCalleeName(call, map.scope)
  const args = call.arguments ?? []
  const first = () => args[0] ? classifyReference(args[0], map) : []
  switch (name) {
    case 'Object.values':
      return copyMembers(first(), map)
    case 'Object.entries':
      return copyMembers(first(), map, 2)
    case 'Object.assign':
      return assignResult(args, map)
    case 'Object.freeze':
      return first()
    case 'Map':
      return box(project(project(first(), null, map), '1', map))
    case 'Set':
      return copyMembers(first(), map)
  }
  if (name && READ_ONLY_CALLS.has(name)) return []
  const callee = unwrap(call.expression)
  if (ts.isCallExpression(call) && memberAccess(callee)) return methodResult(call, callee, map)
  return args.flatMap(arg => classifyReference(arg, map).map(unknownReference))
}

function assignResult(args: readonly ts.Expression[], map: AliasMap): References {
  const target = args[0] ? classifyReference(args[0], map) : []
  return [...target, ...args.slice(1).flatMap(arg => copyMembers(classifyReference(arg, map), map))]
}

const COPYING_METHODS = new Set(['values', 'slice', 'filter', 'toSorted', 'splice'])
const MEMBER_METHODS = new Set(['get', 'at', 'find', 'findLast', 'pop', 'shift'])
const RECEIVER_METHODS = new Set(['sort', 'reverse', 'fill', 'copyWithin', 'set', 'add'])

function methodResult(call: ts.CallExpression, callee: MemberAccess, map: AliasMap): References {
  const receiver = classifyReference(callee.expression, map)
  const key = memberKey(callee) ?? ''
  if (COPYING_METHODS.has(key)) return copyMembers(receiver, map)
  if (MEMBER_METHODS.has(key)) return project(receiver, null, map)
  if (RECEIVER_METHODS.has(key)) return receiver
  switch (key) {
    case 'concat':
      return [...copyMembers(receiver, map), ...call.arguments.flatMap(arg => concatArgument(arg, map))]
    case 'map':
      return box(callbackResult(call, map))
    case 'reduce':
    case 'reduceRight':
      return callbackResult(call, map)
    default:
      return []
  }
}

function concatArgument(arg: ts.Expression, map: AliasMap): References {
  if (ts.isSpreadElement(arg)) return copyMembers(classifyReference(arg.expression, map), map)
  const refs = classifyReference(arg, map)
  return [...box(refs), ...copyMembers(refs, map)]
}

type Callback = ts.ArrowFunction | ts.FunctionExpression

function callbackOf(call: Call): Callback | undefined {
  const arg = call.arguments?.[0]
  const value = arg && unwrap(arg)
  if (value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) return value
}

function callbackResult(call: Call, map: AliasMap): References {
  const callback = callbackOf(call)
  if (!callback) return []
  if (!ts.isBlock(callback.body)) return classifyReference(callback.body, map)
  return returnReferences(callback.body, map)
}

function returnReferences(body: ts.Block, map: AliasMap): References {
  const refs: Reference[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isReturnStatement(node) && node.expression) refs.push(...classifyReference(node.expression, map))
    else ts.forEachChild(node, visit)
  }
  visit(body)
  return refs
}

function classifyWriteTarget(target: ts.Expression, aliasMap: AliasMap): References {
  return classifyReference(target, aliasMap).filter(ref => ref.depth === 0)
}

function classifyEscape(arg: ts.Expression, call: Call, aliasMap: AliasMap): References {
  const name = globalCalleeName(call, aliasMap.scope)
  if (name && (MUTATING_CALLS.has(name) || COLLECTION_CONSTRUCTORS.has(name))) return []
  if (name === 'Object.values' || name === 'Object.entries') return []
  if (name && READ_ONLY_CALLS.has(name) && call.arguments?.length === 1) return []
  const callee = unwrap(call.expression)
  if (memberAccess(callee) && handlesArgumentInPlace(callee, arg, call, aliasMap)) return []
  const refs = ts.isSpreadElement(arg)
    ? project(classifyReference(arg.expression, aliasMap), null, aliasMap)
    : classifyReference(arg, aliasMap)
  return escapedStores(refs, aliasMap)
}

function handlesArgumentInPlace(callee: MemberAccess, arg: ts.Expression, call: Call, map: AliasMap): boolean {
  // Inline callbacks are analyzed at their lexical parameter bindings.
  if (isArrayIterationCallee(callee) && callbackOf(call) === unwrap(arg)) return true
  const offset = STORE_ARGUMENT_OFFSETS.get(memberKey(callee) ?? '')
  if (offset === undefined || call.arguments!.indexOf(arg) < offset) return false
  // A method on an unproven receiver may invoke code with the argument.
  return classifyReference(callee.expression, map).some(ref => ref.literal?.kind === 'array-literal' && !ref.depth)
}

function escapedStores(refs: References, map: AliasMap): References {
  const escaped = [...refs]
  const seen = new Set<Storage>()
  const visit = (storage: Storage): void => {
    if (seen.has(storage)) return
    seen.add(storage)
    for (const slot of map.stores.get(storage)?.values() ?? []) {
      escaped.push(...slot)
      slot.forEach(visitRef)
    }
    if (!('kind' in storage)) return
    if (storage.kind === 'array-literal') storage.elements.forEach(visit)
    if (storage.kind === 'object-literal') storage.properties.forEach(prop => visit(prop.kind === 'prop' ? prop.value : prop.expr))
  }
  const visitRef = (ref: Reference): void => {
    const storage = storageOf(ref) ?? ref.literal
    if (storage) visit(storage)
  }
  refs.forEach(visitRef)
  return escaped
}

interface AliasEdge {
  binding: Binding
  read: () => References
  destructure?: ts.VariableDeclaration
}

interface Store {
  destination: ts.Expression
  key: string | null
  read: () => References
}

function bindPattern(name: ts.BindingName, read: () => References, edges: AliasEdge[], map: AliasMap, destructure?: ts.VariableDeclaration): void {
  if (ts.isIdentifier(name)) {
    const binding = map.binding(name)
    if (binding) edges.push({ binding, read, destructure })
    return
  }
  name.elements.forEach((element, index) => {
    if (!ts.isBindingElement(element)) return
    const key = bindingKey(element, ts.isArrayBindingPattern(name) ? String(index) : null)
    bindPattern(element.name, () => bindingElementValue(element, key, read(), map), edges, map, destructure)
  })
}

function bindingKey(element: ts.BindingElement, index: string | null): string | null {
  if (index !== null) return index
  const name = element.propertyName ?? element.name
  return propertyKey(name)
}

function propertyKey(name: ts.Node): string | null {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : null
}

function bindingElementValue(element: ts.BindingElement, key: string | null, refs: References, map: AliasMap): References {
  if (element.dotDotDotToken) return copyMembers(refs, map)
  const projected = project(refs, key, map)
  return element.initializer ? [...projected, ...classifyReference(element.initializer, map)] : projected
}

function variableEdge(node: ts.VariableDeclaration, sourceFile: ts.SourceFile, edges: AliasEdge[], map: AliasMap): void {
  if (node.initializer) {
    const { initializer } = node
    const destructure = !ts.isIdentifier(node.name) && node.parent.parent.parent === sourceFile ? node : undefined
    bindPattern(node.name, () => classifyReference(initializer, map), edges, map, destructure)
  } else if (ts.isForOfStatement(node.parent.parent)) {
    const { expression } = node.parent.parent
    bindPattern(node.name, () => project(classifyReference(expression, map), null, map), edges, map)
  }
}

function callbackEdges(call: ts.CallExpression, edges: AliasEdge[], map: AliasMap): void {
  const callee = unwrap(call.expression)
  const callback = callbackOf(call)
  if (!memberAccess(callee) || !callback || !isArrayIterationCallee(callee)) return
  const receiver = () => classifyReference(callee.expression, map)
  const row = () => project(receiver(), null, map)
  const method = memberKey(callee)
  const reader = (index: number): (() => References) | undefined => {
    if (method === 'sort' || method === 'toSorted') return index < 2 ? row : undefined
    if (method === 'reduce' || method === 'reduceRight') return [() => reduceInput(call, row, map), row, undefined, receiver][index]
    return [row, undefined, receiver][index]
  }
  callback.parameters.forEach((param, index) => {
    const read = reader(index)
    if (read) bindPattern(param.name, read, edges, map)
  })
}

function reduceInput(call: ts.CallExpression, row: () => References, map: AliasMap): References {
  const initial = call.arguments[1]
  return [...(initial ? classifyReference(initial, map) : row()), ...callbackResult(call, map)]
}

function aliasReference(ref: Reference, destructure: ts.VariableDeclaration | undefined): Reference {
  const declarations = ref.destructures
  const destructures = destructure && !declarations.includes(destructure) ? [...declarations, destructure] : declarations
  return { ...ref, direct: false, destructures }
}

function sameReference(a: Reference, b: Reference): boolean {
  return a.origin === b.origin && a.kind === b.kind && a.depth === b.depth && a.literal === b.literal &&
    a.destructures.length === b.destructures.length && a.destructures.every(decl => b.destructures.includes(decl))
}

function addAlias(edge: AliasEdge): boolean {
  let changed = false
  for (const ref of edge.read()) {
    // The binding's own initializer is already represented by its root.
    if (ref.origin === edge.binding.root?.origin) continue
    const alias = aliasReference(ref, edge.destructure)
    if (edge.binding.aliases.some(existing => sameReference(existing, alias))) continue
    edge.binding.aliases.push(alias)
    changed = true
  }
  return changed
}

function resolveAliases(edges: readonly AliasEdge[], stores: readonly Store[], map: AliasMap): void {
  let changed: boolean
  do {
    changed = false
    map.cache = new WeakMap()
    for (const edge of edges) if (addAlias(edge)) changed = true
    for (const store of stores) if (applyStore(store, map)) changed = true
  } while (changed)
}

interface WriteSite {
  origin: ConstantInfo
  node: ts.Node
  kind: 'assignment' | 'mutation' | 'escape'
  eager: boolean
  direct: boolean
  destructures: readonly ts.VariableDeclaration[]
}

function moduleReceiverRoot(expr: ts.Expression, map: AliasMap, sourceFile: ts.SourceFile): boolean {
  const receiver = unwrap(expr)
  if (ts.isIdentifier(receiver)) return map.scope(receiver) === sourceFile
  if (memberAccess(receiver) || ts.isCallExpression(receiver)) {
    return moduleReceiverRoot(receiver.expression, map, sourceFile)
  }
  return false
}

function recordMutation(receiver: ts.Expression, map: AliasMap, node: ts.Node, context: WriteContext): void {
  recordUses(node, classifyWriteTarget(receiver, map), 'mutation', context)
  if (moduleReceiverRoot(receiver, map, context.sourceFile) && context.eager(node)) context.emissions.add(node)
}

function referenceUses(node: ts.Node, map: AliasMap, context: WriteContext): void {
  if (memberAccess(node) && (writesMember(node) || mutatingMethod(node))) {
    recordMutation(node.expression, map, node, context)
  }
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return
  const name = globalCalleeName(node, map.scope)
  node.arguments?.forEach((arg, index) => {
    if (index === 0 && name && MUTATING_CALLS.has(name)) recordMutation(arg, map, arg, context)
    else recordUses(arg, classifyEscape(arg, node, map), 'escape', context)
  })
}

function bindingTable(sourceFile: ts.SourceFile, componentBody: ts.Node | undefined, constants: ConstantInfo[]) {
  const scopes = new WeakMap<ts.Identifier, ts.Node>()
  const bindings = new Map<ts.Node, Map<string, Binding>>()
  for (const constant of constants) {
    const scope = constant.isModule ? sourceFile : componentBody
    if (!scope) continue
    let names = bindings.get(scope)
    if (!names) bindings.set(scope, names = new Map())
    const literal = staticConstValue({ kind: 'identifier', name: constant.name },
      constants.filter(c => c.isModule === constant.isModule), () => false) ?? constant.parsed
    names.set(constant.name, {
      aliases: [],
      root: { origin: constant, kind: 'root', depth: 0, literal, direct: true, destructures: [] },
    })
  }
  walkWithScope(sourceFile, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    const scope = scopeOf(id.text)
    if (scope) scopes.set(id, scope)
  })
  const map: AliasMap = {
    scope: id => scopes.get(id),
    binding: id => bindingFor(id, scopes, bindings),
    cache: new WeakMap(),
    stores: new Map(),
  }
  return map
}

function bindingFor(id: ts.Identifier, scopes: WeakMap<ts.Identifier, ts.Node>, bindings: Map<ts.Node, Map<string, Binding>>): Binding | undefined {
  const scope = scopes.get(id)
  if (!scope) return
  let names = bindings.get(scope)
  if (!names) bindings.set(scope, names = new Map())
  let binding = names.get(id.text)
  if (!binding) names.set(id.text, binding = { aliases: [] })
  return binding
}

export function collectModuleReferenceWrites(
  sourceFile: ts.SourceFile,
  componentBody: ts.Node | undefined,
  constants: ConstantInfo[],
  isNonReference: (id: ts.Identifier) => boolean,
) {
  const map = bindingTable(sourceFile, componentBody, constants)
  const context: WriteContext = {
    sites: [], emissions: new Set(), sourceFile, eager: node => runsInPlace(node, sourceFile),
  }
  const edges: AliasEdge[] = []
  const stores: Store[] = []
  const visit = (node: ts.Node): void => {
    collectEdges(node, sourceFile, edges, stores, map, context, isNonReference)
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  resolveAliases(edges, stores, map)
  const uses = (node: ts.Node): void => {
    referenceUses(node, map, context)
    ts.forEachChild(node, uses)
  }
  uses(sourceFile)
  return context
}

interface WriteContext {
  sites: WriteSite[]
  emissions: Set<ts.Node>
  sourceFile: ts.SourceFile
  eager: (node: ts.Node) => boolean
}

function collectEdges(
  node: ts.Node, sourceFile: ts.SourceFile, edges: AliasEdge[], stores: Store[], map: AliasMap,
  context: WriteContext, isNonReference: (id: ts.Identifier) => boolean,
): void {
  if (ts.isVariableDeclaration(node)) variableEdge(node, sourceFile, edges, map)
  if (ts.isIdentifier(node) && !isNonReference(node)) collectRebinding(node, sourceFile, map, context.sites)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    assignTarget(node.left, () => classifyReference(node.right, map), edges, stores, map, context.eager(node))
  }
  if (ts.isCallExpression(node)) {
    callbackEdges(node, edges, map)
    if (context.eager(node)) callStore(node, stores, map)
  }
}

function assignTarget(
  left: ts.Expression, read: () => References, edges: AliasEdge[], stores: Store[], map: AliasMap, eager: boolean,
): void {
  const target = unwrap(left)
  if (ts.isIdentifier(target)) {
    const binding = map.binding(target)
    if (binding) edges.push({ binding, read })
  } else if (memberAccess(target)) {
    if (eager) stores.push({ destination: target.expression, key: memberKey(target), read })
  } else {
    assignPattern(target, read, edges, stores, map, eager)
  }
}

function assignPattern(
  target: ts.Expression, read: () => References, edges: AliasEdge[], stores: Store[], map: AliasMap, eager: boolean,
): void {
  const set = (left: ts.Expression, value: () => References) => assignTarget(left, value, edges, stores, map, eager)
  if (ts.isArrayLiteralExpression(target)) {
    target.elements.forEach((item, index) => {
      if (ts.isOmittedExpression(item)) return
      if (ts.isSpreadElement(item)) set(item.expression, () => copyMembers(read(), map))
      else set(item, () => project(read(), String(index), map))
    })
  } else if (ts.isObjectLiteralExpression(target)) {
    target.properties.forEach(item => assignProperty(item, read, map, set))
  } else if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    set(target.left, () => [...read(), ...classifyReference(target.right, map)])
  }
}

function assignProperty(
  item: ts.ObjectLiteralElementLike, read: () => References, map: AliasMap,
  set: (target: ts.Expression, value: () => References) => void,
): void {
  if (ts.isSpreadAssignment(item)) set(item.expression, () => copyMembers(read(), map))
  if (ts.isPropertyAssignment(item)) set(item.initializer, () => project(read(), propertyKey(item.name), map))
  if (ts.isShorthandPropertyAssignment(item)) set(item.name, () => [
    ...project(read(), item.name.text, map),
    ...(item.objectAssignmentInitializer ? classifyReference(item.objectAssignmentInitializer, map) : []),
  ])
}

function callStore(call: ts.CallExpression, stores: Store[], map: AliasMap): void {
  const name = globalCalleeName(call, map.scope)
  const [destination, key, value] = call.arguments
  if (name === 'Object.assign' && destination && key) {
    stores.push({ destination, key: null, read: () => project(call.arguments.slice(1).flatMap(arg => classifyReference(arg, map)), null, map) })
  } else if (name === 'Reflect.set' && destination && key && value) {
    stores.push({ destination, key: propertyKey(unwrap(key)), read: () => classifyReference(value, map) })
  } else if (name === 'Object.defineProperty' && destination && key && value) {
    stores.push({ destination, key: propertyKey(unwrap(key)), read: () => project(classifyReference(value, map), 'value', map) })
  } else {
    methodStore(call, stores, map)
  }
}

function methodStore(call: ts.CallExpression, stores: Store[], map: AliasMap): void {
  const callee = unwrap(call.expression)
  if (!memberAccess(callee)) return
  const offset = STORE_ARGUMENT_OFFSETS.get(memberKey(callee) ?? '')
  if (offset === undefined || offset >= call.arguments.length) return
  stores.push({ destination: callee.expression, key: null, read: () =>
    call.arguments.slice(offset).flatMap(arg => ts.isSpreadElement(arg)
      ? project(classifyReference(arg.expression, map), null, map)
      : classifyReference(arg, map)) })
}

function applyStore(store: Store, map: AliasMap): boolean {
  const refs = store.read()
  let changed = false
  for (const dest of classifyReference(store.destination, map)) {
    const storage = storageOf(dest)
    if (storage && joinStore(storage, store.key, refs, map)) changed = true
  }
  return changed
}

function joinStore(storage: Storage, key: string | null, refs: References, map: AliasMap): boolean {
  let slots = map.stores.get(storage)
  if (!slots) map.stores.set(storage, slots = new Map())
  let slot = slots.get(key)
  let changed = slot === undefined
  if (!slot) slots.set(key, slot = [])
  for (const ref of refs) {
    const alias = aliasReference(ref, undefined)
    if (slot.some(existing => sameReference(existing, alias))) continue
    slot.push(alias)
    changed = true
  }
  return changed
}

function collectRebinding(id: ts.Identifier, sourceFile: ts.SourceFile, map: AliasMap, sites: WriteSite[]): void {
  if (!isAssignmentTarget(id)) return
  const binding = map.binding(id)
  if (!binding) return
  binding.reassigned = true
  const origin = binding.root?.origin
  if (origin) sites.push({ origin, node: id, kind: 'assignment', eager: runsInPlace(id, sourceFile), direct: true, destructures: [] })
}

function recordUses(
  target: ts.Node, refs: References, kind: 'mutation' | 'escape', context: WriteContext,
): void {
  if (!refs.length) return
  const eager = context.eager(target)
  for (const { origin, direct, destructures } of refs) {
    context.sites.push({ origin, node: target, kind, eager, direct, destructures })
  }
}
