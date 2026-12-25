/**
 * Intrinsic-element attribute emission (#3425): how one attribute value of an
 * HTML element becomes Go-template markup — the `style={{ … }}` object
 * lowering, the boolean/presence `{{if}}` form, the ternary arms (including
 * the `cond ? v : undefined` omission), the template-literal and
 * registered-call (`bf_attr`) routes, the nil-guarded omission paths
 * (`{{if ne X nil}}name="{{X}}"{{end}}`) and the `{...spread}` lowering.
 *
 * The adapter's `elementAttrEmitter` (the `AttrValueEmitter` the shared
 * `renderElementAttributes` dispatches through) stays the entry point and
 * calls these free functions over an {@link ElementAttrHost}. Its
 * `emitExpression` keeps the reads of the attribute's source text (the
 * fallback parse and the bare `props.x` / `rest.x` checks) and hands the
 * results in as {@link BareAttrRead}, so the emit-parse ratchet keeps
 * counting them where they were.
 */

import {
  attrValueMayBeNullish,
  isBooleanAttr,
  nullableSignalAttrGetter,
  planStyleObject,
  stringifyParsedExpr,
  type ExpressionAttr,
  type IRTemplatePart,
  type JsSourceText,
  type ParsedExpr,
  type SourceLocation,
  type SpreadAttr,
  type TemplateAttr,
} from '@barefootjs/jsx'

import { escapeHtml } from '@barefootjs/shared'
import type { GoEmitContext } from '../emit-context.ts'
import { lowerRegisteredAttrCall } from '../expr/url-builder.ts'
import {
  escapeGoStaticText,
  escapeGoString,
  isGoContextAttrName,
  isGoHandlerAttrName,
  isGoUrlContextAttrName,
  wrapIfMultiToken,
} from '../lib/go-emit.ts'
import { quoteAfter, type JsQuote } from '../lib/handler-attr-text.ts'
import { hasPlainInterpolations } from './plain-interpolation.ts'
import { joinUrlPieces, writeBranch, type UrlPiece, type UrlValueStep } from './url-template.ts'

/**
 * What the attribute emission needs from the adapter beyond the shared
 * {@link GoEmitContext}: the recursive `ParsedExpr` renderer, the loop/scope
 * position of the element being rendered, the text-position number spelling
 * and the root-field reference of a nillable prop. Kept out of
 * `GoEmitContext` because only this module reads them.
 */
export interface ElementAttrHost {
  readonly ctx: GoEmitContext
  /** The attribute name inside a conditional omission branch (`goAttrNameToken`). */
  attrNameToken(name: string): string
  /**
   * The attribute name before a value holding actions, written
   * unconditionally. On a `<script>` whose body prints as one typed action
   * the `type` name is an action too (`printsScriptBodyAsAction`).
   */
  valueAttrNameToken(name: string): string
  /** Render a `ParsedExpr` through the adapter's `ParsedExprEmitter`. */
  renderParsedExpr(expr: ParsedExpr): string
  /** Whether a lowered Go string already carries its own `{{...}}` actions. */
  isTemplateFragment(go: string, kind?: ParsedExpr['kind']): boolean
  /** The JS number spelling of a value printed as text (`bf_text` / `bf_string`). */
  numericTextExpression(goExpr: string, expr: ParsedExpr | undefined): string
  /** The root field of the nillable prop `propName` names, or null. */
  nillablePropFieldRef(propName: string, viaPropsObject: boolean): string | null
  /** Whether a loop row or callback binds `name` at the current position. */
  isBound(name: string): boolean
  /** Whether the element renders inside a `{{range}}`. */
  inLoop(): boolean
  /** Whether `name` is the innermost loop's plain item param (Go's `.`). */
  isCurrentLoopItem(name: string): boolean
  /** The object-rest exclude keys a loop destructure binds `name` to. */
  lookupRestExclude(name: string): { parent: string; excludeKeys: string[] } | undefined
  /** Record a wrapper-row read of `name`; returns `rendered`. */
  noteWrapperRowRead(name: string, rendered: string): string
  /** A source location for a diagnostic. */
  makeLoc(): SourceLocation
}

/**
 * The bare-reference facts the adapter reads off an attribute's source text
 * for the nil-guarded omission paths: the prop a bare `x` / `props.x` names
 * (null unless it is a plain identifier), and whether the value is a bare
 * `rest.key` read of a closed-type `{...rest}` bag.
 */
export interface BareAttrRead {
  readonly nillablePropName: string | null
  readonly viaPropsObject: boolean
  readonly restKeyRead: boolean
}

/**
 * The attribute forms decided before the value is parsed: a `style={{ … }}`
 * object literal, and a boolean / presence-or-undefined attribute. Null when
 * neither applies.
 */
export function emitStyleOrPresenceAttr(host: ElementAttrHost, value: ExpressionAttr, name: string): string | null {
  // `style={{ … }}` object literal → a CSS string with dynamic values
  // interpolated, instead of refusing the bare object with BF101.
  if (name === 'style') {
    const css = tryLowerStyleObject(host, value)
    if (css !== null) return `style="${css}"`
  }
  // A guarded literal prints as written (`ExpressionAttr.literalText`): its
  // ternary decides presence, so it is not a boolean value.
  if ((isBooleanAttr(name) && !value.literalText) || value.presenceOrUndefined) {
    // Every boolean-attribute value routes through `convertConditionToGo`
    // even when it's a plain item-bound expression (`disabled={item.x}`),
    // not a `conditional` IR node — so #2898's `staticLoopItemStack` check
    // there also fixes this path inside an unrolled static loop row (was
    // a pre-existing silent divergence; `static-loop-item-boolean-attr`
    // is its regression fixture).
    const { condition: goCond, preamble } = host.ctx.convertConditionToGo(value.expr, value.parsed)
    // ARIA attributes are string-valued ("true"/"false"), not HTML5 presence
    // booleans — the truthy presence form renders as `aria-x="true"`
    // (`aria-disabled={isDisabled() || undefined}`).
    const body = name.startsWith('aria-') ? `${name}="true"` : host.attrNameToken(name)
    return `${preamble}{{if ${goCond}}}${body}{{end}}`
  }
  return null
}

/** An expression attribute whose value has been parsed (`parsed`). */
export function emitParsedExpressionAttr(
  host: ElementAttrHost,
  value: ExpressionAttr,
  name: string,
  parsed: ParsedExpr,
  bare: BareAttrRead,
): string {
  // #3309 / #3326: a `data-…` name html/template would classify as
  // script / URL / CSS (`data-on…`, `data-src`, `data-style`) is emitted
  // as a `bf_attr_name` action so the value below is escaped as plain text.
  if (parsed.kind === 'conditional') return emitConditionalAttr(host, name, parsed)
  if (parsed.kind === 'template-literal') {
    return `${host.valueAttrNameToken(name)}="${templateLiteralText(host, name, parsed)}"`
  }
  // #2743: a `query` guard-list value (queryHref) emits the WHOLE
  // attribute via `bf_attr` (template.HTMLAttr) so html/template's
  // URL-context inference on the attribute name never percent-encodes
  // the base. See `lowerRegisteredAttrCall`.
  const attrAction = lowerRegisteredAttrCall(host.ctx, name, parsed)
  if (attrAction !== null) return attrAction
  return emitNilGuardedAttr(host, value, name, bare)
}

type TemplateLiteral = Extract<ParsedExpr, { kind: 'template-literal' }>

/** A template literal as attribute text: its literal text with a `{{…}}` action for each expression. */
function templateLiteralText(host: ElementAttrHost, name: string, literal: TemplateLiteral): string {
  if (!isGoUrlContextAttrName(name)) return host.renderParsedExpr(literal)
  // Each expression renders as a one-part literal, which spells it the same.
  return joinUrl(host, name, escapeHtml, literal.parts.map((part): UrlPiece => part.type === 'string'
    ? { kind: 'text', text: part.value }
    : { kind: 'value', go: host.renderParsedExpr({ ...literal, parts: [part] }), steps: valueSteps(part.expr) }))
}

/** A ternary attribute value (`name={c ? a : b}`). */
function emitConditionalAttr(
  host: ElementAttrHost,
  name: string,
  parsed: Extract<ParsedExpr, { kind: 'conditional' }>,
): string {
  // A ternary whose falsy branch is `undefined` / `null` OMITS the
  // attribute entirely (`aria-current={props.isActive ? 'page' :
  // undefined}`) — wrap the whole attribute in the condition instead of
  // rendering `attr=""`.
  const undef = (e: ParsedExpr): boolean =>
    (e.kind === 'identifier' && (e.name === 'undefined' || e.name === 'null')) ||
    (e.kind === 'literal' && (e.value === null || e.value === undefined))
  if (undef(parsed.alternate) && !undef(parsed.consequent)) {
    return emitOmittableTernaryAttr(host, name, parsed)
  }
  // #2743 follow-up (pullfrog review on #2841): a `query` guard-list
  // value (queryHref) reachable through EITHER branch of this ternary
  // still needs the whole-attribute `bf_attr` route — otherwise the
  // pipeline below lands inside the ordinary `name="{{...}}"` wrapper
  // and html/template's URL-context inference still percent-encodes
  // whichever branch wins at render time. See `lowerRegisteredAttrCall`.
  const attrTernary = lowerRegisteredAttrCall(host.ctx, name, parsed)
  if (attrTernary !== null) return attrTernary
  // #2335: the ternary lowers to the pipeline-position `(bf_ternary …)`
  // value (no longer a `{{if}}…{{end}}` fragment), so wrap it in a single
  // `{{…}}` action inside the attribute string — `name="{{bf_ternary …}}"`.
  const ternary = host.renderParsedExpr(parsed)
  const ternaryText = host.numericTextExpression(ternary, parsed)
  // A branch that can be nullish (#3322, `attrValueMayBeNullish`) omits
  // the attribute when the taken branch is nil.
  if (attrValueMayBeNullish(parsed, host.ctx.state.nullishAttrCtx, n => host.isBound(n))) {
    return `{{if ne ${ternary} nil}}${host.attrNameToken(name)}="{{${ternaryText}}}"{{end}}`
  }
  return `${host.valueAttrNameToken(name)}="{{${ternaryText}}}"`
}

/** `name={test ? value : undefined}`: the attribute wrapped in `{{if test}}`. */
function emitOmittableTernaryAttr(
  host: ElementAttrHost,
  name: string,
  parsed: Extract<ParsedExpr, { kind: 'conditional' }>,
): string {
  const test = parsed.test
  // Lower the parsed test. If it renders as a self-contained action
  // block, lower the whole ternary instead, as before. Never re-read
  // the test from `value.expr`: slicing at the first `?` cuts a
  // `?.`, `??` or `'?'` in the test short (#3511).
  const condTree = host.isTemplateFragment(host.renderParsedExpr(test), test.kind) ? parsed : test
  const { condition: goCond, preamble } = host.ctx.convertConditionToGo(
    stringifyParsedExpr(condTree),
    condTree,
  )
  // #2842 / #2743: a `query` guard-list consequent (queryHref) takes
  // the whole-attribute `bf_attr` route INSIDE the `{{if}}`, so
  // html/template's URL-context inference never percent-encodes it —
  // the same route the direct-call and non-undefined-ternary shapes
  // take. The consequent is passed alone (not the ternary): omission
  // needs this `{{if}}` wrapper, which `bf_attr` can't express on its
  // own. Any other consequent (a `helper-call` plugin, an unmatched
  // call, a member/literal) keeps the ordinary `name="{{…}}"` form —
  // `call()` now consults the registry too, so a plugin call renders
  // its `bf_<helper>` pipeline there instead of invalid Go syntax.
  const body = lowerRegisteredAttrCall(host.ctx, name, parsed.consequent)
    ?? `${host.attrNameToken(name)}="${consequentText(host, name, parsed.consequent)}"`
  return `${preamble}{{if ${goCond}}}${body}{{end}}`
}

/** The consequent of an omittable ternary as attribute text. */
function consequentText(host: ElementAttrHost, name: string, consequent: ParsedExpr): string {
  if (consequent.kind === 'template-literal') {
    if (isGoContextAttrName(name) && !hasPlainInterpolations(consequent, plainInterpolationScope(host))) {
      return refuseInterpolation(host, name)
    }
    if (isGoHandlerAttrName(name)) return handlerLiteralText(host, consequent, '').text
    return templateLiteralText(host, name, consequent)
  }
  return valueAction(host, host.renderParsedExpr(consequent), consequent)
}

/**
 * A template literal as handler text that starts inside `quote`: a value in
 * code keeps its Go type (`f(42)`), one in a string is converted as anywhere
 * else (`quoteAfter`).
 */
function handlerLiteralText(host: ElementAttrHost, literal: TemplateLiteral, quote: JsQuote): { text: string; quote: JsQuote } {
  let text = ''
  let current = quote
  for (const part of literal.parts) {
    if (part.type === 'string') {
      text += escapeAttrText(part.value)
      current = quoteAfter(current, part.value)
    } else if (part.expr.kind === 'template-literal') {
      const nested = handlerLiteralText(host, part.expr, current)
      text += nested.text
      current = nested.quote
    } else {
      text += current === '' ? typedAction(host, host.renderParsedExpr(part.expr), part.expr) : host.renderParsedExpr({ ...literal, parts: [part] })
    }
  }
  return { text, quote: current }
}

function plainInterpolationScope(host: ElementAttrHost): Parameters<typeof hasPlainInterpolations>[1] {
  return { constants: host.ctx.state.localConstants, isBound: name => host.isBound(name) }
}

/** An interpolation whose text html/template would have to see (`hasPlainInterpolations`). */
function refuseInterpolation(host: ElementAttrHost, name: string): string {
  host.ctx.state.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `The template literal in '${name}' can't render on the Go template adapter: inside a ternary that omits the attribute, it holds an interpolation the adapter does not know to be one plain value (for example a ternary, a \`Record\` lookup, a string, or a const or call it cannot read as a value). html/template escapes a value in a URL, a style or an event handler by the text before it, and any text such an interpolation holds would be hidden from it.`,
    loc: host.makeLoc(),
    suggestion: {
      message: 'Use /* @client */ to set the attribute on the client, or render a separate element for each case, each with its own template literal as the whole attribute value.',
    },
  })
  return ''
}

/**
 * Any other expression value: the nil-guarded omission paths (a bare
 * nillable prop, a nullable signal read, a `rest.key` read, a value that may
 * be nullish) and the plain `name="{{…}}"` form.
 */
function emitNilGuardedAttr(host: ElementAttrHost, value: ExpressionAttr, name: string, bare: BareAttrRead): string {
  const { ctx } = host
  // Nullish-attribute omission: when the attribute value is a BARE reference
  // to a nillable (`interface{}`) prop field, guard emission on `ne .X nil`
  // so an unset optional prop drops the attribute entirely instead of
  // rendering `attr=""`. Scope is deliberately narrow — bare identifiers only
  // — so member exprs, calls, ternaries, template literals, and
  // concrete-typed props (never nil) still emit `attr=""` / `attr="0"`.
  // A props-object access (`props.id`) arrives normalized to its bare prop
  // name (`id`), so the nillable set — keyed by bare prop name — matches the
  // SolidJS-style props-object pattern too, not just destructured params.
  const field = bare.nillablePropName !== null ? host.nillablePropFieldRef(bare.nillablePropName, bare.viaPropsObject) : null
  if (field !== null) {
    // A boxed number (a JSON-decoded caller value, a literal default) is a
    // `float64`: `bf_text` spells it as JS `String(n)` does (`1500000`, not
    // `fmt`'s `1.5e+06`).
    const goText = host.numericTextExpression(ctx.convertExpressionToGo(value.expr, undefined, value.parsed), value.parsed)
    return `{{if ne ${field} nil}}${host.attrNameToken(name)}="{{${goText}}}"{{end}}`
  }
  // The same omission for a bare read of a nullable signal (`title={s()}`
  // with `s()` undefined, #3304): its `interface{}` field holds `nil`.
  if (nullableSignalAttrGetter(value.parsed, ctx.state.nillableSignalGetters) !== null) {
    const goExpr = ctx.convertExpressionToGo(value.expr, undefined, value.parsed)
    return `{{if ne (${goExpr}) nil}}${host.attrNameToken(name)}="{{${host.numericTextExpression(goExpr, value.parsed)}}}"{{end}}`
  }
  // A closed-type `{...rest}` key (#3057) reads off the rest bag's
  // `map[string]any` field via `bf_get` (see the `restPropsName` member-
  // access route above), never a capitalized Props-struct field, so it
  // can't reuse the `nillablePropNames`/`capitalizeFieldName` route
  // above. `bf_get` returns Go's untyped `nil` for a key the caller
  // omitted, so the same nil-check omission still applies — value and
  // guard share the identical `bf_get` expression.
  if (bare.restKeyRead) {
    const goExpr = ctx.convertExpressionToGo(value.expr, undefined, value.parsed)
    return `{{if ne (${goExpr}) nil}}${host.attrNameToken(name)}="{{${host.numericTextExpression(goExpr, value.parsed)}}}"{{end}}`
  }
  // A value that is `undefined` or `null` at compile time (written so, or a
  // literal const member the literal lacks, #3813) omits the attribute, as
  // Hono does. The generic lowering spells it `""`, which a nil guard keeps.
  if (isNullishConstant(value.parsed)) return ''
  // Lower once; if the result is already a self-contained action block (e.g.
  // an inlined `sortClass(k)` → `{{if …}}…{{end}}`), embed it as-is rather
  // than double-wrapping it in another `{{…}}`.
  const exprOut: { parsed?: ParsedExpr } = {}
  const go = ctx.convertExpressionToGo(value.expr, exprOut, value.parsed)
  if (host.isTemplateFragment(go, exprOut.parsed?.kind)) return `${host.valueAttrNameToken(name)}="${go}"`
  // #3359: an arithmetic result or numeric memo is a boxed `float64`
  // here as in text position, so the attribute string takes the same
  // JS number spelling (`1234567890.5`, not `1.2345678905e+09`).
  const goText = host.numericTextExpression(go, exprOut.parsed ?? value.parsed)
  // A value that reaches `undefined`/`null` through a memo, an optional
  // member read or a ternary branch (#3322, `attrValueMayBeNullish`)
  // omits the attribute on a nil value, as Hono does. `ne x nil` is
  // false only for an untyped nil, so a typed field always renders.
  if (attrValueMayBeNullish(value.parsed, ctx.state.nullishAttrCtx, n => host.isBound(n))) {
    return `{{if ne (${go}) nil}}${host.attrNameToken(name)}="{{${goText}}}"{{end}}`
  }
  return `${host.valueAttrNameToken(name)}="{{${goText}}}"`
}

// Spread attributes (`<div {...attrs()} />`) lower through the
// `bf_spread_attrs` runtime helper. Two paths:
//   - Top-level spread: the bag was plumbed onto the component's Props struct
//     as `.Spread_<slotId>`; emit a reference to it.
//   - Loop-internal spread: the bag lives in the loop iteration variable
//     (Go template's `.` plus property access). Translate the JS expression
//     via `convertExpressionToGo` and emit `{{bf_spread_attrs <e>}}` inline.
// Slot IDs are assigned at IR build time so identity is stable across
// re-emits; a missing one falls back to BF101.
export function emitSpreadAttr(host: ElementAttrHost, value: SpreadAttr): string {
  if (!value.slotId) {
    host.ctx.state.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `JSX spread '{...${value.expr}}' on an intrinsic element has no Go template lowering (missing slot id)`,
      loc: host.makeLoc(),
      suggestion: {
        message: 'This usually means a closed-type rest-prop spread was unexpectedly routed through the bag path — file a bug with the source.',
      },
    })
    return ''
  }
  if (host.inLoop()) {
    // Inside `{{range $_, $t := .Tasks}}`, the iteration value surfaces as Go
    // template's `.` (current context). A bare reference to the loop param
    // therefore translates to `.`, not `.T` (the generic identifier path).
    // Property access through the loop param (`t.attrs`) is already handled
    // by the member-expression path that returns `.Attrs`.
    //
    // A per-item spread whose operand is a plain object/array field read
    // (not a destructure-rest binding) is otherwise gated on whether the
    // enclosing signal's literal initial value bakes at all — see
    // `parsed-literal-to-go.ts`'s nested object/array property support
    // (#2087), which lifted the flat-object-only restriction for the
    // destructure-residual fixtures below.
    const trimmed = value.expr.trim()
    if (host.isCurrentLoopItem(trimmed)) {
      // The row's keys are Go-cased by the field-access contract: the
      // same lowering that makes `attrs.id` emit `{{.ID}}`
      // (`goFieldNameForKey` → `capitalizeFieldName`) requires the
      // seeded row map/struct to be keyed `ID`/`Title`/`DataKind`.
      // `bf_js_keys` (bf.go) undoes just that capitalization — struct
      // via json tag, map via the `capitalizeFieldName` inverse —
      // before `toAttrName`'s UNCHANGED camelCase→kebab conversion
      // sees the real JS names (#2490).
      return `{{bf_spread_attrs (bf_js_keys .)}}`
    }
    // Destructure object-rest spread onto an element (`{...rest}`, #2087
    // Phase B): `rest` alone would spread the WHOLE item (every field,
    // including the ones the pattern already destructured out as `id` /
    // `title`) — route through `bf_omit` instead so the residual excludes
    // exactly those sibling keys. Only a spread whose expr is the BARE
    // rest name matches (`isLowerableLoopDestructure`'s admitted shape);
    // anything else (`{...fn(rest)}`) already refused at the IR gate.
    // `Omit` already recovers original names via json tag (struct) /
    // passthrough (map), so this arm does NOT need `bf_js_keys`.
    const restInfo = host.lookupRestExclude(trimmed)
    if (restInfo) {
      const excludeArgs = restInfo.excludeKeys.map(k => JSON.stringify(k)).join(' ')
      const parent = host.noteWrapperRowRead(trimmed, restInfo.parent)
      const omitArgs = excludeArgs ? `${parent} ${excludeArgs}` : parent
      return `{{bf_spread_attrs (bf_omit ${omitArgs})}}`
    }
    // A field/member read off the loop row (`{...g.extra}`) — same
    // Go-casing exposure as the bare-item case above, PLUS an
    // ambiguity the compiler can't resolve at compile time: a
    // `Record<string, string>` field's runtime map could have been
    // seeded with JS-native data keys (`data-kind`) OR Go-cased
    // field-name keys, and nothing in the TYPE says which. `bf_js_keys`
    // is a no-op on an already-lowercase-first-rune key (lowercasing
    // `data-kind`'s first rune changes nothing) and corrective on a
    // Go-cased one, so wrapping here is safe for both conventions
    // rather than betting on one (#2490).
    const goExpr = host.ctx.convertExpressionToGo(value.expr)
    // `convertExpressionToGo` already pushes BF101 for unsupported
    // expressions and returns `""`; pass through so the template still
    // compiles.
    // `goExpr` is not necessarily a single token — a member spread can
    // lower to a pipeline (`bf_get . $.K`), which the template parser
    // would otherwise read as extra ARGUMENTS to `bf_js_keys`.
    return `{{bf_spread_attrs (bf_js_keys ${wrapIfMultiToken(goExpr)})}}`
  }
  return `{{bf_spread_attrs .${value.slotId}}}`
}

/**
 * A literal attribute value (`title="…"`). A brace in it that would open a Go
 * action prints through `{{"{"}}` (#3767), but html/template escapes that
 * action by the attribute's context, unlike literal text: `{` comes out as
 * `%7b` in a URL attribute (`href`, `src`), as a JS string in a handler and
 * as `\7b ` in `style`. Such a value is emitted whole as one `bf_attr`
 * action instead, which html/template does not classify and which only
 * HTML-escapes it, as Hono does. The value is a compile-time constant, so no
 * contextual sanitizing is skipped for data. Any other value is template text
 * after `nameToken`, the name as written (`valueAttrNameToken`).
 */
export function emitLiteralAttr(name: string, value: string, nameToken = name): string {
  const html = escapeHtml(value)
  const text = escapeGoStaticText(html)
  return text === html ? `${nameToken}="${html}"` : `{{bf_attr ${JSON.stringify(name)} "${escapeGoString(value)}"}}`
}

/**
 * The attributes Hono's JSX runtime writes with an empty value for `true`
 * (`booleanAttributes`, `hono/jsx/base.js`). Any other name prints the value.
 */
const EMPTY_VALUED_ATTRS: ReadonlySet<string> = new Set([
  'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default', 'defer', 'disabled',
  'download', 'formnovalidate', 'hidden', 'inert', 'ismap', 'itemscope', 'loop', 'multiple', 'muted', 'nomodule',
  'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'selected', 'shadowrootclonable',
  'shadowrootdelegatesfocus', 'shadowrootserializable',
])

/** An attribute written without a value (`<input disabled>`, `<script type>`), which JSX reads as `true`. */
export function emitBareAttr(name: string): string {
  return EMPTY_VALUED_ATTRS.has(name) ? name : `${name}="true"`
}

/** A template-literal attribute value (`class={`a ${b}`}`). */
export function emitTemplateAttr(host: ElementAttrHost, value: TemplateAttr, name: string): string {
  return `${host.valueAttrNameToken(name)}="${renderTemplateLiteralParts(host, value.parts, name)}"`
}

/**
 * Lower a `style={{ … }}` object-literal value to a CSS string with dynamic
 * values interpolated as Go template actions, e.g.
 * `{ backgroundColor: color, padding: '8px' }` →
 * `background-color:{{.Color}};padding:8px`. Returns null when the object
 * shape is unsupported or any value expression can't be lowered (the caller
 * then falls through to the generic BF101 path).
 */
function tryLowerStyleObject(host: ElementAttrHost, value: ExpressionAttr): string | null {
  const entries = planStyleObject(value)
  if (!entries) return null
  // Routed through the single `bf_style_object` runtime call (#2261)
  // rather than per-pair `key:value` template interpolation — a dynamic
  // value that fails the ported `hasUnsafeStyleValue` CSS-injection scan
  // must DROP its entire pair to match Hono's oracle behavior, which
  // isn't expressible as a per-pair inline substitution (a dropped
  // MIDDLE pair would otherwise leave a dangling `key:` / stray `;;` in
  // a `.map().join(';')` splice). `String()` (already returns "" for
  // nil) also has an established zero-value contract for numbers/bools,
  // avoiding html/template's own contextual CSS auto-escaper (whose
  // `ZgotmplZ` sentinel — the pre-#2261 divergence — is bypassed by the
  // call returning a trusted `template.CSS`, not a plain `string`).
  const args = entries.flatMap(e => [
    JSON.stringify(e.cssKey),
    e.kind === 'literal' ? JSON.stringify(e.value) : wrapIfMultiToken(host.ctx.convertExpressionToGo(e.expr, undefined, e.parsed)),
  ])
  return `{{bf_style_object ${args.join(' ')}}}`
}

/**
 * An expression part of a template literal. In the code of an event handler
 * (`quote` is '') the value keeps its Go type: html/template writes it as a
 * JavaScript literal of that type there, so a number spelled as text would
 * become a string (`f("42")`), and it spells the number itself.
 */
function renderTemplateExpression(host: ElementAttrHost, expr: JsSourceText, parsed: ParsedExpr, quote: JsQuote | null): string {
  const print = quote === '' ? typedAction : valueAction
  if (parsed.kind === 'template-literal') {
    return parsed.parts
      .map(part => (part.type === 'string' ? escapeAttrText(part.value) : print(host, host.renderParsedExpr(part.expr), part.expr)))
      .join('')
  }
  return print(host, host.ctx.convertExpressionToGo(expr, undefined, parsed), parsed)
}

/** A lowered value as an output action, with the Go type it has. */
function typedAction(host: ElementAttrHost, go: string, parsed: ParsedExpr): string {
  return host.isTemplateFragment(go, parsed.kind) ? go : `{{${go}}}`
}

/** A lowered value as an output action that spells a number as JS does (`1234567890`, not `1.23456789e+09`). */
function valueAction(host: ElementAttrHost, go: string, parsed: ParsedExpr): string {
  return host.isTemplateFragment(go, parsed.kind) ? go : `{{${host.numericTextExpression(go, parsed)}}}`
}

/**
 * HTML-attribute-safe escaping for double-quoted attribute values. `&`/`"`/`<`
 * are non-negotiable — without them the surrounding `class="..."` quoting
 * breaks (e.g. UnoCSS's `[class*="size-"]`). `>`/`'` are belt-and-suspenders:
 * HTML5 permits both inside double-quoted attrs, but Go's `html/template`
 * lexer is contextual, so escape them too.
 */
function escapeAttrHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeAttrText(s: string): string {
  return escapeGoStaticText(escapeAttrHtml(s))
}

function renderTemplateLiteralParts(host: ElementAttrHost, parts: IRTemplatePart[], name: string): string {
  // Where a handler's literal text has got to; null in any other attribute.
  let quote: JsQuote | null = isGoHandlerAttrName(name) ? '' : null
  const pieces = parts.map(part => {
    const piece = templatePiece(host, part, quote)
    if (quote !== null) quote = quoteAfterPiece(quote, piece)
    return piece
  })
  if (isGoUrlContextAttrName(name)) return joinUrl(host, name, escapeAttrHtml, pieces)
  return pieces.map(piece => {
    if (piece.kind === 'text') return escapeAttrText(piece.text)
    return piece.kind === 'value' ? piece.go : writeBranch(piece, escapeAttrText)
  }).join('')
}

/** `quoteAfter` over one part; code when the arms of a branch do not agree. */
function quoteAfterPiece(quote: JsQuote, piece: UrlPiece): JsQuote {
  if (piece.kind === 'text') return quoteAfter(quote, piece.text)
  if (piece.kind === 'value') return piece.steps.reduce((q: JsQuote, step) => (step === 'value' ? q : quoteAfter(q, step.text)), quote)
  const ends = new Set([...piece.arms.map(arm => arm.text), piece.otherwise ?? ''].map(text => quoteAfter(quote, text)))
  return ends.size === 1 ? [...ends][0] : ''
}

/** `joinUrlPieces`, refusing a URL it cannot write in a bounded size. */
function joinUrl(host: ElementAttrHost, name: string, escape: (text: string) => string, pieces: readonly UrlPiece[]): string {
  const text = joinUrlPieces({ name, escape }, pieces)
  if (text !== null) return text
  host.ctx.state.errors.push({
    code: 'BF101',
    severity: 'error',
    message: `The template literal in '${name}' has too many conditional parts for the Go template adapter: html/template has to know which part of the URL each value stands in, which takes a copy of the rest of the attribute for every combination.`,
    loc: host.makeLoc(),
    suggestion: {
      message: 'Build the URL in fewer conditional parts, or pass it as one value. Use /* @client */ to set the attribute on the client.',
    },
  })
  return ''
}

/** One template part with its expressions rendered. Literal text stays as written, for the caller to escape. */
function templatePiece(host: ElementAttrHost, part: IRTemplatePart, quote: JsQuote | null): UrlPiece {
  switch (part.type) {
    case 'string':
      return { kind: 'text', text: part.value }
    case 'expression':
      return { kind: 'value', go: renderTemplateExpression(host, part.expr, part.parsed, quote), steps: valueSteps(part.parsed) }
    case 'ternary': {
      const { condition: when, preamble } = host.ctx.convertConditionToGo(part.condition, part.parsedCondition)
      return { kind: 'branch', preamble, arms: [{ when, text: part.whenTrue }], otherwise: part.whenFalse }
    }
    case 'lookup': {
      // `${MAP[KEY]}` against a Record<T, string> literal — emit a chained
      // `{{if eq .Key "<case>"}}<value>{{else if ...}}{{end}}` so the right
      // case lights up at SSR time. Empty when no case matches; consumers
      // shouldn't rely on a default fallback here (the JSX-side
      // `variant = 'default'` default already shows up via the per-prop
      // fallback in `NewXxxProps`).
      const rawKeyExpr = host.ctx.convertExpressionToGo(part.key)
      // A compound key (`props.placement ?? 'top'` → `or .Placement "top"`)
      // must be parenthesized inside `eq` — unwrapped, Go's template parser
      // reads `eq or .Placement "top" "left"` as four arguments with a zero-arg
      // `or`.
      const keyExpr = /\s/.test(rawKeyExpr) ? `(${rawKeyExpr})` : rawKeyExpr
      // The case value is a static Record<T,string> literal emitted straight
      // into attribute-value text, so the caller HTML-escapes it like `string`
      // parts. Otherwise UnoCSS tokens like `has-[>svg]:px-2.5` would leak a
      // raw `>`.
      const arms = Object.entries(part.cases).map(([k, text]) => ({ when: `eq ${keyExpr} ${JSON.stringify(k)}`, text }))
      return arms.length === 0 ? { kind: 'text', text: '' } : { kind: 'branch', preamble: '', arms, otherwise: null }
    }
  }
}

/** What an expression part shows html/template: a nested template literal prints its literal text as text, anything else is one value. */
function valueSteps(expr: ParsedExpr): UrlValueStep[] {
  if (expr.kind !== 'template-literal') return ['value']
  return expr.parts.flatMap(part => (part.type === 'string' ? [{ text: part.value }] : valueSteps(part.expr)))
}

/** `undefined` or `null`, written as such. */
function isNullishConstant(e: ParsedExpr | undefined): boolean {
  return (e?.kind === 'identifier' && e.name === 'undefined') || (e?.kind === 'literal' && e.literalType === 'null')
}
