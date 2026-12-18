/**
 * Normalize render-time reassignments before component analysis.
 *
 * Destructured prop bindings keep their declarations and defaults (#3590).
 * Each supported write gets a fresh const at its statement position.
 * Earlier reads are admitted only in the RHS of another normalized write.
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
import { collectLocalReferenceWrites, inPlaceWriteRootedAt } from './module-reference-kind.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'
import { isNonReferenceIdentifierPosition, isValueReferenceIdentifier } from './value-references.ts'

/** Folded values longer than this are left unfolded. */
const MAX_FOLDED_LENGTH = 4000

interface Edit {
  start: number
  end: number
  text: string
}

/**
 * Fold single-name declarations, and version straight-line assignments to
 * destructured props. Return `null` when neither applies. Preserve line
 * counts where possible so later source locations stay valid.
 */
export function foldRenderReassignmentsInSource(source: string, filePath: string): string | null {
  if (!source.includes('=') || !source.includes('{')) return null
  const parse = (text: string) => ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let sf = parse(source)
  const edits: Edit[] = []
  const names = new FreshNames(sf)
  if (source.includes('let ')) {
    for (const body of topLevelFunctionBodies(sf)) foldBlock(body.statements, sf, names, edits)
  }
  const folded = applyEdits(source, edits)
  if (edits.length) sf = parse(folded)
  const versions = topLevelFunctionBodies(sf).flatMap(body => versionDestructuredWrites(body, sf, names))
  return versions.length || edits.length ? applyEdits(folded, versions) : null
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

function foldBlock(statements: ts.NodeArray<ts.Statement>, sf: ts.SourceFile, names: FreshNames, edits: Edit[]): void {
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
      const next = foldStatement(statements[j]!, name, { text: ref, trivial: true }, sf)
      if (next === null || next.text.length > MAX_FOLDED_LENGTH) break
      if (!value.trivial) bindings.push(`const ${ref} = ${value.text}; `)
      value = next
      last = j
    }
    if (last === i) continue
    const stmt = statements[i]!
    const initText = decl.initializer.getText(sf)
    const prefix = bindings.join('')
    edits.push({ start: stmt.getStart(sf), end: stmt.getStart(sf), text: prefix })
    edits.push({ start: decl.initializer.getStart(sf), end: decl.initializer.getEnd(), text: value.text })
    const surplus = countNewlines(prefix) + countNewlines(value.text) - countNewlines(initText)
    edits.push(...blankStatements(statements.slice(i + 1, last + 1), sf, surplus))
    i = last
  }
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

interface DestructuredBinding {
  name: ts.Identifier
  owner: ts.Node
}

interface Write {
  statement: ts.ExpressionStatement
  right: ts.Expression
  lhs: ts.Identifier
  operatorEnd: number
  operator: string | null
}

interface WriteChain {
  binding: DestructuredBinding
  writes: Write[]
  reads: ts.Identifier[]
  blocked: boolean
}

function addBindings(
  pattern: ts.ObjectBindingPattern, owner: ts.Node, into: Map<string, DestructuredBinding>,
): void {
  for (const { name, dotDotDotToken, propertyName } of pattern.elements) {
    if (ts.isIdentifier(name) && !dotDotDotToken && (!propertyName || ts.isIdentifier(propertyName))) {
      into.set(name.text, { name, owner })
    }
  }
}

function destructuredBindings(body: ts.Block, fn: ts.SignatureDeclaration): Map<string, DestructuredBinding> {
  const bindings = new Map<string, DestructuredBinding>()
  const props = fn.parameters[0]?.name
  if (!props) return bindings
  if (ts.isObjectBindingPattern(props)) addBindings(props, fn, bindings)
  if (!ts.isIdentifier(props)) return bindings
  for (const stmt of body.statements) addBodyBindings(stmt, props, body, bindings)
  return bindings
}

function addBodyBindings(
  stmt: ts.Statement, props: ts.Identifier, body: ts.Block, into: Map<string, DestructuredBinding>,
): void {
  if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Let)) return
  for (const { name, initializer } of stmt.declarationList.declarations) {
    if (ts.isObjectBindingPattern(name) && initializer && ts.isIdentifier(initializer) && initializer.text === props.text) {
      addBindings(name, body, into)
    }
  }
}

function directWrite(stmt: ts.Statement): Write | undefined {
  if (!ts.isExpressionStatement(stmt)) return
  const expr = skipParens(stmt.expression)
  if (!ts.isBinaryExpression(expr)) return
  const lhs = skipParens(expr.left)
  if (!ts.isIdentifier(lhs)) return
  const kind = expr.operatorToken.kind
  const operator = kind === ts.SyntaxKind.EqualsToken ? null : COMPOUND_OPERATORS.get(kind)
  if (operator === undefined || !isPure(expr.right)) return
  return { statement: stmt, right: expr.right, lhs, operatorEnd: expr.operatorToken.end, operator }
}

function collectWriteChains(
  body: ts.Block, bindings: ReadonlyMap<string, DestructuredBinding>,
): Map<string, WriteChain> {
  const chains = new Map<string, WriteChain>()
  for (const stmt of body.statements) {
    const write = directWrite(stmt)
    if (!write) continue
    const name = write.lhs.text
    const binding = bindings.get(name)
    if (!binding || binding.name.pos >= write.lhs.pos) continue
    let chain = chains.get(name)
    if (!chain) {
      chain = { binding, writes: [], reads: [], blocked: false }
      chains.set(name, chain)
    }
    chain.writes.push(write)
  }
  return chains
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

function inspectChainUses(fn: ts.SignatureDeclaration, body: ts.Block, chains: Map<string, WriteChain>): void {
  const targets = new Set([...chains.values()].flatMap(chain => chain.writes.map(write => write.lhs)))
  walkWithScope(fn, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    const chain = chains.get(id.text)
    if (!chain || chain.blocked || scopeOf(id.text) !== chain.binding.owner) return
    if (targets.has(id) || !isSourceValueReference(id)) return
    if (id.pos < chain.binding.name.end || isAssignmentTargetIdentifier(id) ||
        inPlaceWriteRootedAt(id, scopeOf) || insideHoistedFunction(id, body)) {
      chain.blocked = true
      return
    }
    chain.reads.push(id)
  })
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
    .filter(chain => !chain.blocked && chain.writes.some(mayWriteReference))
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

/** An earlier read may only occur in the RHS of a write that will itself become a declaration. */
function eligibleChains(chains: Iterable<WriteChain>): Set<WriteChain> {
  const active = new Set([...chains].filter(chain => !chain.blocked))
  for (;;) {
    const writes = [...active].flatMap(chain => chain.writes)
    const blocked = [...active].filter(chain => chain.reads.some(read =>
      read.pos < chain.writes.at(-1)!.statement.end && !writes.some(write => isInsideRhs(read, write))))
    if (!blocked.length) return active
    for (const chain of blocked) active.delete(chain)
  }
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

function versionChain(chain: WriteChain, sf: ts.SourceFile, names: FreshNames): Edit[] {
  const base = chain.binding.name.text
  let current = base
  const versions = chain.writes.map(write => {
    const next = names.next(base)
    const edits = writeVersion(write, current, next, sf)
    current = next
    return { end: write.statement.end, name: next, edits }
  })
  const edits = versions.flatMap(version => version.edits)
  versions.reverse()
  for (const read of chain.reads) {
    const version = versions.find(version => version.end <= read.pos)
    if (!version) continue
    // Shorthand spells a property key as well as reading a binding.
    const text = ts.isShorthandPropertyAssignment(read.parent) ? `${base}: ${version.name}` : version.name
    edits.push({ start: read.getStart(sf), end: read.end, text })
  }
  return edits
}

/** Keep the prop declaration at version zero and publish each later value at its write site. */
function versionDestructuredWrites(body: ts.Block, sf: ts.SourceFile, names: FreshNames): Edit[] {
  const fn = body.parent
  if (!ts.isFunctionLike(fn)) return []
  const bindings = destructuredBindings(body, fn)
  if (bindings.size === 0) return []
  const chains = collectWriteChains(body, bindings)
  if (chains.size === 0) return []
  inspectChainUses(fn, body, chains)
  blockAliasedWrites(fn, sf, chains)
  return [...eligibleChains(chains.values())].flatMap(chain => versionChain(chain, sf, names))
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
function foldStatement(stmt: ts.Statement, name: string, current: Value, sf: ts.SourceFile): Value | null {
  if (ts.isEmptyStatement(stmt)) return current
  if (ts.isBlock(stmt)) return foldSequence(stmt.statements, name, current, sf)
  if (ts.isIfStatement(stmt)) return current.trivial ? foldIf(stmt, name, current, sf) : null
  const assignment = reassignment(stmt, name)
  if (!assignment) return null
  const value = substitute(assignment.right, name, current.text, sf)
  if (assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return current.trivial ? { text: value.text, trivial: value.reads === 0 && isTrivial(assignment.right) } : null
  }
  const op = COMPOUND_OPERATORS.get(assignment.operatorToken.kind)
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
