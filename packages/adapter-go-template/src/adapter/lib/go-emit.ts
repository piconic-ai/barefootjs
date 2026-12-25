/**
 * Go html/template emit helpers: string escaping, argument wrapping, `bf_*`
 * runtime-helper call construction, and JSX-literal → Go-literal lowering.
 * Pure free functions — none read adapter instance state.
 */

import type { ArithmeticCoercion, NilReadingSite, SortComparator, SupportResult, ParsedExpr, ScopedOperandTyping } from '@barefootjs/jsx'
import { arithmeticHelper, BindingScope, EMPTY_OPERAND_TYPING, escapeBraceDelimiters, evalBody, isExactly, isNativeToNumber, numberLiteralSpelling, operandFacts, plusSpelling, spellTest, strictEqSpelling, type CallbackCapture, type NativeSafeTable, type NilTestHelper, type PrimitivePlan } from '@barefootjs/jsx'

import { capitalize } from "./go-naming.ts"

/**
 * Keep static template text (a text run or attribute text, already
 * HTML-escaped) from opening a Go action: each `{` before another `{`, or at
 * the end of the text where the adapter may write an action next, prints
 * through `{{"{"}}`, so text that decodes to `{{ 1 }}` renders as written
 * instead of running the action (#3767).
 */
export function escapeGoStaticText(s: string): string {
  return escapeBraceDelimiters(s, '{', GO_ACTION_BRACE)
}

/** A `{` as an output action, which html/template escapes for the context it lands in. */
export const GO_ACTION_BRACE = '{{"{"}}'

/**
 * A `{` left as template text, with nothing after it for the Go lexer to read
 * as `{{`: the comment action prints nothing, and its left trim marker drops
 * the space before it. html/template prints text as written, where it escapes
 * `GO_ACTION_BRACE` (`%7b` in a URL, #4008), but it also reads the text to
 * decide the context of what follows. Only for a place where a `{` cannot
 * change that (`escapeGoUrlText`).
 */
export const GO_TEXT_BRACE = '{ {{- /**/}}'

/**
 * Whether html/template reads the attribute as a URL (or a `srcset`) by its
 * name. A brace is left as text only in these: a `style` or an event handler
 * gives it a meaning, or keeps state that literal text can change, so there
 * it always prints through an action.
 */
export function isGoUrlAttrName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower !== 'style' && GO_NON_PLAIN_ATTR_TYPES.has(lower)
}

/**
 * Whether html/template escapes a value in the attribute by its place in the
 * text (a URL, a `srcset`, a style, an event handler, the `url=` of a
 * `<meta content>`): every name its `attrType` reads so, by a part of the name
 * included (`image-url`, `xlink:href`). A `data-…` name of that kind is
 * written through an action, which html/template does not read
 * (`goAttrNameToken`).
 */
export function isGoContextAttrName(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower.startsWith('data-')) return false
  const local = goLocalAttrName(lower)
  return lower.startsWith('xmlns:') || local === 'content' || isGoNonPlainAttrName(local)
}

/** `isGoContextAttrName` for an event handler alone. */
export function isGoHandlerAttrName(name: string): boolean {
  const lower = name.toLowerCase()
  return isGoContextAttrName(name) && !lower.startsWith('xmlns:') && goLocalAttrName(lower).startsWith('on')
}

/** `isGoContextAttrName` for a URL or a `srcset` alone. */
export function isGoUrlContextAttrName(name: string): boolean {
  const lower = name.toLowerCase()
  const local = goLocalAttrName(lower)
  return isGoContextAttrName(name) && !isGoHandlerAttrName(name)
    && (lower.startsWith('xmlns:') || (local !== 'content' && local !== 'style'))
}

/**
 * Whether html/template escapes a value in the URL attribute `name` by the
 * part of the URL it stands in. A `srcset` has one escape for every place.
 */
export function escapesByUrlPart(name: string): boolean {
  return goLocalAttrName(name.toLowerCase()) !== 'srcset'
}

/** The name html/template classifies: what stands after the namespace prefix. */
function goLocalAttrName(lower: string): string {
  return lower.slice(lower.indexOf(':') + 1)
}

/**
 * The index of the first character of `text` that begins a URL for
 * html/template, or -1. A `{` before it is not left as text, since
 * html/template escapes a value at the start of a URL differently. After it a
 * `{` changes nothing, whatever stands between them: only a `?` or a `#` moves
 * a URL that has begun to another context. A brace itself does not count,
 * since it may print through an action.
 */
export function urlTextStart(text: string): number {
  return text.search(/[^\s{]/)
}

/**
 * Keep literal text of a URL attribute (already HTML-escaped) from opening a
 * Go action, as `escapeGoStaticText` does. `begun` says whether every render
 * prints text before it that begins the URL (`urlTextStart`): the braces after
 * such text stay text, and the ones before it print through an action.
 */
export function escapeGoUrlText(s: string, begun: boolean): string {
  // The first character of the URL goes with the braces before it, so the last
  // of them is not taken for the end of the text. 0 when nothing begins it.
  const split = begun ? 0 : urlTextStart(s) + 1
  if (!begun && split === 0) return escapeGoStaticText(s)
  return escapeGoStaticText(s.slice(0, split)) + escapeBraceDelimiters(s.slice(split), '{', GO_TEXT_BRACE)
}

/**
 * Escape a value for embedding in a Go double-quoted string — a Go-template
 * action (`{{"..."}}`) or Go source. Both lexers reject a raw newline inside
 * the quotes, so line breaks and the other control characters are spelled as
 * escapes; `strconv.Unquote` reads them back to the same characters. Go
 * source also rejects a raw BOM anywhere inside the string.
 */
export function escapeGoString(s: string): string {
  return s.replace(/[\\"\x00-\x1f\x7f\uFEFF]/g, ch => GO_STRING_ESCAPES[ch] ?? `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
}

const GO_STRING_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  '"': '\\"',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\uFEFF': '\\uFEFF',
}

/**
 * Wrap a rendered Go template fragment in parens when it would otherwise parse
 * as multiple sibling args of an enclosing prefix call. A bare identifier /
 * dotted path / quoted literal stays uncluttered; anything containing
 * whitespace (a call, `len ...`) gets `(...)` so `bf_join (...) bf_trim .Raw`
 * doesn't degrade to four args of `bf_join`.
 */
export function wrapIfMultiToken(rendered: string): string {
  if (rendered.startsWith('(') && rendered.endsWith(')')) return rendered
  // Quoted literals may contain spaces but parse as one token — leave alone.
  if (rendered.startsWith('"') && rendered.endsWith('"')) return rendered
  if (/\s/.test(rendered)) return `(${rendered})`
  return rendered
}

export type GoGetter = 'bf_get' | 'bf_get_exact'

/** Nil-safe JS property/index access. */
export function renderGoGet(object: string, key: string, getter: GoGetter = 'bf_get'): string {
  return `${getter} ${wrapIfMultiToken(object)} ${wrapIfMultiToken(key)}`
}

/**
 * The (op, proof) pairs the Go adapter spells with a native template form
 * (`spec/js-primitive-semantics.md`; the plan's `NativeSafeTable`). Step 0 of
 * #3824: filled so the plans describe today's output. Every arithmetic,
 * comparison, `===`, unary minus and index read is a runtime call (`bf_add`,
 * `bf_lt`, `bf_eq`, `bf_neg`, `bf_get`, …); a test is native only on a
 * proven `boolean` (a Go bool), since Go's own truthiness reads an empty
 * slice or map as false and NaN as true (#3824 step 1); `??` is its left
 * operand when the plan proves that never nil, and the nil-test box of
 * `lowerJsNullishValue` otherwise (#3824 step 7): Go's `or` tests truthiness.
 * `primitive-plan-cross-adapter.test.ts` holds the emission to it.
 */
export const GO_NATIVE_SAFE: NativeSafeTable = {
  // The runtime carries JS `undefined` (`bf.Undefined`, `bf_undefined`) apart
  // from `null` (Go nil) (spec/js-undefined-value.md). Every
  // nil test is the runtime's (`bf_is_null` / `bf_is_undefined` /
  // `bf_is_nullish`, `goNilTest`): html/template's `eq x nil` reads both as
  // nil, which only an attribute's omission test (`ne x nil`) may rely on.
  'to-boolean': ['boolean'],
  // A unary `+` over a proven number is the operand itself; anything else
  // takes `bf_to_number` (#3824 step 3). Binary `-` / `*` take `bf_sub` /
  // `bf_mul` whatever the operands.
  'to-number': ['number'],
  // A string `+` is `bf_concat_str`: html/template has no infix operator, so
  // that call is Go's spelling of native concatenation.
  plus: ['string'],
  // A template-literal part or concatenation operand is itself only when it
  // is a proven string; anything else takes `bf_to_string` (#3824 step 4).
  'to-string': ['string'],
  // Always `bf_eq` / `bf_ne`: html/template's `eq` refuses operands of
  // different kinds. Operands proven of different types fold to a constant
  // (#3824 step 8).
  'strict-eq': [],
  relational: [],
  // A unary minus over a non-zero literal folds into the literal; any other
  // operand takes `neg`, which keeps the sign of zero. A literal is native
  // only as a safe integer; `number('<JS spelling>')` otherwise, and `-0` is
  // `neg(0)` (#3824 step 6, pinned by the `primitives/number` vectors).
  neg: [],
  'number-literal': ['safe-integer'],
  // Every `??` is the nil-test box `index (or (bf_keep_nonnil l) (bf_arr r)) 0`
  // (`lowerJsNullishValue`): `bf_keep_nonnil` reads `bf.Undefined` as nil.
  nullish: [],
  get: [],
  // A comparison, `!` and a boolean literal are host booleans already (#3824 step 5).
  'boolean-value': ['boolean'],
}

/** An evaluator body's nil-reading site on Go (`evalBody`), when the caller has the scope's typing. */
export function goNilReadingSite(typing: ScopedOperandTyping | undefined): NilReadingSite | undefined {
  return typing ? { typing } : undefined
}

/**
 * A binary `+` over rendered (already grouped) operands, as its plan names it
 * (#3824 step 4): `bf_add` over two proven numbers, `bf_concat_str` when one
 * operand is a proven string (the other through the runtime's JS `String()`,
 * `bf_to_string`, which spells `null` and a number as JS does), and the
 * runtime's JS `+` (`bf_plus`) otherwise. A null plan takes `bf_plus`.
 */
export function lowerJsPlus(plan: PrimitivePlan | null, l: string, r: string): string {
  const spelled = plusSpelling(plan)
  if (spelled.kind === 'add') return `bf_add ${l} ${r}`
  if (spelled.kind === 'plus') return `bf_plus ${l} ${r}`
  const [ls, rs] = spelled.stringify
  return `bf_concat_str ${ls ? `(bf_to_string ${l})` : l} ${rs ? `(bf_to_string ${r})` : r}`
}

/**
 * A unary `+` over a rendered operand, as its plan names it (#3824 step 3):
 * the operand itself when the plan proves it a number, the runtime's JS
 * ToNumber (`bf_to_number`) otherwise. A null plan takes the helper.
 */
export function lowerJsToNumber(plan: PrimitivePlan | null, rendered: string): string {
  return isNativeToNumber(plan) ? rendered : `bf_to_number ${wrapIfMultiToken(rendered)}`
}

/**
 * Spell an operand's nil reading (`arithmeticOperandCoercion`, #3474) where
 * it reads as `undefined`: through `bf_number`, which maps nil to `NaN`, for
 * a number operand (`'undefined'`); as `NaN` when nil and the operand itself
 * otherwise for a string or boolean relational operand (`'undefined-keep'`,
 * #3824 step 3), which the `bf_lt` helpers must receive unconverted. Any
 * other reading needs no spelling: the helpers read nil as `null`.
 */
export function lowerUndefinedOperand(coercion: ArithmeticCoercion, rendered: string): string {
  const w = wrapIfMultiToken(rendered)
  if (coercion === 'undefined') return `(bf_number ${w})`
  if (coercion === 'undefined-keep') return `(index (or (bf_keep_nonnil ${w}) (bf_arr (bf_number "NaN"))) 0)`
  return rendered
}

/**
 * Whether `expr` lowers to a real Go bool on its own: a comparison, a `!x`
 * (see `lowerJsNot`), or a bool literal. `&&` / `||` do NOT qualify: Go's
 * `and` / `or` return one of their operands, not a bool. A thin wrapper over
 * the primitive plan's classifier (`operandFacts`, #3824 step 0), narrowed to
 * the three node kinds whose own Go form is a bool and read with no name
 * typing. Only `bf_query`'s `include` guard reads it (`lowerUrlGuard`), which
 * needs a Go bool, not a JS truthiness test; every ToBoolean position spells
 * its plan instead (`lowerJsTruthyTest`).
 */
export function isGoBoolShaped(expr: ParsedExpr): boolean {
  if (expr.kind !== 'binary' && expr.kind !== 'unary' && expr.kind !== 'literal') return false
  return isExactly(operandFacts(expr, EMPTY_OPERAND_TYPING.at(BindingScope.EMPTY)), 'boolean')
}

/**
 * Spell the ToBoolean plan of a test, given its already-rendered Go form —
 * the one decision every position that tests a value shares (a `{{if}}`
 * condition, a `bf_ternary` test, a filter predicate, the left operand of a
 * value-position `&&` / `||`). Go's built-in truthiness reads an EMPTY slice
 * or map as false and NaN as true, where JS reads `[]` / `{}` as true and
 * NaN as false, so a test whose plan is not native goes through `bf_truthy`
 * (the runtime's JS `Boolean(x)`); a proven boolean is returned unchanged.
 */
export function lowerJsTruthyTest(plan: PrimitivePlan | null, rendered: string): string {
  return spellTest(plan, rendered, r => `(bf_truthy ${wrapIfMultiToken(r)})`)
}

/**
 * Lower JS `!x`, given the plan of its operand's test and the operand's
 * rendered Go form: `not` over the test (`lowerJsTruthyTest`), parenthesised
 * when multi-token (#2758: `not or a b` parses as `not` applied to 3 args).
 */
export function lowerJsNot(plan: PrimitivePlan | null, rendered: string): string {
  return `not ${wrapIfMultiToken(lowerJsTruthyTest(plan, rendered))}`
}

/**
 * JS `l && r` / `l || r` in a VALUE position, which yields one of its
 * operands. When the plan proves `l` a boolean, Go's own `and` / `or` already
 * do that. Otherwise Go's `and` / `or` would test `l` by Go truthiness (an
 * empty slice is false, NaN true), so `l` is kept or dropped by its JS test
 * instead: `bf_keep_truthy l` (for `||`) is the one-element slice `[l]` when
 * `l` is JS-truthy and an empty slice otherwise, `bf_keep_falsy l` (for
 * `&&`) the reverse. Go reads a one-element slice as true and an empty one as
 * false, so `or` stops at `l`'s box when it holds the result and only then
 * skips `r` (the short circuit); `index … 0` unboxes the operand. Each
 * operand is rendered once, so a chain `a || b || c …` grows linearly.
 */
export function lowerJsLogicalValue(op: '&&' | '||', plan: PrimitivePlan | null, l: string, r: string): string {
  const wl = wrapIfMultiToken(l)
  const wr = wrapIfMultiToken(r)
  if (lowerJsTruthyTest(plan, l) === l) return `${op === '&&' ? 'and' : 'or'} ${wl} ${wr}`
  const keep = op === '&&' ? 'bf_keep_falsy' : 'bf_keep_truthy'
  return `index (or (${keep} ${wl}) (bf_arr ${wr})) 0`
}

/**
 * How a value-position `l ?? r` is spelled (#3824 step 7): its nullish plan,
 * whether a leaf `l` reads an absent value as a Go zero where that changes
 * the result (`absentIsZero`), and, for a compound `l`, the leaves of it Go
 * stores that way, which `lowerAbsentAsNil` reads as nil (`absentLeaves`;
 * null when there are none or none changes the result).
 */
export interface NullishSpelling {
  readonly plan: PrimitivePlan | null
  readonly absentIsZero: boolean
  readonly absentLeaves?: ReadonlySet<ParsedExpr> | null
}

/**
 * JS `l ?? r`, given its spelling and the rendered operands (#3824 step 7).
 * A left operand the plan proves never nil is the result itself, even when
 * it is `false` / `0` / `''` / NaN. A left operand Go stores as a concrete
 * zero when JS sees it omitted (`absentIsZero`) has no nil to test, so
 * Go's truthiness `or` gives the fallback for the absent value. Any other
 * `l` is boxed by its nil test: `bf_keep_nonnil l` is `[l]` unless `l` is
 * nil, an empty slice otherwise, so Go's `or` stops at the box exactly when
 * JS yields `l` and evaluates `r` only otherwise (the short circuit);
 * `index … 0` unboxes the operand. Each operand is rendered once, so
 * `a ?? b ?? c …` grows linearly.
 */
export function lowerJsNullishValue(spelling: NullishSpelling, l: string, r: string): string {
  const { plan, absentIsZero } = spelling
  if (plan?.mode === 'native' && plan.op === 'nullish') return l
  if (absentIsZero) return `or ${wrapIfMultiToken(l)} ${wrapIfMultiToken(r)}`
  return `index (or (bf_keep_nonnil ${wrapIfMultiToken(l)}) (bf_arr ${wrapIfMultiToken(r)})) 0`
}

/**
 * The JS type of the Go zero value an absent read takes (#3824 step 7):
 * `''` for a string, `0` for a number, `false` for a boolean, and
 * `'unknown'` when the read's scalar type is not one of them.
 */
export type GoZeroKind = 'string' | 'number' | 'boolean' | 'unknown'

/**
 * Whether `expr` is the literal Go zero value of `kind`: `''` for a string,
 * `0` for a number, `false` for a boolean. A zero of another type (`?? 0`
 * over a string) is not: it differs from the value an absent read takes.
 */
export function isGoZeroLiteralOf(expr: ParsedExpr, kind: GoZeroKind): boolean {
  if (expr.kind !== 'literal') return false
  if (kind === 'string') return expr.value === ''
  if (kind === 'boolean') return expr.value === false
  return kind === 'number' && expr.literalType === 'number' && Number(expr.value) === 0
}

/**
 * The `GoZeroKind` of a concrete scalar Go type: `string`, a Go number type
 * or `bool`; null for any other type (a named alias), whose kind the caller
 * reads from the operand's facts instead.
 */
export function goZeroKindOfGoType(goType: string): GoZeroKind | null {
  if (goType === 'string') return 'string'
  if (goType === 'bool') return 'boolean'
  return GO_NUMBER_TYPES.has(goType) ? 'number' : null
}

const GO_NUMBER_TYPES: ReadonlySet<string> = new Set([
  'int', 'int8', 'int16', 'int32', 'int64', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'float32', 'float64',
])

/**
 * How {@link lowerAbsentAsNil} renders the operands of a compound `??` left
 * operand in one walker (a value emitter, a condition walker, a filter
 * predicate); null from any of them is that walker's refusal, passed up.
 */
export interface AbsentAsNilWalker {
  /** An operand rendered as the walker always renders it. */
  operand(e: ParsedExpr): string | null
  /** A ternary whose branch renders, where given, replace the walker's own. */
  ternary(e: Extract<ParsedExpr, { kind: 'conditional' }>, consequent: string | undefined, alternate: string | undefined): string | null
  /** The plan the walker spells a `&&` / `||` / `??` node with. */
  logicalPlan(e: Extract<ParsedExpr, { kind: 'logical' }>): PrimitivePlan | null
}

/**
 * A compound left operand of `l ?? r` (a `??`, `&&`, `||` or ternary) with
 * each of its `absent` leaves read as nil when Go holds its zero value
 * (#3824 step 7). Those leaves are reads Go stores as a concrete scalar
 * although JS may see them omitted (an alias-typed prop, an optional row
 * field, `searchParams().get`), so an absent one holds `''` / `0` / `false`
 * where JS holds `undefined`. Each becomes `or x nil` (nil exactly when Go
 * reads `x` as false), and the operators around it are spelled as usual
 * over the converted operands, so the value the compound yields is nil
 * exactly where JS yields `undefined` from such a leaf. The caller tests that
 * value with the one nil box of `lowerJsNullishValue`, so `r` is rendered
 * once and evaluated only when the box is empty. A leaf in a `&&` / `||`
 * operand or a ternary branch is converted in place: the conversion adds no
 * fallback, so nothing is evaluated eagerly that was lazy before. Operands
 * that hold no such leaf render as the walker renders them.
 */
export function lowerAbsentAsNil(walker: AbsentAsNilWalker, absent: ReadonlySet<ParsedExpr>, e: ParsedExpr): string | null {
  if (!holdsAbsentLeaf(e, absent)) return walker.operand(e)
  const sub = (x: ParsedExpr): string | null => lowerAbsentAsNil(walker, absent, x)
  if (e.kind === 'conditional') {
    const consequent = holdsAbsentLeaf(e.consequent, absent) ? sub(e.consequent) : undefined
    const alternate = holdsAbsentLeaf(e.alternate, absent) ? sub(e.alternate) : undefined
    return consequent === null || alternate === null ? null : walker.ternary(e, consequent, alternate)
  }
  if (e.kind === 'logical') {
    const l = sub(e.left)
    const r = l === null ? null : sub(e.right)
    if (l === null || r === null) return null
    const plan = walker.logicalPlan(e)
    if (e.op !== '??') return lowerJsLogicalValue(e.op, plan, l, r)
    return lowerJsNullishValue({ plan, absentIsZero: false }, l, r)
  }
  const leaf = walker.operand(e)
  return leaf === null ? null : `or ${wrapIfMultiToken(leaf)} nil`
}

/** Whether `e` is, or can yield as its value, one of the `absent` leaves of {@link lowerAbsentAsNil}. */
function holdsAbsentLeaf(e: ParsedExpr, absent: ReadonlySet<ParsedExpr>): boolean {
  if (absent.has(e)) return true
  if (e.kind === 'logical') return holdsAbsentLeaf(e.left, absent) || holdsAbsentLeaf(e.right, absent)
  if (e.kind === 'conditional') return holdsAbsentLeaf(e.consequent, absent) || holdsAbsentLeaf(e.alternate, absent)
  return false
}

/** Whether a Go field type is a concrete scalar, which cannot hold nil (not `interface{}`, a slice, a map or a pointer). */
export function isConcreteScalarGoType(goType: string): boolean {
  return goType !== 'interface{}' && goType !== 'any' && !goType.startsWith('[]') && !goType.startsWith('map[') && !goType.startsWith('*')
}

/**
 * JS `l && r` / `l || r` in a TEST position (an `{{if}}` condition, a filter
 * predicate, the operand of `!`), given each operand's test
 * (`lowerJsTruthyTest`): only the truthiness of the result is read, and it is
 * `ToBoolean(l) && ToBoolean(r)` (`||` likewise), so Go's short-circuiting
 * `and` / `or` over the two tests is exact and yields a Go bool.
 */
export function lowerJsLogicalTest(op: '&&' | '||', lTest: string, rTest: string): string {
  return `${op === '&&' ? 'and' : 'or'} ${wrapIfMultiToken(lTest)} ${wrapIfMultiToken(rTest)}`
}

/**
 * `html/template`'s `attrTypeMap` entries whose content type is NOT escaped
 * as plain attribute text — URL, CSS, JS and srcset. (Its "unsafe" and HTML
 * entries — `value`, `type`, `srcdoc`, … — escape exactly like plain text.)
 */
const GO_NON_PLAIN_ATTR_TYPES: ReadonlySet<string> = new Set([
  'action', 'archive', 'background', 'cite', 'classid', 'codebase', 'data',
  'formaction', 'href', 'icon', 'longdesc', 'manifest', 'poster', 'profile',
  'src', 'srcset', 'style', 'usemap', 'xmlns',
])

/** `attrTypeMap` entries escaped as plain text that would otherwise hit the
 *  `src` / `uri` / `url` heuristic below. */
const GO_PLAIN_ATTR_TYPES_WITH_URL_HEURISTIC_NAME: ReadonlySet<string> = new Set(['srcdoc'])

/**
 * Whether `name` is an inert `data-…` attribute whose dynamic value
 * html/template would NOT escape as plain attribute text. Its `attrType`
 * lowercases the name and strips ONE leading `data-` before classifying, so
 * `data-on…` lands in the `on…` event-handler bucket (a string value renders
 * as a quoted JS string literal, #3309), `data-href` / `data-style` /
 * `data-srcset` take their namesake's URL / CSS / srcset escaping, and a
 * remaining name containing `src`, `uri` or `url` (`data-src`,
 * `data-image-url`) is escaped as a URL — percent-normalized (`a%20b`), and
 * replaced with `#ZgotmplZ` for a non-web scheme (#3326). The reference
 * renders all of them as plain text. This mirrors that classification
 * exactly, so a `data-*` name html/template already treats as plain
 * (`data-state`, `data-key`, `data-value`) keeps its literal form. Only the
 * `data-` form qualifies: a real `href` / `src` / `style` / handler
 * attribute keeps html/template's contextual escaping, so an untrusted value
 * can never become an executable URL, style or handler.
 */
export function isGoNonPlainDataAttrName(name: string): boolean {
  const lower = name.toLowerCase()
  if (!lower.startsWith('data-')) return false
  return isGoNonPlainAttrName(lower.slice(5))
}

/** `isGoNonPlainDataAttrName` for the lower-case `name` without its `data-` prefix. */
function isGoNonPlainAttrName(name: string): boolean {
  if (GO_NON_PLAIN_ATTR_TYPES.has(name)) return true
  if (GO_PLAIN_ATTR_TYPES_WITH_URL_HEURISTIC_NAME.has(name)) return false
  return name.startsWith('on') || name.includes('src') || name.includes('uri') || name.includes('url')
}

/**
 * The attribute-name text to emit before a `="…"` value holding actions. A
 * `data-…` name html/template would escape as non-plain
 * (`isGoNonPlainDataAttrName`) is emitted through the `bf_attr_name` action
 * instead of as literal text: html/template does not classify an
 * action-supplied (`template.HTMLAttr`) name, so the value that follows is
 * escaped as plain attribute text whatever its shape — a bare action, a
 * template literal's text-plus-actions, an `{{if}}` chain. A `<script>` type
 * (`onScript`) also uses the action, so html/template never reads a type whose
 * value it cannot see: Go 1.25 and 1.26 read such an empty type differently.
 * The host asks for it in a conditional branch, which Go 1.25 split, and
 * before an unconditional value when the body prints as one typed action
 * (#4008, `printsScriptBodyAsAction`). `goRawTextContext` relies on this.
 */
export function goAttrNameToken(name: string, onScript = false): string {
  const scriptType = onScript && name.toLowerCase() === 'type'
  return scriptType || isGoNonPlainDataAttrName(name) ? `{{bf_attr_name ${JSON.stringify(name)}}}` : name
}

/**
 * Parenthesize a compound Go template argument (`or .Checked false`) so a
 * primitive call reads it as ONE argument — unwrapped, the parser splits it
 * into three and `bf_string` fails with "want 1 got 3".
 */
export function wrapGoArg(arg: string): string {
  if (!/\s/.test(arg)) return arg
  if (arg.startsWith('(') && arg.endsWith(')')) return arg
  return `(${arg})`
}

/**
 * Emit the `bf_sort` call:
 *
 *   bf_sort <recv> (<keyKind> <keyName> <compareType> <direction>)+
 *
 *   keyKind:      "self" | "field"
 *   keyName:      "" when keyKind=self; capitalised field name otherwise
 *   compareType:  "numeric" | "string" | "auto"
 *   direction:    "asc" | "desc"
 *
 * The 4-string group repeats once per comparison key: a simple comparator emits
 * one group; a `||`-chained multi-key comparator emits one per operand, applied
 * in order as tie-breakers by the variadic `bf_sort` runtime. Capitalisation
 * mirrors the Go struct-field convention so the runtime's reflect lookup
 * matches without a recapitalise step.
 */
export function emitBfSort(recv: string, c: SortComparator): string {
  const groups = c.keys.map((k) => {
    const keyName = k.key.kind === 'field' ? capitalize(k.key.field) : ''
    return `"${k.key.kind}" "${keyName}" "${k.type}" "${k.direction}"`
  })
  return `bf_sort ${wrapIfMultiToken(recv)} ${groups.join(' ')}`
}

/**
 * Build the `bf_env` base_env argument for a callback body's captures
 * (`evalBody`): one `"name" <value>` pair each, the value lowered to its Go
 * template value via `emit`. No captures → the bare `bf_env` (an empty env).
 */
function emitEvalEnvArg(captured: readonly CallbackCapture[], emit: (e: ParsedExpr) => string): string {
  if (captured.length === 0) return 'bf_env'
  const pairs = captured.map(
    ({ name, value }) => `"${escapeGoString(name)}" ${wrapIfMultiToken(emit(value))}`,
  )
  return `(bf_env ${pairs.join(' ')})`
}

/**
 * Emit a `.sort(cmp)` via the evaluator (#2018): the comparator body travels as
 * serialized-ParsedExpr JSON, evaluated per comparison against `{paramA, paramB,
 * …captured}`. Returns null when the comparator can't be evaluated (e.g. a
 * `localeCompare` body — `serializeParsedExpr` refuses it), so the caller falls
 * back to the structured `bf_sort`. A `||`-chained multi-key comparator needs no
 * special handling — JS `0 || next` is exactly the tie-break semantics.
 */
export function emitSortEval(
  recv: string,
  body: ParsedExpr,
  params: string[],
  emit: (e: ParsedExpr) => string,
  propsObject: string,
  typing?: ScopedOperandTyping,
): string | null {
  // A comparator needs both params; a wrong-arity arrow would bind the wrong
  // env (or treat a real param as a free var), so fail over to the structured
  // fallback / BF101 instead of inventing default names.
  if (params.length < 2) return null
  const paramA = params[0]
  const paramB = params[1]
  const evaluable = evalBody(body, new Set([paramA, paramB]), propsObject, goNilReadingSite(typing))
  if (evaluable === null) return null
  const env = emitEvalEnvArg(evaluable.captured, emit)
  return `bf_sort_eval ${wrapIfMultiToken(recv)} "${escapeGoString(evaluable.json)}" "${paramA}" "${paramB}" ${env}`
}

/**
 * Emit a `.reduce(fn, init)` via the evaluator (#2018): the reducer body travels
 * as serialized-ParsedExpr JSON, folded over the receiver from `init`. Returns
 * null when the body can't be evaluated, or when `init` isn't a string/number
 * literal (a non-literal seed has no template-time value). A numeric seed is
 * passed through `bf_number` (handles any decimal incl. negative / float); a
 * string seed as a quoted string.
 */
export function emitReduceEval(
  recv: string,
  body: ParsedExpr,
  params: string[],
  init: ParsedExpr,
  direction: 'left' | 'right',
  emit: (e: ParsedExpr) => string,
  propsObject: string,
  typing?: ScopedOperandTyping,
): string | null {
  // A reducer needs both the accumulator and the element param; a wrong-arity
  // arrow would bind the wrong env, so refuse cleanly (→ BF101) rather than
  // defaulting the names.
  if (params.length < 2) return null
  const paramAcc = params[0]
  const paramItem = params[1]
  // Only a literal seed has a template-time value; anything else (an identifier
  // / call) can't be folded here, so bail to the structured-less fallback (BF101).
  let initGo: string
  if (init.kind === 'literal' && init.literalType === 'string') {
    initGo = `"${escapeGoString(String(init.value))}"`
  } else if (init.kind === 'literal' && init.literalType === 'number') {
    initGo = `(bf_number "${escapeGoString(init.raw ?? String(init.value))}")`
  } else {
    return null
  }
  const evaluable = evalBody(body, new Set([paramAcc, paramItem]), propsObject, goNilReadingSite(typing))
  if (evaluable === null) return null
  const env = emitEvalEnvArg(evaluable.captured, emit)
  return `bf_reduce_eval ${wrapIfMultiToken(recv)} "${escapeGoString(evaluable.json)}" "${paramAcc}" "${paramItem}" ${initGo} "${direction}" ${env}`
}

/**
 * Emit a higher-order predicate call via the evaluator (#2018, P2): the
 * predicate body (already a `ParsedExpr` on the `higher-order` IR node) travels
 * as serialized-ParsedExpr JSON, evaluated per element against `{param,
 * …captured}`. Generalizes the field-equality / truthiness catalogues of
 * `bf_filter` / `bf_find` / `bf_every` / `bf_some` to any pure predicate body.
 * Returns null when the predicate is outside the evaluator surface (e.g. a
 * method-call predicate — `serializeParsedExpr` refuses it), so the caller
 * falls back to the structured helper / template-block path.
 *
 *   <func> <recv> "<json>" "<param>" [<extraArgs>…] <env>
 *
 * `extraArgs` are inserted between the param name and the env — used for the
 * find / findIndex `forward` bool (`true` = find / findIndex, `false` =
 * findLast / findLastIndex).
 */
export function emitPredicateEval(
  funcName: string,
  recv: string,
  predicate: ParsedExpr,
  param: string,
  emit: (e: ParsedExpr) => string,
  propsObject: string,
  extraArgs: string[] = [],
  typing?: ScopedOperandTyping,
): string | null {
  const evaluable = evalBody(predicate, new Set([param]), propsObject, goNilReadingSite(typing))
  if (evaluable === null) return null
  const env = emitEvalEnvArg(evaluable.captured, emit)
  const extra = extraArgs.length > 0 ? ` ${extraArgs.join(' ')}` : ''
  return `${funcName} ${wrapIfMultiToken(recv)} "${escapeGoString(evaluable.json)}" "${param}"${extra} ${env}`
}

/**
 * Emit a `.flatMap(proj)` via the evaluator (#2018, P3): the projection body
 * (e.g. `i.tags` / `[i.a, i.b]`) is serialized and evaluated per element by
 * `bf_flat_map_eval`, which flattens the results one level. Returns null when
 * the projection is outside the evaluator surface (→ caller pushes BF101).
 */
export function emitFlatMapEval(
  recv: string,
  body: ParsedExpr,
  param: string,
  emit: (e: ParsedExpr) => string,
  propsObject: string,
  typing?: ScopedOperandTyping,
): string | null {
  const evaluable = evalBody(body, new Set([param]), propsObject, goNilReadingSite(typing))
  if (evaluable === null) return null
  const env = emitEvalEnvArg(evaluable.captured, emit)
  return `bf_flat_map_eval ${wrapIfMultiToken(recv)} "${escapeGoString(evaluable.json)}" "${param}" ${env}`
}

/**
 * Emit a value-producing `.map(cb)` via the evaluator (#2073): the projection
 * body is serialized and evaluated per element by `bf_map_eval`, one result
 * per element (no flatten — the JS `.map` contract). Composes through the
 * array-method chain (`bf_join (bf_map_eval …) " "`). Returns null when the
 * projection is outside the evaluator surface (→ caller pushes BF101). The
 * JSX-returning `.map` is an IRLoop upstream and never reaches this emit.
 */
export function emitMapEval(
  recv: string,
  body: ParsedExpr,
  param: string,
  emit: (e: ParsedExpr) => string,
  propsObject: string,
  typing?: ScopedOperandTyping,
): string | null {
  const evaluable = evalBody(body, new Set([param]), propsObject, goNilReadingSite(typing))
  if (evaluable === null) return null
  const env = emitEvalEnvArg(evaluable.captured, emit)
  return `bf_map_eval ${wrapIfMultiToken(recv)} "${escapeGoString(evaluable.json)}" "${param}" ${env}`
}

/**
 * Make an equality comparison string-tolerant when exactly one side is a Go
 * string literal: JS `sorted === 'asc'` is loosely false for `sorted = false`,
 * but Go's template `eq` ERRORS on bool-vs-string (`incompatible types for
 * comparison`). Routing the non-literal side through `bf_string` preserves JS
 * comparison semantics for every concrete type while leaving same-kind
 * comparisons untouched.
 */
export function stringTolerantEqOperands(l: string, r: string): [string, string] {
  const isStrLit = (x: string) => /^"(?:[^"\\]|\\.)*"$/.test(x)
  if (isStrLit(l) === isStrLit(r)) return [l, r]
  // Keep `wrapGoArg`'s parens: a compound operand must reach `bf_string` as ONE
  // argument — `(bf_string (or .Placement "top"))`, not `(bf_string or …)`.
  const wrap = (x: string) => (isStrLit(x) ? x : `(bf_string ${wrapGoArg(x)})`)
  return [wrap(l), wrap(r)]
}

/**
 * The folded `===` / `!==` of operands proven of different primitive types
 * (`true` / `false`, #3824 step 8), or null for any other plan. Every other
 * strict equality takes `bf_eq` / `bf_ne` ({@link goComparisonCall}).
 */
export function goStrictEqConst(op: string, left: ParsedExpr, right: ParsedExpr, plan: PrimitivePlan | null): string | null {
  // A nil test is `goNilTest`'s (`goComparisonCall`).
  if (plan?.op === 'nil-test') return null
  const eq = strictEqSpelling(op, left, right, plan)
  return eq?.kind === 'const' ? String(eq.value) : null
}

const GO_COMPARISON_HELPERS: Readonly<Record<string, string>> = {
  '===': 'bf_eq', '==': 'bf_eq', '!==': 'bf_ne', '!=': 'bf_ne',
  '<': 'bf_lt', '<=': 'bf_le', '>': 'bf_gt', '>=': 'bf_ge',
}

/**
 * The Go call for a JS equality / relational operator, or `null` for any
 * other operator. Every comparison goes through the runtime's `bf_eq` /
 * `bf_lt` / … rather than html/template's built-in `eq` / `lt` / …: those
 * refuse operands of different numeric kinds ("incompatible types for
 * comparison"), so a fractional `number[]` element compared against an
 * integer literal (`value > 0`) aborted the render (#3330). The helpers
 * compare numbers by value across Go kinds and otherwise follow JS (strict
 * equality never coerces; relational operators compare two strings by code
 * unit and anything else as numbers). Equality keeps
 * `stringTolerantEqOperands`' string-literal side handling. Operands must
 * already be `wrapIfMultiToken`-wrapped; `operands` (the parsed sides) lets
 * an equality against `undefined` lower to a nil test.
 */
export function goComparisonCall(
  op: string, l: string, r: string, operands?: readonly [ParsedExpr, ParsedExpr],
): string | null {
  const helper = GO_COMPARISON_HELPERS[op]
  if (!helper) return null
  if (helper === 'bf_eq' || helper === 'bf_ne') {
    // A comparison against `null` / `undefined` is a nil test, never a
    // string comparison, which would also match a present `''` (#3435).
    // `===` is strict, `==` loose (spec/js-undefined-value.md, decision 7).
    const nilSide = operands ? nilLiteralSide(operands) : null
    if (nilSide !== null) {
      const helperName = op === '==' || op === '!=' ? 'is_nullish' : nilSide.literal
      return goNilTest(helperName, helper === 'bf_ne', nilSide.index === 1 ? l : r)
    }
    const [el, er] = stringTolerantEqOperands(l, r)
    return `${helper} ${wrapIfMultiToken(el)} ${wrapIfMultiToken(er)}`
  }
  return `${helper} ${l} ${r}`
}

/** The `null` literal or the `undefined` identifier, by the nil test it names. */
function nilLiteralOf(e: ParsedExpr): 'is_null' | 'is_undefined' | null {
  if (e.kind === 'literal' && e.literalType === 'null') return 'is_null'
  if (e.kind === 'identifier' && e.name === 'undefined') return 'is_undefined'
  return null
}

/** Which side of an equality is a `null` / `undefined` literal, and which test it names; null when neither is. */
function nilLiteralSide(operands: readonly [ParsedExpr, ParsedExpr]): { index: 0 | 1; literal: 'is_null' | 'is_undefined' } | null {
  const right = nilLiteralOf(operands[1])
  if (right !== null) return { index: 1, literal: right }
  const left = nilLiteralOf(operands[0])
  return left !== null ? { index: 0, literal: left } : null
}

/**
 * The runtime's nil test over a rendered operand (spec/js-undefined-value.md,
 * "Decisions" (3) and (7)): `bf_is_null` for `x === null`, `bf_is_undefined`
 * for `x === undefined`, `bf_is_nullish` for the loose `x == null`, negated
 * by `not`.
 */
export function goNilTest(helper: NilTestHelper, negated: boolean, operand: string): string {
  const test = `bf_${helper} ${wrapIfMultiToken(operand)}`
  return negated ? `not (${test})` : test
}

/**
 * The prefix call for a binary operator that a runtime helper computes
 * whole: a comparison ({@link goComparisonCall}), or an arithmetic operator
 * the shared lowering routes to a helper (`arithmeticHelper`: `/` is
 * `bf_div` and `%` is `bf_mod`, JS's truncated remainder, #3474). `null`
 * for any other operator. Before #2873 the filter-predicate and condition emitters had no
 * `%` case and spliced a literal ` % `, which `html/template` can't parse;
 * every binary emitter now asks here first.
 */
export function goBinaryHelperCall(
  op: string, l: string, r: string, operands?: readonly [ParsedExpr, ParsedExpr],
): string | null {
  const comparison = goComparisonCall(op, l, r, operands)
  if (comparison !== null) return comparison
  const helper = arithmeticHelper(op)
  return helper ? `bf_${helper} ${l} ${r}` : null
}

// Generic remediation appended to BF101 / BF102 diagnostics whose reason
// doesn't already carry actionable next steps.
export const GO_REMEDIATION_OPTIONS =
  'Options:\n1. Use @client directive for client-side evaluation\n2. Pre-compute the value in Go code'

// Build the `suggestion.message` for an unsupported expression/condition.
// A self-contained reason (it already spells out the fix — e.g. the
// pre-compute / @client hint or the tailored forEach message) is shown
// as-is; a low-level reason gets the generic options appended; with no
// reason at all we fall back to the options alone.
export function buildUnsupportedSuggestion(support: SupportResult): string {
  if (!support.reason) return GO_REMEDIATION_OPTIONS
  if (support.selfContained) return support.reason
  return `${support.reason}\n\n${GO_REMEDIATION_OPTIONS}`
}

/**
 * Translate a JSX param default (e.g. `'default'`, `0`, `false`) into the
 * corresponding Go literal.
 *
 * @returns the Go literal, or `null` when the default is absent or non-trivial
 *   (objects, arrow functions, …) — caller then lets Go's zero value win.
 */
export function goPropDefault(defaultValue: string | undefined): string | null {
  if (!defaultValue) return null
  const trimmed = defaultValue.trim()
  if (trimmed === '') return null
  if (trimmed === 'true' || trimmed === 'false') return trimmed
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    const body = trimmed.slice(1, -1)
    return JSON.stringify(body)
  }
  // Anything richer (objects, arrays, expressions) would mis-execute as Go.
  return null
}

/**
 * The Go test that a prop's field `ref` of type `goType` holds JS
 * `undefined`, where a destructure default applies (spec/js-undefined-value.md
 * decision 6): `bf.IsUndefined` on an `interface{}` field, which holds
 * `bf.Undefined` for an omitted prop and nil for an explicit `null`; a nil
 * test on a slice, map or pointer field, whose nil stands for both.
 */
export function goUndefinedTest(ref: string, goType: string): string {
  return goType === 'interface{}' || goType === 'any' ? `bf.IsUndefined(${ref})` : `${ref} == nil`
}

/**
 * The Go test that `ref` holds JS `null` or `undefined` (`ref == null`):
 * `bf.IsNullish`, which reads `bf.Undefined`, a nil and a typed nil alike.
 */
export function goNullishTest(ref: string): string {
  return `bf.IsNullish(${ref})`
}

/**
 * Wrap an `in.X` reference in a Go expression that substitutes `fallback` when
 * the input is the zero value for its type; the comparison is picked from the
 * fallback literal's shape.
 *
 * Only for a concrete field: an optional scalar prop with a non-zero literal
 * default takes a nillable field instead and a nil check
 * (`appliesDefaultOnNil`, `defaultedBindingGo`). On a concrete field the
 * asymmetry on bool/zero defaults is unavoidable (Go has no
 * unset-vs-explicit-false distinction at the struct-field level):
 *   - `true` default → `(in.X || true)`, which is ALWAYS `true`; a caller
 *     wanting `false` must set it after `NewXxxProps`, not via the input struct.
 *   - `false` / `0` default → matches the Go zero value, so this is a no-op
 *     (returns `ref` unchanged).
 * Non-zero numeric defaults substitute, matching JSX `(initial = 5) => …`.
 */
export function applyGoFallback(ref: string, fallback: string): string {
  if (fallback === 'true' || fallback === 'false') {
    return fallback === 'true' ? `(${ref} || true)` : ref
  }
  // A number spelled from its parsed value (`propLiteralDefaultGo`) is a
  // float constant and may take an exponent (`0.0`, `1e+21`).
  if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/.test(fallback)) {
    if (Number(fallback) === 0) return ref
    return `func() float64 { if ${ref} == 0 { return ${fallback} }; return ${ref} }()`
  }
  // String fallback (quoted).
  return `func() string { if ${ref} == "" { return ${fallback} }; return ${ref} }()`
}

/**
 * Convert a literal attribute's raw value (`LiteralAttr.value`, the text
 * between the quotes) to Go literal syntax. Anything but a bare boolean or
 * number is a string: `JSON.stringify` spells it with the escapes a Go
 * interpreted string literal shares (`\\`, `\"`, `\n`, `\uXXXX`), so a
 * backslash or quote in the value stays the character it is.
 */
export function goLiteral(value: string): string {
  if (value === 'true' || value === 'false') return value
  if (/^-?\d+(\.\d+)?$/.test(value)) return value
  return JSON.stringify(value)
}

/**
 * Whether a member access is a literal-key read (`row[0]`, `obj['a.b']`,
 * `rows[1.1]`): JS ToPropertyKey over the key, which Go reaches through
 * `bf_get` (the primitive plan's `get` helper,
 * spec/js-primitive-semantics.md "ToPropertyKey and index read"), never a
 * field path. A field derived from the key (`.Field0`, `.AB` for `'a.b'`)
 * is no field of a `[]string`, reads nothing for a non-identifier key, and
 * a key such as `'*'` or `1.1` is not even valid template syntax (#3795).
 */
export function isLiteralKeyRead(computed: boolean): boolean {
  return computed
}

/**
 * Whether `node` is read through an index read: the read itself (`rows[k]`,
 * `rows[1]`, `obj['a.b']`) or a member chain off one (`rows[1].meta`). What
 * such a read yields has no Go type the emitter knows: a generated struct
 * for a typed row, a map keyed by the JS names for decoded data. A member
 * read off it (`rows[1].n`) therefore goes through `bf_get`, which reads
 * either, as a member of a map-rooted prop chain does; a field path
 * (`.N`) finds nothing in the map.
 */
export function readsThroughIndex(node: ParsedExpr): boolean {
  if (node.kind === 'index-access') return true
  return node.kind === 'member' && (isLiteralKeyRead(node.computed) || readsThroughIndex(node.object))
}

/**
 * A number literal as a Go template action, spelled from its primitive plan
 * (#3824 step 6): a safe integer is a template literal; any other literal is
 * `bf_number` over its JS spelling (`1e20` overflows the template's integer
 * parse), and `-0` is `bf_neg 0`. A null plan is the plan every target's
 * table gives (`numberLiteralSpelling`).
 */
export function goNumberLiteral(value: number, plan: PrimitivePlan | null): string {
  const spelled = numberLiteralSpelling(value, plan)
  if (spelled.kind === 'native') return spelled.text
  return spelled.kind === 'parse' ? `(bf_number ${JSON.stringify(spelled.text)})` : '(bf_neg 0)'
}
