/**
 * What a read of a literal const's member (`QS[0]`, `QS[9]`, `REC['k']`,
 * `NEST.a.c`) sees, decided from the const's parsed literal value — the ONE
 * decision behind every template adapter's compile-time member lookup of a
 * module or component-local array / object literal const.
 *
 * The template receives the props, not the module's consts, so a read the
 * lookup does not answer falls back to a lowering that reads the const as a
 * template variable. That variable does not exist: some engines render it
 * empty by accident, others fail the render (Perl `strict`, Go's field
 * lookup). So a key the literal provably lacks is answered here too, as
 * `undefined`, which every emitter already spells. A key the literal lacks
 * but its prototype has (`REC['toString']`, `QS['map']`) reads a function
 * in JS, which no template can render; that read is `inherited`, and
 * `spellStaticConstMember` refuses it with BF101 where the adapter spells
 * it; `checkLiteralConstReads` does for a value the server render
 * computes without an emitter.
 */

import { hasStableRenderValue } from './stable-render-binding.ts'
import { resolveStaticConstBinding } from './augment-inherited-props.ts'
import { exprToString, type ObjectLiteralProperty, type ParsedExpr } from './expression-parser.ts'
import { literalMemberIndex } from './literal-member-index.ts'
import type { CompilerError, IRMetadata, SourceLocation } from './types.ts'

type StaticConstants = IRMetadata['localConstants'] | undefined

/**
 * A literal const member read:
 *
 *   - `value`: the read's value as a typed `ParsedExpr` — a string or number
 *     `literal`, a unary `-` over a number literal, or the identifier
 *     `undefined` for a key the literal provably lacks;
 *   - `inherited`: a key only the prototype has (a function in JS);
 *   - `unresolvable`: a key an object literal's spread of a source this
 *     cannot expand (a call, a `let`, an array, a member of a non-literal)
 *     may bring, and no later entry of the literal overrides (#3944).
 *
 * `null` when the read is not a member of a literal const, or the literal
 * cannot answer it (a hole or spread before the element, a non-literal
 * value, an `__proto__` key); the caller falls back to its generic lowering.
 */
export type StaticConstMemberRead =
  | { kind: 'value'; expr: ParsedExpr }
  | { kind: 'inherited'; key: string }
  | { kind: 'unresolvable' }

const UNDEFINED_EXPR: ParsedExpr = { kind: 'identifier', name: 'undefined' }

/** The literal key of an index (`QS[-1]`, `QS[-0]`), as JS converts it to a property key. */
export function staticIndexKey(index: ParsedExpr): string | null {
  if (index.kind === 'literal' && (index.literalType === 'string' || index.literalType === 'number')) {
    return String(index.value)
  }
  if (
    index.kind === 'unary' && index.op === '-' &&
    index.argument.kind === 'literal' && index.argument.literalType === 'number' &&
    typeof index.argument.value === 'number'
  ) {
    return String(-index.argument.value)
  }
  return null
}

/**
 * Read `key` of `object`, where `object` is a literal const (`QS`) or a
 * literal-valued member of one (`NEST.a`). `isShadowed` is REQUIRED for the
 * same reason as in `lookupStaticRecordLiteral`.
 */
export function readStaticConstMember(
  object: ParsedExpr,
  key: string,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
): StaticConstMemberRead | null {
  const receiver = staticLiteralValue(object, constants, isShadowed)
  if (receiver === null) return null
  const read = readLiteralMember(receiver, key)
  if (read === null || read.kind !== 'value') return read
  return isRenderableScalar(read.expr) ? read : null
}

/**
 * The value of a literal const member read, or `null` when the read has no
 * compile-time value (including an `inherited` read, refused separately).
 */
export function lookupStaticConstMember(
  object: ParsedExpr,
  key: string,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
): ParsedExpr | null {
  const read = readStaticConstMember(object, key, constants, isShadowed)
  return read?.kind === 'value' ? read.expr : null
}

/** The place of an `inherited` read, as far as the caller of `spellStaticConstMember` knows it. */
export interface InheritedReadPlace {
  loc: SourceLocation
  /** `false` when `/* @client *\/` cannot defer the read. */
  deferrable?: boolean
}

/** Where a template adapter records the refusal of an `inherited` read. */
export interface StaticConstMemberSink {
  readonly errors: CompilerError[]
  readonly componentName: string
}

/**
 * The value a template adapter spells for a literal const member read it is
 * emitting, as `lookupStaticConstMember`; and, for a key only the literal's
 * prototype has (`REC['toString']`, `QS['map']`), or a key of an object
 * literal whose spread of a source Phase 1 cannot expand may bring
 * (`{ ...mk() }`), BF101 recorded in `sink`.
 * Every template adapter's member and index emitters (value, condition and
 * child-prop position, and a constant or function body the adapter inlines)
 * read through this, so the refusal fires exactly where a template would
 * spell the read: a position deferred with `/* @client *\/`, a method the
 * template never renders, or a name a binding shadows never reaches it.
 * `where` is what the caller knows about the read's place: its location,
 * and whether `/* @client *\/` can defer it (a child component's prop
 * cannot be: the component renders on the server either way).
 */
export function spellStaticConstMember(
  object: ParsedExpr,
  key: string,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
  sink: StaticConstMemberSink,
  where?: InheritedReadPlace,
): ParsedExpr | null {
  const read = readStaticConstMember(object, key, constants, isShadowed)
  if (read?.kind === 'inherited') {
    const text = exprToString({ kind: 'member', object, property: key, computed: false, optional: false })
    recordRefusedRead(
      `\`${text}\` reads a key the const's literal value does not have but its prototype does, so JS reads an inherited ` +
        'function there. A template holds the literal value without a prototype, so the server render cannot give the JS answer.',
      'Read a key the literal lists',
      sink,
      where,
    )
    return null
  }
  if (read?.kind === 'unresolvable') {
    const text = exprToString({ kind: 'member', object, property: key, computed: false, optional: false })
    recordRefusedRead(
      `\`${text}\` reads a const whose object literal spreads a value a template cannot compute (a call, a \`let\`, an array, ` +
        'a member of a non-literal), and no later entry sets the key, so the key may come from the spread. The template receives ' +
        'the props, not the module\'s consts, so the server render has no value for it.',
      'Spread only literal consts, or list the key after the spread',
      sink,
      where,
    )
    return null
  }
  return read?.kind === 'value' ? read.expr : null
}

/**
 * BF101 for `object[index]` read with an index that is not a literal key
 * (`B[props.key]`, `B[i]`, `B?.[sig()]`), when `object` is an object const
 * whose spread `flattenObjectSpreads` could not expand. Any key may come from
 * that spread, so the read has no compile-time answer and no template binds
 * the const (#3944). A literal const whose entries are all known is not
 * refused here: it is read through the adapters' own lookups.
 */
export function refuseComputedConstRead(
  object: ParsedExpr,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
  sink: StaticConstMemberSink,
  where?: InheritedReadPlace,
): void {
  const receiver = staticLiteralValue(object, constants, isShadowed)
  if (receiver?.kind !== 'object-literal' || !receiver.properties.some(p => p.kind === 'spread')) return
  const text = exprToString(object)
  recordRefusedRead(
    `\`${text}[…]\` reads a const whose object literal spreads a value a template cannot compute (a call, a \`let\`, an array, ` +
      'a member of a non-literal) with a key only known at run time, so the key may come from the spread. The template receives ' +
      'the props, not the module\'s consts, so the server render has no value for it.',
    'Spread only literal consts, or defer the read to the client',
    sink,
    where,
  )
}

function recordRefusedRead(message: string, advice: string, sink: StaticConstMemberSink, where: InheritedReadPlace | undefined): void {
  if (sink.errors.some(e => e.code === 'BF101' && e.message === message)) return
  sink.errors.push({
    code: 'BF101',
    severity: 'error',
    message,
    loc: where?.loc ?? { file: `${sink.componentName}.tsx`, start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
    suggestion: where?.deferrable === false
      ? { message: `${advice}.` }
      : {
          message: `${advice}, or defer the read to the client with /* @client */.`,
          escape: [{ kind: 'client-directive' }],
        },
  })
}

/**
 * The expression a literal const, or a member of one read by literal keys
 * (`H.get`, `NEST.a[0]`), holds: whatever the literal lists there, a
 * function included. `null` when no literal const answers the read.
 */
export function staticConstValue(
  expr: ParsedExpr,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
): ParsedExpr | null {
  return staticLiteralValue(expr, constants, isShadowed)
}

/** The literal (array / object / scalar) `expr` evaluates to, read through literal consts. */
function staticLiteralValue(
  expr: ParsedExpr,
  constants: StaticConstants,
  isShadowed: (name: string) => boolean,
): ParsedExpr | null {
  if (expr.kind === 'identifier') {
    const binding = resolveStaticConstBinding(expr.name, constants, isShadowed)
    const value = binding?.parsed
    if (value?.kind === 'array-literal') return value
    return value?.kind === 'object-literal' ? flattenObjectSpreads(value, constants, binding?.isModule === true) : null
  }
  const key = expr.kind === 'member' ? expr.property : expr.kind === 'index-access' ? staticIndexKey(expr.index) : null
  if (key === null || (expr.kind !== 'member' && expr.kind !== 'index-access')) return null
  const receiver = staticLiteralValue(expr.object, constants, isShadowed)
  if (receiver === null) return null
  const read = readLiteralMember(receiver, key)
  return read?.kind === 'value' ? read.expr : null
}

/** Nested spreads past this depth are left unresolved (a chain this long is not a realistic const). */
const MAX_SPREAD_DEPTH = 8

/**
 * An object literal with each `...NAME` spread of a literal const replaced by
 * that const's own entries, in place: JS copies the source's own keys into the
 * object at the spread's position, so a later entry of the same key still
 * overrides an earlier one (`readObjectMember`). Phase 1 decides this once for
 * every adapter (#3916).
 *
 * A spread this cannot expand stays in the literal, and `readObjectMember`
 * then answers a key listed after it only: a source that is not a literal
 * const or a literal object member of one (`...R.sub`), a const that is not
 * a literal object, a `let` or one the component changes, a call, an array,
 * or a name that is not provably the module's. A read of any other key is
 * refused (`spellStaticConstMember`, #3944). Names in a module const's
 * initializer are the module's, so they resolve only against module consts,
 * never against a component binding of the same name.
 */
function flattenObjectSpreads(
  literal: Extract<ParsedExpr, { kind: 'object-literal' }>,
  constants: StaticConstants,
  inModule: boolean,
  depth = 0,
): SpreadSource['literal'] {
  return flattenObjectProperties(literal, expr => spreadSourceEntries(expr, constants, inModule, depth))
}

/** Project members from a settled object whose spread operands are already inlined. */
export function flattenLiteralObjectSpreads(literal: SpreadSource['literal']): SpreadSource['literal'] {
  return flattenObjectProperties(literal, expr => expr.kind === 'object-literal' ? flattenLiteralObjectSpreads(expr).properties : null)
}

function flattenObjectProperties(
  literal: SpreadSource['literal'],
  spreadEntries: (expr: ParsedExpr) => readonly ObjectLiteralProperty[] | null,
): SpreadSource['literal'] {
  if (!literal.properties.some(p => p.kind === 'spread')) return literal
  const properties: ObjectLiteralProperty[] = []
  for (const p of literal.properties) {
    const source = p.kind === 'spread' ? spreadEntries(p.expr) : null
    if (source) properties.push(...source)
    else properties.push(p)
  }
  return { ...literal, properties }
}

/** The entries a spread of `expr` contributes, or `null` when it is not a literal const object this can expand. */
function spreadSourceEntries(
  expr: ParsedExpr,
  constants: StaticConstants,
  inModule: boolean,
  depth: number,
): readonly ObjectLiteralProperty[] | null {
  return spreadSourceLiteral(expr, constants, inModule, depth)?.literal.properties ?? null
}

/** A spread source's object literal with its own spreads expanded, and whether the const that declares it is the module's. */
interface SpreadSource {
  literal: Extract<ParsedExpr, { kind: 'object-literal' }>
  inModule: boolean
}

/**
 * The object literal a spread of `expr` copies: a literal const (`...R`), or
 * a literal object a literal const holds under literal keys (`...R.sub`,
 * `...R['sub']`). Anything else (a call, an array, a `let`) is `null`.
 */
function spreadSourceLiteral(
  expr: ParsedExpr,
  constants: StaticConstants,
  inModule: boolean,
  depth: number,
): SpreadSource | null {
  if (depth >= MAX_SPREAD_DEPTH) return null
  if (expr.kind === 'identifier') return spreadSourceBinding(expr.name, constants, inModule, depth)
  if (expr.kind !== 'member' && expr.kind !== 'index-access') return null
  const key = expr.kind === 'member' ? expr.property : staticIndexKey(expr.index)
  if (key === null) return null
  const base = spreadSourceLiteral(expr.object, constants, inModule, depth + 1)
  if (!base) return null
  const read = readObjectMember(base.literal.properties, key)
  if (read?.kind !== 'value' || read.expr.kind !== 'object-literal') return null
  return { literal: flattenObjectSpreads(read.expr, constants, base.inModule, depth + 1), inModule: base.inModule }
}

function spreadSourceBinding(name: string, constants: StaticConstants, inModule: boolean, depth: number): SpreadSource | null {
  const source = inModule
    ? constants?.find(c => c.isModule && c.name === name && hasStableRenderValue(c))
    : resolveStaticConstBinding(name, constants, () => false)
  if (source?.parsed?.kind !== 'object-literal') return null
  const moduleBinding = source.isModule === true
  return { literal: flattenObjectSpreads(source.parsed, constants, moduleBinding, depth + 1), inModule: moduleBinding }
}

/**
 * `key` of an array or object literal: its value, `undefined` for a key it
 * provably lacks, `inherited` for a key only its prototype has, or `null`
 * when the literal cannot answer.
 */
export function readLiteralMember(receiver: ParsedExpr, key: string): StaticConstMemberRead | null {
  if (receiver.kind === 'array-literal') return readArrayMember(receiver.elements, key)
  if (receiver.kind === 'object-literal') return readObjectMember(receiver.properties, key)
  return null
}

/**
 * An array literal's `length`, element, or missing key. A hole or spread
 * (`unsupported`) at or before an index makes the element unknown, and
 * anywhere makes the length (so whether an index is past the end) unknown.
 */
function readArrayMember(elements: readonly ParsedExpr[], key: string): StaticConstMemberRead | null {
  const unknownAt = elements.findIndex(e => e.kind === 'unsupported')
  if (key === 'length') {
    return unknownAt >= 0 ? null : { kind: 'value', expr: numberLiteral(elements.length) }
  }
  const index = literalMemberIndex(key)
  if (index.kind === 'literal' && typeof index.value === 'number') {
    if (unknownAt >= 0 && unknownAt <= index.value) return null
    if (index.value < elements.length) return { kind: 'value', expr: elements[index.value] }
    return unknownAt >= 0 ? null : { kind: 'value', expr: UNDEFINED_EXPR }
  }
  // Not an array index (`'01'`, `'-1'`, `'foo'`): no element holds it, and a
  // spread or hole adds none.
  if (key in Array.prototype) return { kind: 'inherited', key }
  return { kind: 'value', expr: UNDEFINED_EXPR }
}

/**
 * An object literal's own key, or a key it provably lacks. The last entry
 * for a key wins, so the entries are read from the end: a key listed after
 * every spread is that entry's value whatever the spread brings. A spread
 * the literal still holds (one `flattenObjectSpreads` could not expand) is
 * `unresolvable` for any key listed before it, or not listed at all, since
 * the spread may bring that key. An `__proto__` entry sets the prototype
 * instead of a key, so it makes the literal unknown (`null`).
 */
function readObjectMember(properties: readonly ObjectLiteralProperty[], key: string): StaticConstMemberRead | null {
  if (properties.some(p => p.kind === 'prop' && p.key === '__proto__')) return null
  for (const p of [...properties].reverse()) {
    if (p.kind === 'spread') return { kind: 'unresolvable' }
    if (p.key === key) return { kind: 'value', expr: p.value }
  }
  if (key in Object.prototype) return { kind: 'inherited', key }
  return { kind: 'value', expr: UNDEFINED_EXPR }
}

/** A value every template emitter spells as the source would: a string or number, or `undefined`. */
function isRenderableScalar(expr: ParsedExpr): boolean {
  if (expr.kind === 'identifier') return expr.name === 'undefined'
  if (expr.kind === 'literal') return expr.literalType === 'string' || expr.literalType === 'number'
  return (
    expr.kind === 'unary' && expr.op === '-' &&
    expr.argument.kind === 'literal' && expr.argument.literalType === 'number'
  )
}

function numberLiteral(value: number): ParsedExpr {
  return { kind: 'literal', value, literalType: 'number', raw: String(value) }
}
