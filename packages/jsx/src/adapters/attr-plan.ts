/**
 * How a DSL adapter emits an intrinsic element's attribute (#3478), as data.
 *
 * Every DSL adapter's `elementAttrEmitter` makes the same decisions for an
 * `{expr}` attribute value and a `{...spread}`; only the spelling differs.
 * {@link planAttrExpression} and {@link planSpreadAttr} make them once. The
 * adapter keeps what is its own: the style-object lowering and the refusal
 * gate before the plan, and, per plan kind, the escape call (`bf.string`,
 * `bf.h`, `e(...)`), the nil and truthy tests, the temporary binding and the
 * hash literal.
 */

import { exprToString, parseExpression, type ParsedExpr } from '../expression-parser.ts'
import { attrValueMayBeNullish, nullableSignalAttrGetter, type NullishAttrContext } from '../nullable-signal-attr.ts'
import type { ConstantInfo, ExpressionAttr, SpreadAttr } from '../types.ts'
import { isBooleanAttr } from '../html-constants.ts'

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/**
 * The emission of an `{expr}` attribute value.
 *
 * - `omit-nullable`: a bare read of an optional, no-default prop or of a
 *   nullable signal (#2248, #3304). The attribute is guarded by a nil test
 *   on the value itself, as Hono drops an `undefined` attribute.
 *   `restKey` marks a closed-type rest-expanded key (`rest.tag`, #3057).
 * - `boolean-attr`: an HTML boolean attribute (`disabled`), present when
 *   the value is truthy.
 * - `presence`: `attr={expr || undefined}` (#1897). The value is bound to a
 *   temporary once and rendered when truthy.
 * - `undefined-alternate`: `attr={cond ? value : undefined}` (or `: null`).
 *   The attribute is rendered when `cond` holds.
 * - `omit-nil`: a value that may reach `null` / `undefined` through a memo,
 *   an optional member read or a ternary branch (#3322). The value is bound
 *   to a temporary once and rendered when not nil.
 * - `plain`: always rendered.
 *
 * `boolStr`: the value is boolean-shaped and goes through `bool_str`, so the
 * bytes match JS `String(boolean)`.
 */
export type AttrExpressionPlan =
  | { kind: 'omit-nullable'; boolStr: boolean; restKey: boolean }
  | { kind: 'boolean-attr' }
  | { kind: 'presence'; boolStr: boolean }
  | { kind: 'undefined-alternate'; ternary: UndefinedAlternateTernary }
  | { kind: 'omit-nil'; boolStr: boolean }
  | { kind: 'plain'; boolStr: boolean }

export interface AttrPlanContext {
  /** The SolidJS-style props identifier (`function C(props: P)`), if any. */
  propsObjectName: string | null
  /** The destructured `...rest` binding (`function C({ ...rest })`), if any. */
  restPropsName: string | null
  /** Optional, no-default props, by bare name (`collectNullableOptionalProps`). */
  nullableOptionalProps: ReadonlySet<string>
  /** Signal getters whose SSR value may be `undefined` (`collectNullableSignalGetters`). */
  nullableSignalGetters: ReadonlySet<string>
  nullishAttrCtx: NullishAttrContext
  /** A loop binding at the attribute site shadows `name`. */
  isLoopBound(name: string): boolean
  /** The adapter routes this value through `bool_str`. */
  boolStr(expr: string, name: string): boolean
}

/** Plan an `{expr}` attribute value. */
export function planAttrExpression(value: ExpressionAttr, name: string, ctx: AttrPlanContext): AttrExpressionPlan {
  // A guarded literal (`ExpressionAttr.literalText`) prints as written: the
  // ternary decides presence, the text is not a boolean value.
  if (value.literalText) {
    const ternary = undefinedAlternateOfValue(value)
    if (ternary) return { kind: 'undefined-alternate', ternary }
  }
  const booleanAttr = isBooleanAttr(name)
  if (!booleanAttr && !value.presenceOrUndefined) {
    const nullable = nullableBareRead(value, ctx)
    if (nullable !== null) return { kind: 'omit-nullable', boolStr: ctx.boolStr(value.expr, name), restKey: nullable.restKey }
  }
  if (booleanAttr) return { kind: 'boolean-attr' }
  if (value.presenceOrUndefined) return { kind: 'presence', boolStr: ctx.boolStr(value.expr, name) }
  const ternary = guardedTernary(value, ctx)
  if (ternary) return { kind: 'undefined-alternate', ternary }
  const boolStr = ctx.boolStr(value.expr, name)
  if (attrValueMayBeNullish(value.parsed, ctx.nullishAttrCtx, (n) => ctx.isLoopBound(n))) return { kind: 'omit-nil', boolStr }
  return { kind: 'plain', boolStr }
}

/**
 * Whether the value is a bare read of a nullable optional prop (`id`,
 * `props.id`, `rest.id`) or of a nullable signal (`title()`) that no loop
 * binding shadows (#2488). `restKey`: the read names a rest-expanded key.
 */
function nullableBareRead(value: ExpressionAttr, ctx: AttrPlanContext): { restKey: boolean } | null {
  const bare = value.expr.trim()
  const restKey = ctx.restPropsName !== null && bare.startsWith(`${ctx.restPropsName}.`)
  let normalized = bare
  if (ctx.propsObjectName && bare.startsWith(`${ctx.propsObjectName}.`)) {
    // A binding of the props object's name shadows it (#3693): the read is
    // that binding's member, no component prop.
    if (ctx.isLoopBound(ctx.propsObjectName)) return null
    normalized = bare.slice(ctx.propsObjectName.length + 1)
  } else if (restKey) normalized = bare.slice(ctx.restPropsName!.length + 1)
  const prop = IDENTIFIER.test(normalized) && ctx.nullableOptionalProps.has(normalized) && !ctx.isLoopBound(normalized)
  const signal = nullableSignalAttrGetter(value.parsed, ctx.nullableSignalGetters)
  if (prop || (signal !== null && !ctx.isLoopBound(signal))) return { restKey }
  return null
}

/**
 * `cond ? value : undefined` (or `: null`), whose falsy branch drops the
 * attribute.
 *
 * Lower `testParsed` and `consequentParsed` directly to reuse the parsed
 * subtrees. Callers that need text use `condition` and `consequent`, printed
 * from those subtrees so a colon inside a string stays part of its branch.
 */
export interface UndefinedAlternateTernary {
  condition: string
  consequent: string
  testParsed: ParsedExpr
  consequentParsed: ParsedExpr
}

/** Parse `cond ? value : undefined` (or `: null`), or `null` for any other shape. */
export function parseUndefinedAlternateTernary(expr: string): UndefinedAlternateTernary | null {
  const parsed = parseExpression(expr.trim())
  return parsed ? undefinedAlternateOf(parsed) : null
}

/** The `cond ? value : undefined` shape of an already-parsed expression, or `null`. */
export function undefinedAlternateOf(parsed: ParsedExpr): UndefinedAlternateTernary | null {
  if (parsed.kind !== 'conditional') return null
  const alt = parsed.alternate
  const isUndef =
    (alt.kind === 'identifier' && (alt.name === 'undefined' || alt.name === 'null')) ||
    (alt.kind === 'literal' && (alt.value === null || alt.value === undefined))
  if (!isUndef) return null
  return {
    condition: exprToString(parsed.test),
    consequent: exprToString(parsed.consequent),
    testParsed: parsed.test,
    consequentParsed: parsed.consequent,
  }
}

/**
 * {@link undefinedAlternateOf} on the tree the value carries, so emission does
 * not parse `value.expr` again; a value without a tree is parsed from its text.
 */
function undefinedAlternateOfValue(value: ExpressionAttr): UndefinedAlternateTernary | null {
  return value.parsed ? undefinedAlternateOf(value.parsed) : parseUndefinedAlternateTernary(value.expr)
}

/** {@link undefinedAlternateOfValue}, its condition widened by {@link omittingTernary}. */
function guardedTernary(value: ExpressionAttr, ctx: AttrPlanContext): UndefinedAlternateTernary | null {
  const ternary = undefinedAlternateOfValue(value)
  if (!ternary) return null
  const omitting = omittingTernary(
    { kind: 'conditional', test: ternary.testParsed, consequent: ternary.consequentParsed, alternate: UNDEFINED },
    (value) => attrValueMayBeNullish(value, ctx.nullishAttrCtx, (n) => ctx.isLoopBound(n)),
  )
  return omitting ? undefinedAlternateOf(omitting) : ternary
}

type ConditionalExpr = Extract<ParsedExpr, { kind: 'conditional' }>

const UNDEFINED: ParsedExpr = { kind: 'identifier', name: 'undefined' }

/**
 * A ternary that omits the attribute, rewritten as `test ? value : undefined`
 * whose `test` holds exactly when the attribute is present: an omitting
 * ternary in the taken arm is folded into it (`a ? (b ? v : undefined) :
 * undefined` tests `a && b`), and a value that can still be nullish adds
 * `value != null`. A template engine reads the value as text, where nullish
 * is already `""`, so presence has to be decided by the condition.
 *
 * `null` when neither arm is written `undefined` / `null`, or no value is
 * left once the nullish arms are removed.
 */
function omittingTernary(
  parsed: ConditionalExpr,
  mayBeNullish: (value: ParsedExpr) => boolean,
): ConditionalExpr | null {
  let split = splitOmittingArm(parsed)
  if (!split) return null
  let { test, value } = split
  while (value.kind === 'conditional' && (split = splitOmittingArm(value))) {
    test = { kind: 'logical', op: '&&', left: test, right: split.test }
    value = split.value
  }
  if (isNullishConstant(value)) return null
  if (mayBeNullish(value)) {
    const present: ParsedExpr = {
      kind: 'binary',
      op: '!=',
      left: value,
      right: { kind: 'literal', value: null, literalType: 'null' },
    }
    test = { kind: 'logical', op: '&&', left: test, right: present }
  }
  return { kind: 'conditional', test, consequent: value, alternate: UNDEFINED }
}

/** The condition under which a ternary with a nullish arm takes its other arm, and that arm. */
function splitOmittingArm(parsed: ConditionalExpr): { test: ParsedExpr; value: ParsedExpr } | null {
  if (isNullishConstant(parsed.alternate)) return { test: parsed.test, value: parsed.consequent }
  if (isNullishConstant(parsed.consequent)) {
    return { test: { kind: 'unary', op: '!', argument: parsed.test }, value: parsed.alternate }
  }
  return null
}

/** `undefined` or `null`, written as such. */
function isNullishConstant(expr: ParsedExpr): boolean {
  return (expr.kind === 'identifier' && (expr.name === 'undefined' || expr.name === 'null')) || (expr.kind === 'literal' && expr.value === null)
}

/**
 * The emission of a `{...spread}` attribute.
 *
 * - `props-object`: `{...props}`, the component's own props object, which no
 *   template scope holds as one value. The adapter enumerates `params` into
 *   a hash literal.
 * - `value`: any other spread. The adapter tries its conditional-spread
 *   lowering (`{...(cond ? {…} : {})}`) on each of `candidates` in order:
 *   the spread's own tree, then the initializer of the function-scope
 *   `const` it names (`const sizeAttrs = size ? {…} : {}`), unless a loop
 *   binding shadows that name (#2489). If none lowers, it spreads the
 *   expression itself.
 */
export type SpreadAttrPlan =
  | { kind: 'props-object'; params: string[] }
  | { kind: 'value'; candidates: Array<ParsedExpr | undefined> }

export interface SpreadPlanContext {
  propsObjectName: string | null
  propsParams: ReadonlyArray<{ name: string }>
  localConstants: readonly ConstantInfo[]
  /** A binding at the spread site shadows `name`. */
  isBound(name: string): boolean
}

/**
 * Whether `value` spreads the component's own props object whole. The one
 * answer every adapter uses: the spread names `propsObjectName` and Phase 1
 * did not find a binding of that name in scope at the spread
 * (`SpreadAttr.shadowsPropsObject`, #3727), so `rows.map((props) => <li
 * {...props} />)` spreads the row.
 */
export function spreadsPropsObject(value: SpreadAttr, propsObjectName: string | null): boolean {
  return propsObjectName !== null && value.expr.trim() === propsObjectName && value.shadowsPropsObject !== true
}

/** Plan a `{...spread}` attribute. */
export function planSpreadAttr(value: SpreadAttr, ctx: SpreadPlanContext): SpreadAttrPlan {
  const trimmed = value.expr.trim()
  if (spreadsPropsObject(value, ctx.propsObjectName)) {
    return { kind: 'props-object', params: ctx.propsParams.map((p) => p.name) }
  }
  const candidates: Array<ParsedExpr | undefined> = [value.parsed]
  const init = localConstInitializer(trimmed, ctx)
  if (init !== null) candidates.push(parseExpression(init))
  return { kind: 'value', candidates }
}

/** The initializer text of the function-scope `const` a bare spread names, unless it is itself a bare name. */
function localConstInitializer(name: string, ctx: SpreadPlanContext): string | null {
  if (!IDENTIFIER.test(name) || ctx.isBound(name)) return null
  const init = ctx.localConstants.find((c) => c.name === name && !c.isModule)?.value?.trim()
  return init !== undefined && !IDENTIFIER.test(init) ? init : null
}
