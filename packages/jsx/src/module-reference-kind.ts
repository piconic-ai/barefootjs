import ts from 'typescript'
import { isAssignmentTarget, isTransparentWrapper } from './assignment-target.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { isArrayIterationCallee, runsInPlace } from './in-place-function.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import { readLiteralMember, staticConstValue, staticIndexKey } from './static-const-member.ts'
import type { ConstantInfo, SourceLocation } from './types.ts'
import { isNonReferenceIdentifierPosition } from './value-references.ts'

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
type CollectionKind = 'map' | 'set'
type ContainerLayer = 'slot' | CollectionKind
const COLLECTION_CONSTRUCTORS = new Map<string, CollectionKind>([
  ['Map', 'map'], ['WeakMap', 'map'], ['Set', 'set'], ['WeakSet', 'set'],
])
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

/**
 * The in-place write whose target chain is rooted at `root` (`root.a.b = v`,
 * `root.items.push(x)`, `root[k]++`, `Object.assign(root, …)`), or `null`
 * when `root` is only read there.
 *
 * `member` is the member directly under the root that the write goes
 * through (`a`, `items`), or `null` for a write to the root as a whole or
 * through a computed member. `deep` is true when the object changed is not
 * the root itself but one it holds (`root.a.b = v`, `root.items.push(x)`):
 * a shallow copy of the root made earlier shares that object.
 */
export function inPlaceWriteRootedAt(
  root: ts.Identifier,
  scopeOf: (name: string) => ts.Node | undefined,
): { member: string | null; deep: boolean } | null {
  let chain: ts.Expression = root
  let member: string | null = null
  let depth = 0
  for (;;) {
    const parent: ts.Node = chain.parent
    if (isTransparentWrapper(parent) && parent.expression === chain) {
      chain = parent
      continue
    }
    if (!memberAccess(parent) || parent.expression !== chain) break
    if (mutatingMethod(parent)) return { member, deep: depth > 0 }
    if (depth === 0) member = memberKey(parent)
    depth++
    chain = parent
  }
  const value = unwrap(chain)
  if (memberAccess(value) && writesMember(value)) return { member, deep: depth > 1 }
  const call = argumentCall(chain)
  return call && mutatingArgument(call, chain, id => scopeOf(id.text)) ? { member, deep: depth > 0 } : null
}

interface Binding {
  root?: Reference
  reassigned?: true
  aliases: Reference[]
}

type ReferenceOrigin = ConstantInfo | ts.Identifier

type Reference = {
  origin: ReferenceOrigin
  kind: 'root' | 'member' | 'container-of-members' | 'unknown'
  layers: readonly ContainerLayer[]
  rootCollection?: CollectionKind
  literal?: ParsedExpr
  direct: boolean
}

type References = readonly Reference[]
type Storage = ReferenceOrigin | ParsedExpr
interface AliasMap {
  binding: (id: ts.Identifier) => Binding | undefined
  scope: (id: ts.Identifier) => ts.Node | undefined
  cache: WeakMap<ts.Expression, References>
  stores: Map<Storage, Map<string | null, Reference[]>>
  sourceFile: ts.SourceFile
  ownMethods?: OwnMethodFacts
}

/** What the whole file shows about values, whichever subtree the reference pass walks. */
interface OwnMethodFacts {
  /** Initializers, assigned values and class declarations of each binding. */
  values: Map<Binding, ts.Node[]>
  /** The collection methods visibly replaced on a value. */
  replaced: Map<ts.Node, Set<string>>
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
  if (ts.isGetAccessorDeclaration(item) && item.body) return box(returnReferences(item.body, map), 'slot')
  return []
}

function literalEntry(item: ts.Expression, map: AliasMap): References {
  if (ts.isSpreadElement(item)) return copyIterable(classifyReference(item.expression, map), map)
  return box(classifyReference(item, map), 'slot')
}

function unknownReference(ref: Reference): Reference {
  return { ...ref, kind: 'unknown', layers: [], rootCollection: undefined, literal: undefined }
}

function box(refs: References, ...layers: ContainerLayer[]): References {
  return refs.map(ref => {
    const path = [...layers, ...ref.layers]
    // Recursive aliases may wrap themselves. Widen to unknown at finite depth.
    if (path.length > 8) return unknownReference(ref)
    return { ...ref, kind: 'container-of-members', layers: path, direct: false }
  })
}

function collectionKind(ref: Reference): CollectionKind | undefined {
  const layer = ref.layers[0] ?? ref.rootCollection
  return layer === 'slot' ? undefined : layer
}

function collectionConstructor(value: ts.Expression, scopeOf: ScopeOf): CollectionKind | undefined {
  if (!ts.isNewExpression(value)) return
  return COLLECTION_CONSTRUCTORS.get(globalCalleeName(value, scopeOf) ?? '')
}

/**
 * Collections retain references stored as either keys or values. Reading a
 * single element exposes those references; entry tuples add one fresh slot.
 */
function iterationElements(refs: References, map: AliasMap): References {
  return refs.flatMap(ref => {
    const elements = project([ref], null, map)
    return collectionKind(ref) === 'map' ? box(elements, 'slot') : elements
  })
}

function collectionContents(kind: CollectionKind, iterable: References, map: AliasMap): References {
  const elements = iterationElements(iterable, map)
  return box(kind === 'map' ? project(elements, null, map) : elements, kind)
}

function storageOf(ref: Reference): Storage | undefined {
  if (ref.kind === 'root') return ref.literal ?? ref.origin
  if (ref.kind === 'member') return ref.literal
}

function project(refs: References, key: string | null, map: AliasMap): References {
  return refs.flatMap(ref => {
    if (key === 'size' && collectionKind(ref)) return []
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
  if (ref.layers.length) {
    const layers = ref.layers.slice(1)
    return [{ ...ref, layers, kind: layers.length ? 'container-of-members' : 'member' }]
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

function copyMembers(refs: References, map: AliasMap, ...layers: ContainerLayer[]): References {
  return box(project(refs, null, map), 'slot', ...layers)
}

function copyIterable(refs: References, map: AliasMap): References {
  return box(iterationElements(refs, map), 'slot')
}

function callResult(call: Call, map: AliasMap): References {
  const name = globalCalleeName(call, map.scope)
  const args = call.arguments ?? []
  const first = () => args[0] ? classifyReference(args[0], map) : []
  const collection = collectionConstructor(call, map.scope)
  if (collection) return collectionContents(collection, first(), map)
  switch (name) {
    case 'Object.values':
      return copyMembers(first(), map)
    case 'Object.entries':
      return copyMembers(first(), map, 'slot')
    case 'Object.assign':
      return assignResult(args, map)
    case 'Object.freeze':
      return first()
    case 'Array.from':
      return copyIterable(first(), map)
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
const COLLECTION_READS = new Set(['keys', 'entries'])
const COLLECTION_SAFE_ARGUMENTS = new Set(['get', 'has', 'delete', 'set', 'add'])
const RECEIVER_METHODS = new Set(['sort', 'reverse', 'fill', 'copyWithin', 'set', 'add'])

function methodResult(call: ts.CallExpression, callee: MemberAccess, map: AliasMap): References {
  const receiver = classifyReference(callee.expression, map)
  const key = memberKey(callee) ?? ''
  if (COPYING_METHODS.has(key)) return copyMembers(receiver, map)
  if (COLLECTION_READS.has(key)) {
    const collections = receiver.filter(collectionKind)
    return key === 'entries' ? copyMembers(collections, map, 'slot') : copyMembers(collections, map)
  }
  if (MEMBER_METHODS.has(key)) return project(receiver, null, map)
  if (RECEIVER_METHODS.has(key)) return receiver
  switch (key) {
    case 'concat':
      return [...copyMembers(receiver, map), ...call.arguments.flatMap(arg => concatArgument(arg, map))]
    case 'map':
      return box(callbackResult(call, map), 'slot')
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
  return [...box(refs, 'slot'), ...copyMembers(refs, map)]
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
  return classifyReference(target, aliasMap).filter(ref => ref.layers.length === 0)
}

function classifyEscape(arg: ts.Expression, call: Call, aliasMap: AliasMap): References {
  const name = globalCalleeName(call, aliasMap.scope)
  if ((name && MUTATING_CALLS.has(name)) || collectionConstructor(call, aliasMap.scope)) return []
  if (name === 'Object.values' || name === 'Object.entries') return []
  if (name && (READ_ONLY_CALLS.has(name) || name === 'Array.from') && call.arguments?.length === 1) return []
  const callee = unwrap(call.expression)
  if (memberAccess(callee) && handlesArgumentInPlace(callee, arg, call, aliasMap)) return []
  if (isPlainPropArgument(arg, call, callee, aliasMap)) return []
  const refs = ts.isSpreadElement(arg)
    ? iterationElements(classifyReference(arg.expression, aliasMap), aliasMap)
    : classifyReference(arg, aliasMap)
  return escapedStores(refs, aliasMap)
}

// A plain read of the declared prop is allowed in a call. Keep tracking its
// aliases and stores, and keep the conservative escape policy for module data.
function isPlainPropArgument(arg: ts.Expression, call: Call, callee: ts.Expression, map: AliasMap): boolean {
  const value = unwrap(arg)
  const origin = ts.isIdentifier(value) && map.binding(value)?.root?.origin
  return !!origin && 'kind' in origin && !(memberAccess(callee) && isStoreArgument(callee, arg, call))
}

function isStoreArgument(callee: MemberAccess, arg: ts.Expression, call: Call): boolean {
  const offset = STORE_ARGUMENT_OFFSETS.get(memberKey(callee) ?? '')
  return offset !== undefined && call.arguments!.indexOf(arg) >= offset
}

function handlesArgumentInPlace(callee: MemberAccess, arg: ts.Expression, call: Call, map: AliasMap): boolean {
  // Inline callbacks are analyzed at their lexical parameter bindings.
  if (isArrayIterationCallee(callee) && callbackOf(call) === unwrap(arg)) return true
  const method = memberKey(callee) ?? ''
  const receiver = classifyReference(callee.expression, map)
  if (COLLECTION_SAFE_ARGUMENTS.has(method) && receiver.some(collectionKind) &&
    !mayRunOwnMethod(callee.expression, method, map)) return true
  if (!isStoreArgument(callee, arg, call)) return false
  // A method on an unproven receiver may invoke code with the argument.
  return receiver.some(ref => ref.literal?.kind === 'array-literal' && !ref.layers.length)
}

/**
 * A reference's collection kind says one value the receiver may take is a
 * collection. Withdraw the skip when another is visibly able to run its own
 * `method`: an object literal or class declaring it, or a replaced method.
 * Every other value, an unknown source included, keeps the skip.
 */
function mayRunOwnMethod(receiver: ts.Expression, method: string, map: AliasMap): boolean {
  const { replaced } = ownMethodFacts(map)
  return possibleValues(receiver, map).some(value =>
    replaced.get(value)?.has(method) || declaresMethod(value, method, map))
}

/** The values `node` can be, as far as this file shows; an unknown binding contributes none. */
function possibleValues(node: ts.Node, map: AliasMap, seen = new Set<Binding>()): ts.Node[] {
  if (ts.isClassDeclaration(node)) return [node]
  const value = unwrap(node as ts.Expression)
  if (ts.isIdentifier(value)) {
    const binding = map.binding(value)
    if (!binding || seen.has(binding)) return []
    seen.add(binding)
    const sources = ownMethodFacts(map).values.get(binding) ?? []
    return sources.flatMap(source => possibleValues(source, map, seen))
  }
  const operands = passedThrough(value, map)
  return operands ? operands.flatMap(operand => possibleValues(operand, map, seen)) : [value]
}

/** The operands `value` passes an object through from, or `null` when it is a value of its own. */
function passedThrough(value: ts.Expression, map: AliasMap): readonly ts.Expression[] | null {
  if (ts.isConditionalExpression(value)) return [value.whenTrue, value.whenFalse]
  if (ts.isBinaryExpression(value)) return binaryOperands(value)
  if (!ts.isCallExpression(value)) return null
  if (globalCalleeName(value, map.scope) === 'Object.freeze') return value.arguments.slice(0, 1)
  // The built-in `set` and `add` return their receiver.
  const callee = unwrap(value.expression)
  if (!memberAccess(callee)) return null
  const method = memberKey(callee)
  return method === 'set' || method === 'add' ? [callee.expression] : null
}

function binaryOperands(value: ts.BinaryExpression): readonly ts.Expression[] | null {
  switch (value.operatorToken.kind) {
    case ts.SyntaxKind.BarBarToken:
    case ts.SyntaxKind.QuestionQuestionToken:
      return [value.left, value.right]
    // A falsy left operand of `&&` is not an object with a method to run.
    case ts.SyntaxKind.AmpersandAmpersandToken:
    case ts.SyntaxKind.EqualsToken:
    case ts.SyntaxKind.CommaToken:
      return [value.right]
    default:
      return null
  }
}

function declaresMethod(value: ts.Node, method: string, map: AliasMap, seen = new Set<ts.Node>()): boolean {
  if (seen.has(value)) return false
  seen.add(value)
  if (ts.isObjectLiteralExpression(value)) {
    return value.properties.some(property => literalDeclares(property, method, map, seen))
  }
  return ts.isNewExpression(value) && possibleValues(value.expression, map)
    .some(constructor => classDeclares(constructor, method, map, seen))
}

function literalDeclares(
  property: ts.ObjectLiteralElementLike, method: string, map: AliasMap, seen: Set<ts.Node>,
): boolean {
  // A spread or `__proto__` carries another value's members over.
  const carried = ts.isSpreadAssignment(property) ? property.expression :
    ts.isPropertyAssignment(property) && propertyKey(property.name) === '__proto__' ? property.initializer : undefined
  if (carried) return possibleValues(carried, map).some(value => declaresMethod(value, method, map, seen))
  return !!property.name && propertyKey(property.name) === method
}

function classDeclares(value: ts.Node, method: string, map: AliasMap, seen: Set<ts.Node>): boolean {
  if (!ts.isClassDeclaration(value) && !ts.isClassExpression(value) || seen.has(value)) return false
  seen.add(value)
  if (value.members.some(member => memberDeclares(member, method))) return true
  const base = value.heritageClauses?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
  return !!base && possibleValues(base.expression, map)
    .some(parent => classDeclares(parent, method, map, seen))
}

/** An instance member named `method`, or a constructor that creates one. */
function memberDeclares(member: ts.ClassElement, method: string): boolean {
  if (ts.isConstructorDeclaration(member)) {
    const assigns = (node: ts.Node): true | undefined =>
      memberAccess(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword &&
        memberKey(node) === method && isAssignmentTarget(node) ? true : ts.forEachChild(node, assigns)
    return !!assigns(member) || member.parameters.some(parameter =>
      ts.isParameterPropertyDeclaration(parameter, member) && propertyKey(parameter.name) === method)
  }
  return !!member.name && propertyKey(member.name) === method &&
    !(ts.getCombinedModifierFlags(member) & (ts.ModifierFlags.Static | ts.ModifierFlags.Ambient))
}

/** Gathered once per pass, from the whole file. */
function ownMethodFacts(map: AliasMap): OwnMethodFacts {
  if (map.ownMethods) return map.ownMethods
  const facts: OwnMethodFacts = { values: new Map(), replaced: new Map() }
  map.ownMethods = facts
  const writes: ts.Node[] = []
  const visit = (node: ts.Node): void => {
    // The scope walk reads a namespace member as a binding of the module.
    if (ts.isModuleDeclaration(node)) return
    recordValue(node, facts, map)
    if (ts.isCallExpression(node) || memberAccess(node) && isAssignmentTarget(node)) writes.push(node)
    ts.forEachChild(node, visit)
  }
  visit(map.sourceFile)
  // Every value is recorded by now, so each target resolves in full.
  for (const write of writes) recordReplacement(write, facts, map)
  return facts
}

const ASSIGNING_OPERATORS = new Set([
  ts.SyntaxKind.EqualsToken, ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken,
])

function recordValue(node: ts.Node, facts: OwnMethodFacts, map: AliasMap): void {
  const [name, value] = boundValue(node) ?? []
  const binding = name && map.binding(name)
  if (!binding) return
  const values = facts.values.get(binding)
  if (values) values.push(value!)
  else facts.values.set(binding, [value!])
}

/** The name `node` gives a value to. A `case` clause's own declarations are skipped: they bind the switch. */
function boundValue(node: ts.Node): [ts.Identifier, ts.Node] | undefined {
  if (ts.isVariableDeclaration(node)) {
    if (!ts.isIdentifier(node.name) || !node.initializer) return
    return ts.isCaseOrDefaultClause(node.parent.parent.parent) ? undefined : [node.name, node.initializer]
  }
  if (ts.isClassDeclaration(node)) {
    return node.name && !ts.isCaseOrDefaultClause(node.parent) ? [node.name, node] : undefined
  }
  if (ts.isBinaryExpression(node) && ASSIGNING_OPERATORS.has(node.operatorToken.kind)) {
    const target = unwrap(node.left)
    return ts.isIdentifier(target) ? [target, node.right] : undefined
  }
}

/** A direct member write, or a global call that puts a named member on its target. */
function recordReplacement(node: ts.Node, facts: OwnMethodFacts, map: AliasMap): void {
  const mark = (target: ts.Expression, methods: readonly (string | null)[]) => {
    const names = methods.filter(method => method !== null && COLLECTION_SAFE_ARGUMENTS.has(method)) as string[]
    if (!names.length) return
    for (const value of possibleValues(target, map)) {
      const replaced = facts.replaced.get(value) ?? new Set()
      names.forEach(name => replaced.add(name))
      facts.replaced.set(value, replaced)
    }
  }
  if (memberAccess(node)) return mark(node.expression, [memberKey(node)])
  if (!ts.isCallExpression(node)) return
  const name = globalCalleeName(node, map.scope)
  const [target, ...rest] = node.arguments
  if (!target) return
  if (name === 'Object.assign' || name === 'Object.setPrototypeOf') {
    const sources = rest.flatMap(source => possibleValues(source, map))
    mark(target, [...COLLECTION_SAFE_ARGUMENTS].filter(method =>
      sources.some(value => declaresMethod(value, method, map))))
  } else if ((name === 'Object.defineProperty' || name === 'Reflect.set') && rest[0]) {
    const key = unwrap(rest[0])
    if (ts.isStringLiteralLike(key)) mark(target, [key.text])
  }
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
}

interface Store {
  destination: ts.Expression
  key: string | null
  read: () => References
}

function bindPattern(name: ts.BindingName, read: () => References, edges: AliasEdge[], map: AliasMap): void {
  if (ts.isIdentifier(name)) {
    const binding = map.binding(name)
    if (binding) edges.push({ binding, read })
    return
  }
  name.elements.forEach((element, index) => {
    if (!ts.isBindingElement(element)) return
    const key = bindingKey(element, ts.isArrayBindingPattern(name) ? String(index) : null)
    bindPattern(element.name, () => bindingElementValue(element, key, read(), map), edges, map)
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

function variableEdge(node: ts.VariableDeclaration, edges: AliasEdge[], map: AliasMap): void {
  if (node.initializer) {
    const { initializer } = node
    markCollectionBinding(node.name, initializer, map)
    bindPattern(node.name, () => classifyReference(initializer, map), edges, map)
  } else if (ts.isForOfStatement(node.parent.parent)) {
    const { expression } = node.parent.parent
    bindPattern(node.name, () => iterationElements(classifyReference(expression, map), map), edges, map)
  }
}

function markCollectionBinding(name: ts.BindingName, initializer: ts.Expression, map: AliasMap): void {
  if (!ts.isIdentifier(name)) return
  const root = map.binding(name)?.root
  if (root) root.rootCollection = collectionConstructor(unwrap(initializer), map.scope)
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
    const key = method === 'forEach' ? () => project(receiver().filter(collectionKind), null, map) : undefined
    return [row, key, receiver][index]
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

function aliasReference(ref: Reference): Reference {
  return { ...ref, direct: false }
}

function sameReference(a: Reference, b: Reference): boolean {
  return a.origin === b.origin && a.kind === b.kind && a.literal === b.literal &&
    a.rootCollection === b.rootCollection && a.layers.length === b.layers.length &&
    a.layers.every((layer, index) => layer === b.layers[index])
}

function addAlias(edge: AliasEdge): boolean {
  let changed = false
  for (const ref of edge.read()) {
    // The binding's own initializer is already represented by its root.
    if (ref.origin === edge.binding.root?.origin) continue
    const alias = aliasReference(ref)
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
  origin: ReferenceOrigin
  node: ts.Node
  kind: 'assignment' | 'mutation' | 'escape'
  eager: boolean
  direct: boolean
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

const IDENTITY_OPERATORS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
])

function renderReferenceUses(node: ts.Node, map: AliasMap, context: WriteContext): void {
  if (ts.isBinaryExpression(node) && IDENTITY_OPERATORS.has(node.operatorToken.kind)) {
    for (const operand of [node.left, node.right]) {
      recordUses(operand, classifyReference(operand, map), 'escape', context)
    }
  }
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return
  const iterable = node.arguments?.[0]
  if (iterable && collectionConstructor(node, map.scope)) {
    recordUses(node, iterationElements(classifyReference(iterable, map), map), 'escape', context)
  }
  if (!ts.isCallExpression(node) || !memberAccess(node.expression)) return
  const key = memberKey(node.expression)
  const refs = classifyReference(node.expression.expression, map)
  if (key === null) recordUses(node, refs, 'escape', context)
  if (key === 'includes' || key === 'indexOf' || key === 'lastIndexOf') recordUses(node, project(refs, null, map), 'escape', context)
}

function constantBindings(
  sourceFile: ts.SourceFile, componentBody: ts.Node | undefined, constants: readonly ConstantInfo[],
  renderValues?: ReadonlyMap<ConstantInfo, ParsedExpr>,
) {
  const bindings = new Map<ts.Node, Map<string, Binding>>()
  for (const constant of constants) {
    const scope = constant.isModule ? sourceFile : componentBody
    if (!scope) continue
    let names = bindings.get(scope)
    if (!names) bindings.set(scope, names = new Map())
    const literal = renderValues?.get(constant) ?? staticConstValue({ kind: 'identifier', name: constant.name },
      constants.filter(c => c.isModule === constant.isModule), () => false) ?? constant.parsed
    names.set(constant.name, {
      aliases: [],
      root: { origin: constant, kind: 'root', layers: [], literal, direct: true },
    })
  }
  return bindings
}

function bindingTable(
  sourceFile: ts.SourceFile,
  bindings = new Map<ts.Node, Map<string, Binding>>(),
  includeSwitchBindings = true,
): AliasMap {
  const scopes = new WeakMap<ts.Identifier, ts.Node>()
  walkWithScope(sourceFile, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    const scope = scopeOf(id.text)
    if (scope) scopes.set(id, scope)
  }, { includeSwitchBindings })
  return {
    scope: id => scopes.get(id),
    binding: id => bindingFor(id, scopes, bindings),
    cache: new WeakMap(),
    stores: new Map(),
    sourceFile,
  }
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
  // Preserve the conservative module-write policy pinned by
  // module-const-iife-read-name-written-in-switch: a case-local write can
  // still prevent inlining the outer constant of the same name.
  const map = bindingTable(sourceFile, constantBindings(sourceFile, componentBody, constants), false)
  const { sites, emissions } = collectReferenceWrites(sourceFile, sourceFile, map, isNonReference)
  return {
    sites: sites.filter((site): site is WriteSite & { origin: ConstantInfo } => !('kind' in site.origin)),
    emissions,
    capture: (sites: Iterable<ts.Node>) => closeModuleWrites(sites, sourceFile, map.scope, isNonReference),
  }
}

/** Find writes to destructured props and render-time escapes through aliases. */
export function collectLocalReferenceWrites(
  sourceFile: ts.SourceFile,
  root: ts.Node,
  names: readonly ts.Identifier[],
  isNonReference: (id: ts.Identifier) => boolean,
): Set<ts.Identifier> {
  const map = bindingTable(sourceFile)
  for (const name of names) {
    const binding = map.binding(name)
    if (binding) binding.root = { origin: name, kind: 'root', layers: [], direct: true }
  }
  const written = new Set<ts.Identifier>()
  for (const { origin, kind, eager } of collectReferenceWrites(root, sourceFile, map, isNonReference).sites) {
    if ('kind' in origin && (kind === 'mutation' || kind === 'escape' && eager)) written.add(origin)
  }
  return written
}

/** A serialized render value cannot model writes or observations of reference identity. */
export function unsafeRenderReferences(
  sourceFile: ts.SourceFile, body: ts.Node, constants: readonly ConstantInfo[], values: ReadonlyMap<ConstantInfo, ParsedExpr>,
  clientEffects: readonly { loc: SourceLocation }[],
): Map<ConstantInfo, 'mutation' | 'reference'> {
  const tracked = constants.filter(c => values.has(c) || isAggregateLiteral(c))
  const bindings = constantBindings(sourceFile, body, tracked, values)
  const map = bindingTable(sourceFile, bindings)
  const { sites } = collectReferenceWrites(body, sourceFile, map, isNonReferenceIdentifierPosition, renderReferenceUses)
  const effects = new Set(clientEffects.map(({ loc: { start } }) =>
    sourceFile.getPositionOfLineAndCharacter(start.line - 1, start.column)))
  const unsafe = new Map<ConstantInfo, 'mutation' | 'reference'>()
  const mutations = new Map<ReferenceOrigin, 'mutation' | 'reference'>()
  for (const site of sites) {
    const { origin } = site
    if ('kind' in origin) continue
    if (site.kind === 'escape' && !site.eager &&
      !runsInPlace(site.node, body, scope => isClientCallback(scope, effects))) continue
    const reason = writesBeforeRender(site, body, map.scope) ? 'mutation' : 'reference'
    if (site.kind === 'mutation' || reason === 'mutation') markUnsafeReference(mutations, origin, reason)
    if (values.has(origin)) markUnsafeReference(unsafe, origin, reason)
  }
  inheritReferenceWrites(values, bindings.get(body), mutations, unsafe)
  return unsafe
}

/** A map or filter may put references from an earlier binding into its result. */
function inheritReferenceWrites(
  values: ReadonlyMap<ConstantInfo, ParsedExpr>, locals: Map<string, Binding> | undefined,
  mutations: ReadonlyMap<ReferenceOrigin, 'mutation' | 'reference'>, unsafe: Map<ConstantInfo, 'mutation' | 'reference'>,
): void {
  for (const constant of values.keys()) {
    for (const alias of locals?.get(constant.name)?.aliases ?? []) {
      const reason = mutations.get(alias.origin)
      if (reason) markUnsafeReference(unsafe, constant, reason)
    }
  }
}

function isClientCallback(scope: ts.Node, effects: ReadonlySet<number>): boolean {
  if (!ts.isArrowFunction(scope) && !ts.isFunctionExpression(scope)) return false
  let callback: ts.Expression = scope
  while (isTransparentWrapper(callback.parent)) callback = callback.parent
  const parent = callback.parent
  if (ts.isCallExpression(parent)) return parent.arguments[0] === callback && effects.has(parent.getStart())
  return ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) &&
    ts.isIdentifier(parent.parent.name) && isEventHandlerName(parent.parent.name.text)
}

function writesBeforeRender(site: WriteSite, body: ts.Node, scopeOf: ScopeOf): boolean {
  if (!site.eager) return false
  if (site.kind === 'mutation') return true
  if (site.kind !== 'escape' || !ts.isExpression(site.node)) return false
  const call = argumentCall(site.node)
  if (!call || globalCalleeName(call, scopeOf) === 'Object.is') return false
  const statement = ts.findAncestor(call, node => node.parent === body)
  return !!statement && ts.isExpressionStatement(statement)
}

function markUnsafeReference<K>(sites: Map<K, 'mutation' | 'reference'>, key: K, reason: 'mutation' | 'reference'): void {
  if (reason === 'mutation' || !sites.has(key)) sites.set(key, reason)
}

function collectReferenceWrites(
  root: ts.Node, sourceFile: ts.SourceFile, map: AliasMap, isNonReference: (id: ts.Identifier) => boolean,
  extraUses?: typeof referenceUses,
): WriteContext {
  const context: WriteContext = {
    sites: [], emissions: new Set(), sourceFile, eager: node => runsInPlace(node, root),
  }
  const edges: AliasEdge[] = []
  const stores: Store[] = []
  const visit = (node: ts.Node): void => {
    collectEdges(node, edges, stores, map, context, isNonReference)
    ts.forEachChild(node, visit)
  }
  visit(root)
  resolveAliases(edges, stores, map)
  const uses = (node: ts.Node): void => {
    referenceUses(node, map, context)
    extraUses?.(node, map, context)
    ts.forEachChild(node, uses)
  }
  uses(root)
  return context
}

interface WriteContext {
  sites: WriteSite[]
  emissions: Set<ts.Node>
  sourceFile: ts.SourceFile
  eager: (node: ts.Node) => boolean
}

function collectEdges(
  node: ts.Node, edges: AliasEdge[], stores: Store[], map: AliasMap,
  context: WriteContext, isNonReference: (id: ts.Identifier) => boolean,
): void {
  if (ts.isVariableDeclaration(node)) variableEdge(node, edges, map)
  if (ts.isIdentifier(node) && !isNonReference(node)) collectRebinding(node, map, context)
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
  const method = memberKey(callee) ?? ''
  const offset = STORE_ARGUMENT_OFFSETS.get(method)
  if (offset === undefined || offset >= call.arguments.length) return
  stores.push({ destination: callee.expression, key: null, read: () =>
    storedArguments(call, callee, offset, map) })
}

function storedArguments(call: ts.CallExpression, callee: MemberAccess, offset: number, map: AliasMap): References {
  const storesKey = memberKey(callee) === 'set' && classifyReference(callee.expression, map).some(collectionKind)
  return call.arguments.slice(storesKey ? 0 : offset).flatMap(arg => ts.isSpreadElement(arg)
    ? iterationElements(classifyReference(arg.expression, map), map)
    : classifyReference(arg, map))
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
    const alias = aliasReference(ref)
    if (slot.some(existing => sameReference(existing, alias))) continue
    slot.push(alias)
    changed = true
  }
  return changed
}

function collectRebinding(id: ts.Identifier, map: AliasMap, context: WriteContext): void {
  if (!isAssignmentTarget(id)) return
  const binding = map.binding(id)
  if (!binding) return
  binding.reassigned = true
  const eager = context.eager(id)
  const origin = binding.root?.origin
  if (origin) context.sites.push({ origin, node: id, kind: 'assignment', eager, direct: true })
  if (eager && map.scope(id) === context.sourceFile) context.emissions.add(id)
}

function recordUses(
  target: ts.Node, refs: References, kind: 'mutation' | 'escape', context: WriteContext,
): void {
  if (!refs.length) return
  const eager = context.eager(target)
  for (const { origin, direct } of refs) {
    context.sites.push({ origin, node: target, kind, eager, direct })
  }
}


// At capture, close over every referenced module binding, even when it has
// no tracked constant or component read. Imports stay on the import path.
function closeModuleWrites(
  sites: Iterable<ts.Node>, sourceFile: ts.SourceFile, scopeOf: ScopeOf,
  isNonReference: (id: ts.Identifier) => boolean,
): Set<ts.Node> {
  const captured = new Set<ts.Node>()
  for (const site of sites) {
    const statement = captureUnit(site, sourceFile)
    if (statement && !ts.isExportAssignment(statement)) captured.add(statement)
  }
  if (!captured.size) return captured
  const declarations = moduleBindingDeclarations(sourceFile, scopeOf)
  for (const statement of captured) {
    const visit = (node: ts.Node): void => {
      // A class's extends expression evaluates at runtime.
      if (ts.isPartOfTypeNode(node)) return
      if (ts.isIdentifier(node) && scopeOf(node) === sourceFile && !isNonReference(node)) {
        for (const declaration of declarations.get(node.text) ?? []) captured.add(declaration)
      }
      ts.forEachChild(node, visit)
    }
    visit(statement)
  }
  return captured
}

function captureUnit(node: ts.Node, sourceFile: ts.SourceFile): ts.Node | undefined {
  return ts.findAncestor(node, ancestor => ancestor.parent === sourceFile ||
    ts.isVariableDeclaration(ancestor) && ancestor.parent.parent.parent === sourceFile)
}

function moduleBindingDeclarations(sourceFile: ts.SourceFile, scopeOf: ScopeOf): Map<string, Set<ts.Node>> {
  const declarations = new Map<string, Set<ts.Node>>()
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const declaration = moduleBindingDeclaration(node, sourceFile, scopeOf)
      if (declaration) {
        let bindings = declarations.get(node.text)
        if (!bindings) declarations.set(node.text, bindings = new Set())
        bindings.add(declaration)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return declarations
}

function moduleBindingDeclaration(id: ts.Identifier, sourceFile: ts.SourceFile, scopeOf: ScopeOf): ts.Node | undefined {
  const parent = id.parent
  if ((ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent) ||
       ts.isEnumDeclaration(parent) || ts.isModuleDeclaration(parent)) && parent.name === id) {
    return parent.parent === sourceFile ? parent : undefined
  }
  if (scopeOf(id) !== sourceFile) return
  const declaration = bindingVariable(id)
  if (!declaration) return
  const statement = captureUnit(declaration, sourceFile)
  if (statement && ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) return
  return statement
}

function bindingVariable(name: ts.BindingName): ts.VariableDeclaration | undefined {
  const parent = name.parent
  if (ts.isVariableDeclaration(parent) && parent.name === name && ts.isVariableDeclarationList(parent.parent)) return parent
  if (ts.isBindingElement(parent) && parent.name === name) return bindingVariable(parent.parent)
}
