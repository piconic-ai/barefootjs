/**
 * Normalize render-time reassignments before component analysis.
 *
 * Destructured prop bindings keep their declarations and defaults (#3590).
 * Each supported write gets a fresh const at its statement position.
 * A read uses the version published by the last write before it runs.
 *
 * The original fold handles single-name component-scope lets (#3501).
 *
 * A template evaluates a binding's value, never the statements that follow
 * its declaration, so a `let` reassigned before the component returns had
 * no value a template could read:
 *
 *   let label = props.label ?? 'Default'
 *   if (!label) label = 'Fallback'
 *
 * This pre-pass rewrites that to the single value the binding holds at
 * render time, binding each intermediate value once, and removes the
 * reassigning statements:
 *
 *   const label_1 = props.label ?? 'Default'; let label = ((!(label_1)) ? ('Fallback') : (label_1))
 *
 * Every later stage (the analyzer, the CSR template, the template adapters,
 * the client init body) then sees ordinary bindings with one value each, so
 * they agree by construction.
 *
 * The rewrite only applies where it cannot change behaviour:
 *   - the reassigning statements directly follow the declaration, and each
 *     is an assignment to the binding (`x = e`, `x += e`, `x ??= e`, …), an
 *     `if`/`else` whose branches are such assignments, or a block of them;
 *   - the initializer, every assigned value and every condition is free of
 *     side effects (no calls, no assignments, no functions);
 *   - every expression is evaluated exactly as often, and in the same order,
 *     as the original statements evaluate it, since a member read may run a
 *     getter. Each statement's incoming value is a binding (a read of it is
 *     unobservable) or a literal, a conditional evaluates only the branch it
 *     takes, and inside a statement a computed value may only flow into a
 *     compound assignment (see `foldStatement`).
 * Anything else leaves the binding as it is (and `markMutatedConstants`
 * flags it as before).
 */

import ts from 'typescript'
import { isAssignmentTargetIdentifier, isTransparentWrapper } from './assignment-target.ts'
import { sourceFileHasUseClientDirective } from './directives.ts'
import { collectLocalReferenceWrites, inPlaceWriteRootedAt } from './module-reference-kind.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import type { CompilerError, SourceLocation } from './types.ts'
import { isNonReferenceIdentifierPosition, isValueReferenceIdentifier } from './value-references.ts'

/** Folded values longer than this are left unfolded. */
const MAX_FOLDED_LENGTH = 4000

interface Edit {
  start: number
  end: number
  text: string
}

interface TimingRefusal {
  body: ts.Block
  write: Write
  reason: string
}

interface ReassignmentNormalization {
  source: string
  mapLocation?: (loc: SourceLocation, normalized: ts.SourceFile) => SourceLocation
  refusalsFor: (body: ts.ConciseBody | undefined) => CompilerError[]
  snapshotsFor: (body: ts.ConciseBody | undefined) => ReadonlyMap<string, SnapshotKind>
}

type SnapshotKind = 'init' | 'prop'

/**
 * Fold single-name declarations, and version straight-line assignments to
 * destructured props. Return `null` when neither applies. Preserve line
 * counts where possible so later source locations stay valid.
 */
export function foldRenderReassignmentsInSource(source: string, filePath: string): string | null {
  const normalized = normalizeRenderReassignments(source, filePath)
  return normalized && normalized.source !== source ? normalized.source : null
}

export function normalizeRenderReassignments(source: string, filePath: string): ReassignmentNormalization | null {
  if (!source.includes('=') || !source.includes('{')) return null
  const parse = (text: string) => ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let sf = parse(source)
  const original = sf
  const edits: Edit[] = []
  const foldRefusals: TimingRefusal[] = []
  const foldSnapshots = new Map<number, Set<string>>()
  const names = new FreshNames(sf)
  if (source.includes('let ')) {
    for (const body of topLevelFunctionBodies(sf)) {
      const snapshots = new Set<string>()
      foldBlock(body, sf, names, edits, snapshots, foldRefusals)
      if (snapshots.size) foldSnapshots.set(body.getStart(sf), snapshots)
    }
  }
  const folded = applyEdits(source, edits)
  if (edits.length) sf = parse(folded)
  const refusals: TimingRefusal[] = []
  const bodies = topLevelFunctionBodies(sf).map(body => ({ start: body.getStart(sf), versions: versionWrites(body, sf, names, refusals) }))
  const versions = bodies.flatMap(body => body.versions?.edits ?? [])
  if (!versions.length && !edits.length && !refusals.length && !foldRefusals.length) return null
  const normalized = applyEdits(folded, versions)
  const originalPosition = (pos: number) => beforeEdits(beforeEdits(pos, versions), edits)
  return {
    source: normalized,
    mapLocation: bodies.some(body => body.versions?.hasTimeline)
      ? (loc, file) => mapLocation(loc, file, original, originalPosition)
      : undefined,
    refusalsFor: body => body
      ? [
        ...refusalsAt(beforeEdits(body.getStart(), versions), refusals, sf, original, edits),
        ...refusalsAt(originalPosition(body.getStart()), foldRefusals, original, original, []),
      ]
      : [],
    snapshotsFor: body => {
      if (!body) return new Map()
      const start = body.getStart()
      const originalSnapshots = foldSnapshots.get(originalPosition(start))
      const versioned = bodies.find(body => body.start === beforeEdits(start, versions))?.versions?.snapshots
      return new Map([
        ...[...(originalSnapshots ?? [])].map(name => [name, 'init'] as const),
        ...(versioned ?? []),
      ])
    },
  }
}

function refusalsAt(
  bodyStart: number, refusals: readonly TimingRefusal[], source: ts.SourceFile, original: ts.SourceFile, edits: readonly Edit[],
): CompilerError[] {
  return refusals.filter(refusal => refusal.body.getStart(source) === bodyStart)
    .map(refusal => timingError(refusal, source, original, edits))
}

function timingError({ write, reason }: TimingRefusal, folded: ts.SourceFile, original: ts.SourceFile, edits: readonly Edit[]): CompilerError {
  const point = (pos: number) => {
    const { line, character } = original.getLineAndCharacterOfPosition(beforeEdits(pos, edits))
    return { line: line + 1, column: character }
  }
  return {
    code: 'BF101',
    severity: 'error',
    message: `Cannot preserve when '${write.lhs.text}' is read around its reassignment. ${reason}`,
    loc: { file: folded.fileName, start: point(write.statement.getStart(folded)), end: point(write.statement.end) },
  }
}

function mapLocation(
  loc: SourceLocation, normalized: ts.SourceFile, original: ts.SourceFile, originalPosition: (pos: number) => number,
): SourceLocation {
  if (loc.file !== original.fileName) return loc
  const map = ({ line, column }: SourceLocation['start']) => {
    const pos = normalized.getPositionOfLineAndCharacter(line - 1, column)
    const point = original.getLineAndCharacterOfPosition(originalPosition(pos))
    return { line: point.line + 1, column: point.character }
  }
  return { ...loc, start: map(loc.start), end: map(loc.end) }
}

/** Map a position back through the non-overlapping edits in applyEdits order. */
function beforeEdits(pos: number, edits: readonly Edit[]): number {
  let shift = 0
  for (let index = edits.length - 1; index >= 0; index--) {
    const edit = edits[index]!
    const start = edit.start + shift
    if (pos < start) break
    if (pos < start + edit.text.length) return edit.start
    shift += edit.text.length - (edit.end - edit.start)
  }
  return pos - shift
}

function applyEdits(source: string, edits: Edit[]): string {
  edits.sort((a, b) => b.start - a.start)
  let out = source
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

function topLevelFunctionBodies(sf: ts.SourceFile): ts.Block[] {
  const bodies: ts.Block[] = []
  const add = (fn: ts.Node | undefined) => {
    if (fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && fn.body && ts.isBlock(fn.body)) bodies.push(fn.body)
  }
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.body) bodies.push(stmt.body)
    else if (ts.isVariableStatement(stmt)) for (const d of stmt.declarationList.declarations) add(d.initializer)
    else if (ts.isExportAssignment(stmt)) add(stmt.expression)
  }
  return bodies
}

/** Identifiers not yet used anywhere in the file, for the intermediate bindings. */
class FreshNames {
  private readonly used = new Set<string>()
  constructor(sf: ts.SourceFile) {
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) this.used.add(node.text)
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  next(base: string): string {
    let k = 1
    while (this.used.has(`${base}_${k}`)) k++
    const name = `${base}_${k}`
    this.used.add(name)
    return name
  }
}

/** A value: its source text, and whether it is a literal or a plain identifier, which may be repeated freely. */
interface Value {
  text: string
  trivial: boolean
}

function foldBlock(
  body: ts.Block, sf: ts.SourceFile, names: FreshNames, edits: Edit[], snapshots: Set<string>,
  refusals: TimingRefusal[],
): void {
  const { statements } = body
  for (let i = 0; i < statements.length; i++) {
    const decl = foldableLet(statements[i]!)
    if (!decl) continue
    const name = decl.name.text
    // `value` is the binding's value so far. Each statement reads it through
    // a binding of its own (or directly, when it is a literal or identifier),
    // so its expression is evaluated once, where the original evaluated it.
    let value: Value = { text: decl.initializer.getText(sf), trivial: isTrivial(decl.initializer) }
    const bindings: string[] = []
    let last = i
    for (let j = i + 1; j < statements.length; j++) {
      const ref = value.trivial ? value.text : names.next(name)
      const next = foldStatement(statements[j]!, name, { text: ref, trivial: true }, sf, true)
      if (next === null || next.text.length > MAX_FOLDED_LENGTH) break
      if (!value.trivial) bindings.push(`const ${ref} = ${value.text}; `)
      value = next
      last = j
    }
    if (last === i) continue
    const removed = statements.slice(i + 1, last + 1)
    const stmt = statements[i]!
    if (!scheduleFoldedMemberReads(body, removed, stmt, name, snapshots, refusals)) continue
    const initText = decl.initializer.getText(sf)
    const prefix = bindings.join('')
    edits.push({ start: stmt.getStart(sf), end: stmt.getStart(sf), text: prefix })
    edits.push({ start: decl.initializer.getStart(sf), end: decl.initializer.getEnd(), text: value.text })
    const surplus = countNewlines(prefix) + countNewlines(value.text) - countNewlines(initText)
    edits.push(...blankStatements(removed, sf, surplus))
    i = last
  }
}

function scheduleFoldedMemberReads(
  body: ts.Block, statements: readonly ts.Statement[], declaration: ts.Statement, name: string,
  snapshots: Set<string>, refusals: TimingRefusal[],
): boolean {
  if (!ts.isFunctionLike(body.parent)) return true
  const writes = statements.map(directWrite).filter(write => write !== undefined)
  if (!needsInitForMemberReads(writes, body.parent.parameters[0]?.name)) return true
  const barrier = firstTimelineBarrier(body, writes, new Set())
  if (barrier && barrier.pos < declaration.pos && containsJsx(body)) {
    refusals.push(memberReadRefusal(body, writes[0]!))
    return false
  }
  snapshots.add(name)
  return true
}

function isTrivial(expr: ts.Expression): boolean {
  return PURE_LEAF_KINDS.has(skipParens(expr).kind)
}

/** `let x = <pure initializer>` with a single identifier binding. */
function foldableLet(stmt: ts.Statement): (ts.VariableDeclaration & { name: ts.Identifier; initializer: ts.Expression }) | null {
  if (!ts.isVariableStatement(stmt)) return null
  const list = stmt.declarationList
  if (!(list.flags & ts.NodeFlags.Let) || list.declarations.length !== 1) return null
  const d = list.declarations[0]!
  if (!ts.isIdentifier(d.name) || !d.initializer || !isPure(d.initializer)) return null
  return d as ts.VariableDeclaration & { name: ts.Identifier; initializer: ts.Expression }
}

const COMPOUND_OPERATORS = new Map<ts.SyntaxKind, string>([
  [ts.SyntaxKind.PlusEqualsToken, '+'],
  [ts.SyntaxKind.MinusEqualsToken, '-'],
  [ts.SyntaxKind.AsteriskEqualsToken, '*'],
  [ts.SyntaxKind.SlashEqualsToken, '/'],
  [ts.SyntaxKind.PercentEqualsToken, '%'],
  [ts.SyntaxKind.QuestionQuestionEqualsToken, '??'],
  [ts.SyntaxKind.BarBarEqualsToken, '||'],
  [ts.SyntaxKind.AmpersandAmpersandEqualsToken, '&&'],
])

const EXTENDED_COMPOUND_OPERATORS = new Map<ts.SyntaxKind, string>([
  [ts.SyntaxKind.AsteriskAsteriskEqualsToken, '**'],
  [ts.SyntaxKind.LessThanLessThanEqualsToken, '<<'],
  [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken, '>>'],
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, '>>>'],
  [ts.SyntaxKind.AmpersandEqualsToken, '&'],
  [ts.SyntaxKind.BarEqualsToken, '|'],
  [ts.SyntaxKind.CaretEqualsToken, '^'],
])

interface VersionedBinding {
  name: ts.Identifier
  owner: ts.Node
}

interface Write {
  statement: ts.ExpressionStatement
  right: ts.Expression
  lhs: ts.Identifier
  operatorEnd: number
  operator: string | null
  extended: boolean
}

interface WriteChain {
  binding: VersionedBinding
  writes: Write[]
  reads: ts.Identifier[]
  blocked: boolean
  calls: Map<ts.CallExpression, { body: ts.Expression; read: ts.Identifier }>
}

function addBindings(
  pattern: ts.ObjectBindingPattern, owner: ts.Node, into: Map<string, VersionedBinding>,
): void {
  for (const { name, dotDotDotToken, propertyName } of pattern.elements) {
    if (ts.isIdentifier(name) && !dotDotDotToken && (!propertyName || ts.isIdentifier(propertyName))) {
      into.set(name.text, { name, owner })
    }
  }
}

function versionedBindings(body: ts.Block, fn: ts.SignatureDeclaration): Map<string, VersionedBinding> {
  const bindings = new Map<string, VersionedBinding>()
  const props = fn.parameters[0]?.name
  if (props && ts.isObjectBindingPattern(props)) addBindings(props, fn, bindings)
  for (const stmt of body.statements) addBodyBindings(stmt, props, body, bindings)
  return bindings
}

function addBodyBindings(
  stmt: ts.Statement, props: ts.BindingName | undefined, body: ts.Block, into: Map<string, VersionedBinding>,
): void {
  if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Let)) return
  const list = stmt.declarationList
  for (const { name, initializer } of list.declarations) {
    if (ts.isIdentifier(name) && list.declarations.length === 1 && (!initializer || isData(initializer))) {
      into.set(name.text, { name, owner: body })
    } else if (ts.isObjectBindingPattern(name) && props && ts.isIdentifier(props) &&
        initializer && ts.isIdentifier(initializer) && initializer.text === props.text) {
      addBindings(name, body, into)
    }
  }
}

function isData(expr: ts.Expression): boolean {
  const value = skipParens(expr)
  if (ts.isArrayLiteralExpression(value)) return value.elements.every(isData)
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.MinusToken) {
    return ts.isNumericLiteral(value.operand) || ts.isBigIntLiteral(value.operand)
  }
  return !ts.isIdentifier(value) && isTrivial(value)
}

function directWrite(stmt: ts.Statement): Write | undefined {
  if (!ts.isExpressionStatement(stmt)) return
  const expr = skipParens(stmt.expression)
  if (!ts.isBinaryExpression(expr)) return
  const lhs = skipParens(expr.left)
  if (!ts.isIdentifier(lhs)) return
  const kind = expr.operatorToken.kind
  const extended = EXTENDED_COMPOUND_OPERATORS.get(kind)
  const operator = kind === ts.SyntaxKind.EqualsToken ? null : COMPOUND_OPERATORS.get(kind) ?? extended
  if (operator === undefined) return
  return { statement: stmt, right: expr.right, lhs, operatorEnd: expr.operatorToken.end, operator, extended: extended !== undefined }
}

function collectWriteChains(
  body: ts.Block, bindings: ReadonlyMap<string, VersionedBinding>, refusals: TimingRefusal[],
): Map<string, WriteChain> {
  const chains = new Map<string, WriteChain>()
  for (const stmt of body.statements) {
    const write = directWrite(stmt)
    if (!write) continue
    const name = write.lhs.text
    const binding = bindings.get(name)
    if (!binding || binding.name.pos >= write.lhs.pos) continue
    const local = ts.isVariableDeclaration(binding.name.parent) ? binding.name.parent : undefined
    const supported = isPure(write.right) || (local && write.operator === null && isData(write.right))
    if (!supported) {
      if (local && !local.initializer) refusals.push({ body, write, reason: 'The reassignment may execute an unscheduled operation.' })
      continue
    }
    let chain = chains.get(name)
    if (!chain) {
      chain = { binding, writes: [], reads: [], blocked: false, calls: new Map() }
      chains.set(name, chain)
    }
    chain.writes.push(write)
  }
  return chains
}

function memberReads(node: ts.Node): (ts.PropertyAccessExpression | ts.ElementAccessExpression)[] {
  const reads: (ts.PropertyAccessExpression | ts.ElementAccessExpression)[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) reads.push(node)
    ts.forEachChild(node, visit)
  }
  visit(node)
  return reads
}

/** A simple copy can keep the existing prop-slot lowering. Other member
 * reads stay in init, where their count, short-circuit and order are explicit. */
function needsInitForMemberReads(writes: readonly Write[], props: ts.BindingName | undefined): boolean {
  const reads = writes.flatMap(write => memberReads(write.right).map(read => ({ write, read })))
  const first = reads[0]
  if (!first) return false
  const { write, read } = first
  if (reads.length === 1 && write.operator === null && ts.isPropertyAccessExpression(read) &&
      ts.isIdentifier(read.expression) && props && ts.isIdentifier(props) && read.expression.text === props.text) return false
  return true
}

function refuseUninitializedMemberReads(
  chains: readonly WriteChain[], body: ts.Block, props: ts.BindingName | undefined, refusals: TimingRefusal[],
): void {
  const newLocalVersions = chains.filter(chain => isUninitialized(chain.binding.name))
  const unsafe = needsInitForMemberReads(newLocalVersions.flatMap(chain => chain.writes), props)
  const mountsOnClient = sourceFileHasUseClientDirective(body.getSourceFile())
  for (const chain of newLocalVersions) {
    // CSR snapshots props for the template, then init can read the live
    // props again. A fresh local copied from a prop may observe both reads.
    if (!unsafe && !mountsOnClient) continue
    const write = chain.writes.find(write => memberReads(write.right).length)
    if (!write) continue
    chain.blocked = true
    refusals.push(memberReadRefusal(body, write))
  }
}

function refuseReorderedMemberWrites(
  chains: readonly WriteChain[], body: ts.Block, props: ts.BindingName | undefined,
  accessors: ReadonlySet<ts.CallExpression>, refusals: TimingRefusal[],
): void {
  const active = chains.filter(chain => !chain.blocked)
  const snapshots = active.filter(chain => needsInitForMemberReads(chain.writes, props))
  if (!snapshots.length || !firstTimelineBarrier(body, active.flatMap(chain => chain.writes), accessors)) return
  for (const chain of snapshots) {
    chain.blocked = true
    refusals.push(memberReadRefusal(body, chain.writes[0]!))
  }
}

function repeatsShorthandSnapshot(chain: WriteChain): boolean {
  const initial = chain.binding.name
  if (!ts.isBlock(chain.binding.owner) || !ts.isBindingElement(initial.parent) || initial.parent.propertyName) return false
  const first = chain.writes[0]!
  return first.operator !== null && chain.reads.some(read => read.pos < first.statement.pos)
}

function memberReadRefusal(body: ts.Block, write: Write): TimingRefusal {
  return { body, write, reason: 'The evaluation count or order of a property read cannot be preserved.' }
}

function isSourceValueReference(id: ts.Identifier): boolean {
  const parent = id.parent
  if (!isValueReferenceIdentifier(id) || isNonReferenceIdentifierPosition(id)) return false
  if (ts.isJsxNamespacedName(parent)) return false
  if (ts.isDeclarationStatement(parent) && parent.name === id) return false
  for (let node = parent; node && !ts.isStatement(node); node = node.parent) {
    if (ts.isTypeNode(node) || ts.isTypeParameterDeclaration(node)) return false
  }
  return true
}

function insideHoistedFunction(id: ts.Identifier, body: ts.Block): boolean {
  for (let node = id.parent; node && node !== body; node = node.parent) {
    if (node.parent === body && ts.isFunctionDeclaration(node)) return true
  }
  return false
}

function inspectChainUses(fn: ts.SignatureDeclaration, body: ts.Block, chains: Map<string, WriteChain>): Set<ts.CallExpression> {
  const targets = new Set([...chains.values()].flatMap(chain => chain.writes.map(write => write.lhs)))
  const uses = new Map<string, ts.Identifier[]>()
  walkWithScope(fn, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    if (!isSourceValueReference(id)) return
    if (scopeOf(id.text) === body) {
      const refs = uses.get(id.text) ?? []
      refs.push(id)
      uses.set(id.text, refs)
    }
    const chain = chains.get(id.text)
    if (!chain || chain.blocked || scopeOf(id.text) !== chain.binding.owner || targets.has(id)) return
    if (id.pos < chain.binding.name.end || isAssignmentTargetIdentifier(id) ||
        inPlaceWriteRootedAt(id, scopeOf) || insideHoistedFunction(id, body)) {
      chain.blocked = true
      return
    }
    chain.reads.push(id)
  })
  for (const chain of chains.values()) inspectEarlyClosures(chain, body, uses)
  return accessorCalls(body, uses)
}

function accessorCalls(body: ts.Block, uses: ReadonlyMap<string, ts.Identifier[]>): Set<ts.CallExpression> {
  const calls = new Set<ts.CallExpression>()
  for (const stmt of body.statements) {
    if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Const)) continue
    for (const decl of stmt.declarationList.declarations) {
      const name = accessorName(decl)
      if (!name) continue
      for (const ref of uses.get(name.text) ?? []) {
        const call = ref.parent
        if (ts.isCallExpression(call) && call.expression === ref && !call.arguments.length && call.pos >= decl.end) {
          calls.add(call)
        }
      }
    }
  }
  return calls
}

function accessorName({ name, initializer }: ts.VariableDeclaration): ts.Identifier | undefined {
  if (!initializer || !ts.isCallExpression(initializer) || !ts.isIdentifier(initializer.expression)) return
  const factory = initializer.expression
  if (ts.isIdentifier(name) && isImportedReactive(factory, 'createMemo')) return name
  if (!ts.isArrayBindingPattern(name)) return
  const first = name.elements[0]
  if (first && ts.isBindingElement(first) && !first.dotDotDotToken && !first.initializer &&
      ts.isIdentifier(first.name) && isImportedReactive(factory, 'createSignal')) return first.name
}

function topLevelConst(value: ts.Node, body: ts.Block): ts.Identifier | undefined {
  const decl = value.parent
  if (!ts.isVariableDeclaration(decl) || decl.initializer !== value || !ts.isIdentifier(decl.name)) return
  const list = decl.parent
  if (!ts.isVariableDeclarationList(list) || !(list.flags & ts.NodeFlags.Const)) return
  if (ts.isVariableStatement(list.parent) && list.parent.parent === body) return decl.name
}

function closureCalls(
  binding: ts.Identifier, key: string | undefined, body: ts.Block, uses: ReadonlyMap<string, ts.Identifier[]>,
): ts.CallExpression[] | undefined {
  const calls: ts.CallExpression[] = []
  for (const ref of uses.get(binding.text) ?? []) {
    if (ref.pos < binding.end) return
    const alias = topLevelConst(ref, body)
    if (alias) {
      const nested = closureCalls(alias, key, body, uses)
      if (!nested) return
      calls.push(...nested)
      continue
    }
    const accessor = ref.parent
    const callee = key === undefined ? ref : accessor
    if (key !== undefined && (!ts.isPropertyAccessExpression(accessor) ||
        accessor.expression !== ref || accessor.questionDotToken || accessor.name.text !== key)) return
    const call = callee.parent
    if (!ts.isCallExpression(call) || call.expression !== callee || call.questionDotToken ||
        call.arguments.length || !topLevelConst(call, body)) return
    calls.push(call)
  }
  return calls
}

function closureBinding(arrow: ts.ArrowFunction, body: ts.Block) {
  const prop = arrow.parent
  if (!ts.isPropertyAssignment(prop)) return { binding: topLevelConst(arrow, body) }
  const holder = prop.parent
  if (!ts.isIdentifier(prop.name) || !ts.isObjectLiteralExpression(holder) || holder.properties.length !== 1 || prop.name.text === '__proto__') return
  return { binding: topLevelConst(holder, body), key: prop.name.text }
}

function isEagerMemo(arrow: ts.ArrowFunction, read: ts.Identifier, body: ts.Block): boolean {
  const call = arrow.parent
  if (arrow.body !== read || !ts.isCallExpression(call) || call.arguments[0] !== arrow ||
      !ts.isIdentifier(call.expression) || !topLevelConst(call, body)) return false
  return isImportedReactive(call.expression, 'createMemo')
}

function isImportedReactive(id: ts.Identifier, name: string): boolean {
  const sf = id.getSourceFile()
  let imported = false
  walkWithScope(sf, (node, _parent, _shadowed, _isShadowed, scopeOf) => {
    if (node !== id || scopeOf(id.text) !== sf) return
    imported = sf.statements.some(stmt => {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) ||
          stmt.moduleSpecifier.text !== '@barefootjs/client' || stmt.importClause?.isTypeOnly) return false
      const specifiers = stmt.importClause?.namedBindings
      return specifiers !== undefined && ts.isNamedImports(specifiers) && specifiers.elements.some(specifier =>
        !specifier.isTypeOnly && specifier.name.text === id.text && (specifier.propertyName ?? specifier.name).text === name)
    })
  })
  return imported
}

// Computed names run when their containing object or class is defined.
// An instance initializer runs at construction, wherever that happens.
function deferringAncestor(read: ts.Identifier, body: ts.Block): ts.Node | undefined {
  for (let child: ts.Node = read, node = child.parent; node && node !== body && node !== body.parent; child = node, node = node.parent) {
    if (ts.isFunctionLike(node) && !ts.isComputedPropertyName(child)) return node
    if (ts.isPropertyDeclaration(node) && child === node.initializer &&
        !node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword)) return node
  }
}

function inspectEarlyClosures(chain: WriteChain, body: ts.Block, uses: ReadonlyMap<string, ts.Identifier[]>): void {
  if (chain.blocked) return
  for (const read of chain.reads) {
    if (read.pos >= chain.writes.at(-1)!.statement.end) continue
    const fn = deferringAncestor(read, body)
    if (!fn) continue
    if (!ts.isArrowFunction(fn) || fn.parameters.length || fn.modifiers?.length || ts.isBlock(fn.body)) {
      chain.blocked = true
      return
    }
    if (isEagerMemo(fn, read, body)) continue
    const origin = closureBinding(fn, body)
    let value = fn.body
    while (ts.isPropertyAccessExpression(value)) value = value.expression
    const calls = origin?.binding && value === read ? closureCalls(origin.binding, origin.key, body, uses) : undefined
    if (!calls?.length) {
      chain.blocked = true
      return
    }
    for (const call of calls) chain.calls.set(call, { body: fn.body, read })
  }
}

/** The pure expressions admitted in a write that can still return an object. */
function mayCarryReference(expr: ts.Expression): boolean {
  if (isTransparentWrapper(expr)) return mayCarryReference(expr.expression)
  if (ts.isIdentifier(expr) || ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr)) return true
  if (ts.isConditionalExpression(expr)) return mayCarryReference(expr.whenTrue) || mayCarryReference(expr.whenFalse)
  if (!ts.isBinaryExpression(expr)) return false
  switch (expr.operatorToken.kind) {
    case ts.SyntaxKind.AmpersandAmpersandToken:
    case ts.SyntaxKind.BarBarToken:
    case ts.SyntaxKind.QuestionQuestionToken:
      return mayCarryReference(expr.left) || mayCarryReference(expr.right)
    default:
      return false
  }
}

function mayWriteReference({ operator, right }: Write): boolean {
  return operator === null ? mayCarryReference(right) : operator === '&&' || operator === '||' || operator === '??'
}

function blockAliasedWrites(fn: ts.SignatureDeclaration, sf: ts.SourceFile, chains: Map<string, WriteChain>): void {
  const names = [...chains.values()]
    .filter(chain => !chain.blocked && (needsTimeline(chain, chain.writes) || chain.writes.some(mayWriteReference)))
    .map(chain => chain.binding.name)
  if (names.length === 0) return
  // Keep the original assignment visible to the statement-write refusal pass
  // when a later mutation can reach the value through a different binding.
  for (const name of collectLocalReferenceWrites(sf, fn, names, id => !isSourceValueReference(id))) {
    chains.get(name.text)!.blocked = true
  }
}

function isInsideRhs(read: ts.Identifier, write: Write): boolean {
  return write.right.pos <= read.pos && read.end <= write.right.end
}

function earlierReads(chain: WriteChain, writes: readonly Write[]): ts.Identifier[] {
  return chain.reads.filter(read => read.pos < chain.writes.at(-1)!.statement.end &&
    !writes.some(write => isInsideRhs(read, write)))
}

function initialVersionDeclaration(chain: WriteChain): ts.VariableDeclarationList | undefined {
  const decl = ts.findAncestor(chain.binding.name, ts.isVariableDeclarationList)
  if (!decl || decl.declarations.length !== 1) return
  const name = decl.declarations[0]!.name
  if (!ts.isObjectBindingPattern(name) || name.elements.length === 1) return decl
}

function needsTimeline(chain: WriteChain, writes: readonly Write[]): boolean {
  return isUninitialized(chain.binding.name) || chain.writes.some(write => write.extended) || earlierReads(chain, writes).length > 0
}

function eligibleChains(
  chains: Iterable<WriteChain>, body: ts.Block, accessors: ReadonlySet<ts.CallExpression>, refusals: TimingRefusal[],
): Set<WriteChain> {
  const active = new Set([...chains].filter(chain => !chain.blocked))
  for (;;) {
    const writes = [...active].flatMap(chain => chain.writes)
    const candidates = [...active].filter(chain => needsTimeline(chain, writes))
    const calls = new Set([...accessors, ...candidates.flatMap(chain => [...chain.calls.keys()])])
    const reordered = candidates.length && firstTimelineBarrier(body, writes, calls)
    const blocked = [...active].filter(chain => {
      const early = earlierReads(chain, writes)
      if (!needsTimeline(chain, writes)) return ts.isVariableDeclaration(chain.binding.name.parent)
      if (ts.isBlock(chain.binding.owner) && !initialVersionDeclaration(chain)) return true
      if (early.some(read => ts.findAncestor(read, ts.isVariableStatement)?.parent !== body)) return true
      if (!reordered) return false
      refusals.push({ body, write: chain.writes[0]!, reason: 'An operation before a later declaration may change its inputs.' })
      return true
    })
    if (!blocked.length) return active
    for (const chain of blocked) active.delete(chain)
  }
}

/** Init emits declarations before imperative statements. A timeline can only
 * cross an operation if its evaluation order is represented in those declarations. */
function firstTimelineBarrier(
  body: ts.Block, writes: readonly Write[], calls: ReadonlySet<ts.CallExpression>,
): ts.Statement | undefined {
  const normalized = new Set<ts.Statement>(writes.map(write => write.statement))
  let lastDeclarationPos = -1
  for (const stmt of body.statements) {
    if (ts.isVariableStatement(stmt) || normalized.has(stmt)) lastDeclarationPos = stmt.pos
  }
  return body.statements.find(stmt => {
    if (stmt.pos >= lastDeclarationPos || normalized.has(stmt)) return false
    if (ts.isVariableStatement(stmt)) {
      return stmt.declarationList.declarations.some(decl => decl.initializer && hasUnscheduledEffect(decl.initializer, calls))
    }
    return !ts.isEmptyStatement(stmt) && !ts.isFunctionDeclaration(stmt) && !ts.isTypeAliasDeclaration(stmt) &&
      !ts.isInterfaceDeclaration(stmt)
  })
}

function hasUnscheduledEffect(node: ts.Node, calls: ReadonlySet<ts.CallExpression>): boolean {
  if (ts.isFunctionExpression(node) || ts.isArrowFunction(node)) return false
  if (ts.isCallExpression(node)) return unscheduledCall(node, calls)
  if (ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node)) return true
  if (ts.isBinaryExpression(node) && !isPureOperator(node.operatorToken.kind)) return true
  if (ts.isDeleteExpression(node) || ts.isPostfixUnaryExpression(node)) return true
  if (ts.isPrefixUnaryExpression(node) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) return true
  return ts.forEachChild(node, child => hasUnscheduledEffect(child, calls) || undefined) ?? false
}

function unscheduledCall(call: ts.CallExpression, calls: ReadonlySet<ts.CallExpression>): boolean {
  if (calls.has(call)) return false
  if (!ts.isIdentifier(call.expression)) return true
  if (isImportedReactive(call.expression, 'createSignal')) {
    return call.arguments.some(arg => hasUnscheduledEffect(arg, calls))
  }
  const computation = call.arguments[0]
  return !isImportedReactive(call.expression, 'createMemo') || !computation || !ts.isArrowFunction(computation) ||
    hasUnscheduledEffect(computation.body, calls) || call.arguments.slice(1).some(arg => hasUnscheduledEffect(arg, calls))
}

function writeVersion(write: Write, current: string, next: string, sf: ts.SourceFile): Edit[] {
  const start = write.statement.getStart(sf)
  const rightStart = write.right.getStart(sf)
  const prefix = `const ${next} = ${write.operator === null ? '' : `${current} ${write.operator} (`}`
  const lines = countNewlines(sf.text.slice(start, write.operatorEnd))
  const trivia = sf.text.slice(write.operatorEnd, rightStart)
  return [
    { start, end: rightStart, text: prefix + '\n'.repeat(lines) + (trivia === ' ' ? '' : trivia) },
    { start: write.right.end, end: write.statement.end, text: write.operator === null ? ';' : ');' },
  ]
}

function versionChain(
  chain: WriteChain, sf: ts.SourceFile, names: FreshNames, timeline: boolean, snapshots: Map<string, SnapshotKind>,
  snapshotWrites: boolean,
): Edit[] {
  const initial = chain.binding.name
  const base = initial.text
  // An explicit property key keeps the initial prop access separate from
  // the local snapshot after a shorthand body binding becomes a const.
  const renameProp = timeline && ts.isBlock(chain.binding.owner) &&
    ts.isBindingElement(initial.parent) && !initial.parent.propertyName
  const zero = isUninitialized(initial) || renameProp ? names.next(base) : base
  if (repeatsShorthandSnapshot(chain)) snapshots.set(zero, 'prop')
  let current = zero
  const versions = chain.writes.map(write => {
    const next = names.next(base)
    if (snapshotWrites) snapshots.set(next, 'init')
    const edits = writeVersion(write, current, next, sf)
    current = next
    return { end: write.statement.end, name: next, edits }
  })
  const edits = versions.flatMap(version => version.edits)
  if (zero !== base) {
    edits.push({ start: initial.getStart(sf), end: initial.end, text: renameProp ? `${base}: ${zero}` : zero })
  }
  versions.reverse()
  const specialized = new Set<ts.Identifier>()
  for (const [call, { body, read }] of chain.calls) {
    specialized.add(read)
    const version = versions.find(version => version.end <= call.pos)?.name ?? zero
    const start = body.getStart(sf)
    const text = sf.text.slice(start, read.getStart(sf)) + version + sf.text.slice(read.end, body.end)
    edits.push({ start: call.getStart(sf), end: call.end, text: `(${text})` })
  }
  for (const read of chain.reads) {
    if (specialized.has(read)) continue
    const version = versions.find(version => version.end <= read.pos)?.name ?? zero
    if (version === base) continue
    // Shorthand spells a property key as well as reading a binding.
    const text = ts.isShorthandPropertyAssignment(read.parent) ? `${base}: ${version}` : version
    edits.push({ start: read.getStart(sf), end: read.end, text })
  }
  return edits
}

/** Publish each later value at its write site. */
function versionWrites(
  body: ts.Block, sf: ts.SourceFile, names: FreshNames, refusals: TimingRefusal[],
): { edits: Edit[]; hasTimeline: boolean; snapshots: Map<string, SnapshotKind> } | undefined {
  const fn = body.parent
  if (!ts.isFunctionLike(fn)) return
  const bindings = versionedBindings(body, fn)
  if (bindings.size === 0) return
  const chains = collectWriteChains(body, bindings, refusals)
  if (chains.size === 0) return
  const accessors = inspectChainUses(fn, body, chains)
  blockAliasedWrites(fn, sf, chains)
  refuseClassDeclarations(chains.values(), body, refusals)
  refuseShadowedUndefined(chains.values(), body, sf, refusals)
  if (containsJsx(body)) {
    const candidates = [...chains.values()]
    const props = fn.parameters[0]?.name
    refuseUninitializedMemberReads(candidates, body, props, refusals)
    refuseReorderedMemberWrites(candidates, body, props, accessors, refusals)
  }
  const active = [...eligibleChains(chains.values(), body, accessors, refusals)]
  const writes = active.flatMap(chain => chain.writes)
  const timeline = active.filter(chain => needsTimeline(chain, writes))
  const hasTimeline = timeline.length > 0
  const snapshots = new Map<string, SnapshotKind>()
  const edits = [
    ...initialVersionEdits(timeline, sf),
    ...active.flatMap(chain => {
      const snapshotWrites = needsInitForMemberReads(chain.writes, fn.parameters[0]?.name)
      return versionChain(chain, sf, names, timeline.includes(chain), snapshots, snapshotWrites)
    }),
  ]
  if (hasTimeline) edits.push(...separateTimelineStatements(body, sf))
  return { edits, hasTimeline, snapshots }
}

function containsJsx(node: ts.Node): boolean {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true
  return ts.forEachChild(node, child => containsJsx(child) || undefined) ?? false
}

function refuseShadowedUndefined(
  chains: Iterable<WriteChain>, body: ts.Block, sf: ts.SourceFile, refusals: TimingRefusal[],
): void {
  const pending = new Map([...chains].filter(chain => isUninitialized(chain.binding.name))
    .map(chain => [chain.binding.name, chain]))
  if (!pending.size) return
  walkWithScope(sf, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    const chain = pending.get(id)
    if (!chain || !scopeOf('undefined')) return
    chain.blocked = true
    refusals.push({ body, write: chain.writes[0]!, reason: 'A local binding shadows the initial undefined value.' })
  })
}

function isUninitialized(name: ts.Identifier): boolean {
  const declaration = name.parent
  return ts.isVariableDeclaration(declaration) && !declaration.initializer
}

function refuseClassDeclarations(chains: Iterable<WriteChain>, body: ts.Block, refusals: TimingRefusal[]): void {
  for (const chain of chains) {
    const write = chain.writes.at(-1)!
    const inEarlierClass = chain.reads.some(read => read.pos < write.statement.end &&
      ts.findAncestor(read, ts.isClassDeclaration)?.parent === body)
    if (!inEarlierClass) continue
    chain.blocked = true
    refusals.push({ body, write, reason: 'The initialization order of a local class declaration cannot be represented.' })
  }
}

// Init declarations already use source lines to order independent evaluations.
function separateTimelineStatements(body: ts.Block, sf: ts.SourceFile): Edit[] {
  return body.statements.slice(1).flatMap((stmt, i) => {
    const start = stmt.getStart(sf)
    const previousEnd = body.statements[i]!.end
    return sf.getLineAndCharacterOfPosition(start).line === sf.getLineAndCharacterOfPosition(previousEnd).line
      ? [{ start, end: start, text: '\n' }]
      : []
  })
}

function initialVersionEdits(chains: readonly WriteChain[], sf: ts.SourceFile): Edit[] {
  return chains.flatMap(chain => {
    const decl = initialVersionDeclaration(chain)
    if (!decl) return []
    const keyword = decl.getFirstToken(sf)!
    const edits = [{ start: keyword.getStart(sf), end: keyword.end, text: 'const' }]
    const initial = decl.declarations[0]!
    if (!initial.initializer) {
      if (initial.exclamationToken) {
        edits.push({ start: initial.exclamationToken.getStart(sf), end: initial.exclamationToken.end, text: '' })
      }
      edits.push({ start: initial.end, end: initial.end, text: ' = undefined' })
    }
    return edits
  })
}

/**
 * The binding's value after `stmt`, given its value `current` before; `null`
 * when `stmt` is not foldable.
 *
 * A trivial `current` (a binding, a literal) may be read any number of times,
 * or not at all. A computed one (left by an earlier assignment inside the
 * same statement) must be evaluated exactly once and before anything else, as
 * the original evaluated it, so only a compound assignment (`x += e`, whose
 * `e` does not read `x`) or an empty statement may follow it: an overwrite
 * would drop its evaluation, and any other read could repeat or reorder it.
 */
function foldStatement(
  stmt: ts.Statement, name: string, current: Value, sf: ts.SourceFile, allowExtended = false,
): Value | null {
  if (ts.isEmptyStatement(stmt)) return current
  if (ts.isBlock(stmt)) return foldSequence(stmt.statements, name, current, sf)
  if (ts.isIfStatement(stmt)) return current.trivial ? foldIf(stmt, name, current, sf) : null
  const assignment = reassignment(stmt, name)
  if (!assignment) return null
  const value = substitute(assignment.right, name, current.text, sf)
  if (assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return current.trivial ? { text: value.text, trivial: value.reads === 0 && isTrivial(assignment.right) } : null
  }
  const kind = assignment.operatorToken.kind
  const op = COMPOUND_OPERATORS.get(kind) ?? (allowExtended ? EXTENDED_COMPOUND_OPERATORS.get(kind) : undefined)
  if (op === undefined || (!current.trivial && value.reads > 0)) return null
  return { text: `((${current.text}) ${op} (${value.text}))`, trivial: false }
}

/** `name = e` / `name op= e` with a side-effect-free `e`, as an expression statement. */
function reassignment(stmt: ts.Statement, name: string): ts.BinaryExpression | null {
  if (!ts.isExpressionStatement(stmt)) return null
  const expr = skipParens(stmt.expression)
  if (!ts.isBinaryExpression(expr)) return null
  const target = skipParens(expr.left)
  return ts.isIdentifier(target) && target.text === name && isPure(expr.right) ? expr : null
}

/** Statements in order: each reads the value the previous one left. */
function foldSequence(stmts: readonly ts.Statement[], name: string, current: Value, sf: ts.SourceFile): Value | null {
  let value = current
  for (const s of stmts) {
    const next = foldStatement(s, name, value, sf)
    if (next === null) return null
    value = next
  }
  return value
}

/** A conditional evaluates its test, then only the branch it takes. `current` is trivial here. */
function foldIf(stmt: ts.IfStatement, name: string, current: Value, sf: ts.SourceFile): Value | null {
  if (!isPure(stmt.expression)) return null
  const whenTrue = foldStatement(stmt.thenStatement, name, current, sf)
  if (whenTrue === null) return null
  const whenFalse = stmt.elseStatement ? foldStatement(stmt.elseStatement, name, current, sf) : current
  if (whenFalse === null) return null
  const test = substitute(stmt.expression, name, current.text, sf)
  return { text: `((${test.text}) ? (${whenTrue.text}) : (${whenFalse.text}))`, trivial: false }
}

/** `expr`'s source text with every read of `name` replaced by `(current)`, and how many reads there were. */
function substitute(expr: ts.Expression, name: string, current: string, sf: ts.SourceFile): { text: string; reads: number } {
  const start = expr.getStart(sf)
  const reads: ts.Identifier[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return
    if (ts.isIdentifier(node) && node.text === name && !isPropertyName(node)) reads.push(node)
    ts.forEachChild(node, visit)
  }
  visit(expr)
  let out = expr.getText(sf)
  for (const id of [...reads].reverse()) {
    const at = id.getStart(sf) - start
    out = `${out.slice(0, at)}(${current})${out.slice(at + id.text.length)}`
  }
  return { text: out, reads: reads.length }
}

function isPropertyName(id: ts.Identifier): boolean {
  const p = id.parent
  return ts.isPropertyAccessExpression(p) && p.name === id
}

const PURE_LEAF_KINDS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.Identifier,
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.BigIntLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.NullKeyword,
])

/**
 * Whether evaluating `expr` has no side effects and reads nothing a
 * statement between the declaration and the reassignment could change:
 * identifiers, literals, member reads and operators only.
 */
function isPure(expr: ts.Expression): boolean {
  const e = skipParens(expr)
  if (PURE_LEAF_KINDS.has(e.kind)) return true
  const operands = pureOperands(e)
  return operands !== null && operands.every(isPure)
}

/** The sub-expressions of a side-effect-free form, or `null` for any other form. */
function pureOperands(e: ts.Expression): readonly ts.Expression[] | null {
  if (ts.isPropertyAccessExpression(e) || ts.isTypeOfExpression(e)) return [e.expression]
  if (ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)) return [e.expression]
  if (ts.isElementAccessExpression(e)) return [e.expression, e.argumentExpression]
  if (ts.isConditionalExpression(e)) return [e.condition, e.whenTrue, e.whenFalse]
  if (ts.isTemplateExpression(e)) return e.templateSpans.map(s => s.expression)
  if (ts.isPrefixUnaryExpression(e)) {
    const sideEffect = e.operator === ts.SyntaxKind.PlusPlusToken || e.operator === ts.SyntaxKind.MinusMinusToken
    return sideEffect ? null : [e.operand]
  }
  if (ts.isBinaryExpression(e)) return isPureOperator(e.operatorToken.kind) ? [e.left, e.right] : null
  return null
}

/** A binary operator that neither assigns nor sequences. */
function isPureOperator(op: ts.SyntaxKind): boolean {
  const isAssignment = op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment
  return !isAssignment && op !== ts.SyntaxKind.CommaToken
}

function skipParens(expr: ts.Expression): ts.Expression {
  let e = expr
  while (ts.isParenthesizedExpression(e)) e = e.expression
  return e
}

function countNewlines(text: string): number {
  let n = 0
  for (const ch of text) if (ch === '\n') n++
  return n
}

/**
 * Blank each removed statement to spaces, keeping its newlines so later
 * lines keep their numbers. `surplus` newlines the folded initializer added
 * are taken back out of the blanked text (or, when negative, added to it).
 */
function blankStatements(stmts: readonly ts.Statement[], sf: ts.SourceFile, surplus: number): Edit[] {
  let pending = surplus
  return stmts.map((s, k) => {
    let text = ''
    for (const ch of s.getText(sf)) {
      if (ch !== '\n') text += ' '
      else if (pending > 0) pending--
      else text += '\n'
    }
    if (k === stmts.length - 1 && pending < 0) text += '\n'.repeat(-pending)
    return { start: s.getStart(sf), end: s.getEnd(), text }
  })
}
