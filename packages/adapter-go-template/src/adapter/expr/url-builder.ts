/**
 * Go lowering of helper calls to template expressions. Renders backend-neutral
 * `LoweringNode`s produced by registered lowering plugins (#2057) — one uniform
 * path for both userland plugins and built-ins like `queryHref` (a default plugin
 * that lowers to `bf_query`, #2042). Every node funnels through
 * `renderLoweringNode`, which maps a logical helper id to its Go helper; the
 * adapter carries no per-API recognition branch of its own.
 */

import {
  needsToString,
  planToString,
  rewriteNilReadings,
  type LoweringNode,
  type ParsedExpr,
  type TemplatePart,
  parseExpression,
  planTest,
  stringifyParsedExpr,
  isValidHelperId,
} from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { escapeGoString, GO_NATIVE_SAFE, isGoBoolShaped, lowerJsTruthyTest, wrapIfMultiToken } from '../lib/go-emit.ts'

/**
 * Logical helper id → Go template helper name. `bf_<helper>` is a formula,
 * not a lookup table (#2069) — the built-in `query` helper (`bf_query`)
 * already follows the exact same convention every userland-registered
 * `helper-call` id gets for free. `isValidHelperId` guards against a
 * malformed id (e.g. containing a space or backtick) producing invalid Go
 * template source; a plugin author's helper id is otherwise untrusted
 * input reaching generated code.
 */
function goHelperName(helper: string): string | null {
  return isValidHelperId(helper) ? `bf_${helper}` : null
}

/**
 * Lower an expression to a Go *bool* for `bf_query`'s `include` argument. A
 * comparison / negation / bool-literal already yields a bool
 * (`convertConditionToGo`); anything else is JS string-truthiness, lowered to
 * `ne <value> ""`. The arg must be a real bool — `bf_query` type-asserts it, so
 * Go-template truthiness (`{{if x}}`) is not enough.
 *
 * The `ne <value> ""` path models *string* truthiness, which is the query
 * domain: `queryHref` values are strings (`QueryParamValue`). A guard on a
 * non-string value is outside the supported surface; the type-assert on
 * `bf_query`'s include arg surfaces it as a build error rather than silently
 * mis-including. (#2041 review.)
 */
function lowerUrlGuard(ctx: GoEmitContext, g: ParsedExpr): string {
  // Comparisons, `!x`, and bool literals lower to a Go bool via the condition
  // lowering. `&&` / `||` do NOT qualify: Go's `and`/`or` return one of their
  // operands (a string for a truthiness guard like `tag && other`), not a
  // bool — so they take the truthiness-wrap path below, yielding
  // `ne (and …) ""`, an actual bool.
  if (isGoBoolShaped(g)) {
    return ctx.convertConditionToGo(stringifyParsedExpr(g), g).condition
  }
  const valueGo = lowerValueOperand(ctx, g)
  return `ne ${valueGo} ""`
}

/**
 * Lower a `conditional` (ternary) ParsedExpr to the pipeline-position
 * `(bf_ternary <test> <consequent> <alternate>)` form (#2335). Go
 * `text/template` is the only backend without an expression-level
 * conditional, so a ternary sitting in VALUE position — a helper-call arg, a
 * template-literal interpolation, an attribute value, or a boolean
 * sub-condition — cannot be an `{{if}}…{{end}}` action fragment (a parse error
 * inside a pipeline, and a silent branch-discard in condition position). This
 * is the single lowering every such position shares; each caller passes the
 * ternary's three child nodes directly (the ParsedExpr emitter hands them over
 * unwrapped).
 *
 *   - branches are quoted VALUES, recursing so a right-folded chain
 *     (`a ? x : b ? y : z`) nests as `(bf_ternary … (bf_ternary …))`.
 *   - the test is coerced to a real Go `bool` (see `lowerTernaryTest`).
 *   - `rendered` replaces a branch's lowering with a Go form the caller
 *     already rendered (`lowerAbsentAsNil`, #3824 step 7).
 *
 * NOT for the text-position `IRConditional` (`renderConditional`), whose
 * branches are arbitrary markup, not values.
 */
export function lowerTernary(
  ctx: GoEmitContext,
  test: ParsedExpr,
  consequent: ParsedExpr,
  alternate: ParsedExpr,
  rendered: { readonly consequent?: string; readonly alternate?: string } = {},
): string {
  const t = lowerTernaryTest(ctx, test)
  const c = rendered.consequent === undefined ? lowerTernaryBranch(ctx, consequent) : wrapIfMultiToken(rendered.consequent)
  const a = rendered.alternate === undefined ? lowerTernaryBranch(ctx, alternate) : wrapIfMultiToken(rendered.alternate)
  return `(bf_ternary ${t} ${c} ${a})`
}

/**
 * A ternary branch. An `undefined` branch is the runtime's `bf.Undefined`,
 * not the `""` a bare `undefined` operand lowers to: the guard an
 * optional-chained call `x?.m()` lowers to (#3435) is
 * `x == null ? undefined : x.m()`, and `undefined` is what a `??` fallback,
 * an enclosing `?.` guard or an `=== undefined` test must see.
 * html/template prints it as empty text.
 */
function lowerTernaryBranch(ctx: GoEmitContext, branch: ParsedExpr): string {
  if (branch.kind === 'identifier' && branch.name === 'undefined') return '(bf_undefined)'
  return lowerValueOperand(ctx, branch)
}

/**
 * Lower a template literal to ONE Go pipeline VALUE (#2863): a left fold of
 * `bf_concat_str` over the parts — static text as an escaped Go string
 * literal, each interpolation as its own value operand. The TEXT-position
 * form (`GoTemplateAdapter.templateLiteral()`: literal text interleaved with
 * `{{…}}` actions) is only legal where the result is spliced directly into
 * markup; inside another action's argument list (a `bf_ternary` branch, a
 * helper-call arg, a `bf_query` guard value, …) Go rejects nested `{{`/`}}`
 * delimiters ("unexpected \"{\" in operand"). This is the Go twin of the
 * concatenation every other DSL adapter already emits for the same nested
 * shape (e.g. Jinja/Twig `bf.string(a) ~ '–' ~ bf.string(b)`) — Go was the
 * lone outlier because `text/template` has no expression-level string
 * concatenation operator of its own, only this runtime helper (already used
 * by `binary()`'s string-typed `+`, #2168).
 *
 * A single-part literal (`` `${x}` `` alone) reduces to that one value with
 * no `bf_concat_str` wrapper — mirrors the sibling single-part unwrap at the
 * child-prop call site. An all-static literal (already reduced to a plain
 * `literal` ParsedExpr by the parser in practice, but handled here too)
 * folds to one escaped string.
 */
export function lowerTemplateLiteralValue(ctx: GoEmitContext, parts: readonly TemplatePart[]): string {
  // Each part is read by its nil reading and printed as JS ToString does
  // (`bf_to_string`) unless its plan proves it a string (#3824 step 4).
  const typing = ctx.operandTyping()
  const literal = rewriteNilReadings({ kind: 'template-literal', parts: [...parts] }, typing)
  const terms: string[] = []
  for (const part of literal.kind === 'template-literal' ? literal.parts : parts) {
    if (part.type === 'string') {
      if (part.value !== '') terms.push(`"${escapeGoString(part.value)}"`)
    } else {
      const value = lowerValueOperand(ctx, part.expr)
      terms.push(needsToString(planToString(part.expr, typing, GO_NATIVE_SAFE)) ? `(bf_to_string ${value})` : value)
    }
  }
  if (terms.length === 0) return '""'
  return terms.slice(1).reduce((acc, t) => `(bf_concat_str ${acc} ${t})`, terms[0])
}

/**
 * {@link GoEmitContext.convertExpressionToGo} for a source expression that
 * sits in Go pipeline ARGUMENT position (a style value, a comment key, a
 * `Record` lookup key). A template literal folds to one value here; every
 * other expression lowers as `convertExpressionToGo` spells it, unwrapped.
 * The kind is read off the lowered tree, so a const that inlines to a
 * template literal folds too.
 */
export function lowerExpressionOperand(ctx: GoEmitContext, expr: string, preParsed?: ParsedExpr): string {
  const out: { parsed?: ParsedExpr } = {}
  const go = ctx.convertExpressionToGo(expr, out, preParsed)
  return out.parsed?.kind === 'template-literal' ? lowerTemplateLiteralValue(ctx, out.parsed.parts) : go
}

/**
 * The single door for "this ParsedExpr sits in Go pipeline ARGUMENT
 * position" — a `bf_ternary` branch, a ternary/guard test's value form, a
 * helper-call arg, a `bf_query` base/guard/value. A nested ternary recurses
 * to another `bf_ternary`; a template literal folds through
 * `lowerTemplateLiteralValue` (#2863) rather than the generic expression
 * path, which would otherwise return the TEXT-position mixed
 * literal-text-plus-`{{…}}`-actions form; anything else lowers to its Go
 * value (parenthesised when multi-token so it stays one argument). String
 * branches become quoted, html/template-escaped values — not the bare
 * unquoted text the old `{{if}}` fragment path emitted — which is exactly
 * right for the value positions this is reached for.
 */
export function lowerValueOperand(ctx: GoEmitContext, n: ParsedExpr): string {
  if (n.kind === 'conditional') {
    return lowerTernary(ctx, n.test, n.consequent, n.alternate)
  }
  if (n.kind === 'template-literal') {
    return wrapIfMultiToken(lowerTemplateLiteralValue(ctx, n.parts))
  }
  const go = ctx.convertExpressionToGo(stringifyParsedExpr(n), undefined, n)
  return wrapIfMultiToken(ctx.findFieldOperand(n, go) ?? go)
}

/**
 * Lower a ternary TEST to a Go bool. `Ternary`'s first parameter is typed
 * `bool` and is NOT truthiness-coerced the way `{{if}}` is, so a non-bool test
 * (`x` where x is a string/number, `a && b`, …) fed in raw would fail the
 * runtime type assertion. A test the primitive plan proves a `boolean` (a
 * comparison, `!x`, a bool literal, a `boolean`-typed name) already renders
 * to a Go bool and passes through; every other test is wrapped
 * `bf_truthy <value>`, which mirrors JS `Boolean(x)` (the runtime's
 * `isTruthy`) across string / number / bool / nil uniformly — the general
 * counterpart of `lowerUrlGuard`'s string-only `ne <value> ""`. The plan is
 * the one the emitter's `conditional` receives (`CompileState.primitives`).
 */
function lowerTernaryTest(ctx: GoEmitContext, test: ParsedExpr): string {
  const primitives = ctx.state.primitives
  const plan = primitives ? planTest(test, primitives.typing(), primitives.nativeSafe) : null
  return lowerJsTruthyTest(plan, lowerValueOperand(ctx, test))
}

/**
 * First registered matcher that recognises `callee(args)`, or null (#2842).
 * The single registry consultation every Go lowering path shares: the
 * top-level `lowerRegisteredCall` early return, the ParsedExpr `call()`
 * dispatcher (`go-template-adapter.ts`, so a registered call is recognised no
 * matter how deep it sits in an expression tree — a ternary branch, a
 * template-literal interpolation, a binary operand — not only when the call
 * IS the whole expression), and the attribute-position `bf_attr` route all
 * ask this one question. First-match-wins: a malformed helper id from one
 * plugin must not be silently masked by falling through to another.
 */
export function matchRegisteredCall(
  ctx: GoEmitContext,
  callee: ParsedExpr,
  args: readonly ParsedExpr[],
): LoweringNode | null {
  for (const matcher of ctx.state.loweringMatchers) {
    const node = matcher(callee, args)
    if (node) return node
  }
  return null
}

/**
 * Render a recognised call's neutral node to its Go pipeline (unparenthesised
 * — same contract as `lowerRegisteredCall`), or null when no plugin matches
 * or the matched helper has no Go mapping.
 */
export function lowerRegisteredCallNode(
  ctx: GoEmitContext,
  callee: ParsedExpr,
  args: readonly ParsedExpr[],
): string | null {
  if (ctx.state.loweringMatchers.length === 0) return null
  const node = matchRegisteredCall(ctx, callee, args)
  return node ? renderLoweringNode(ctx, node) : null
}

/**
 * Lower a helper call to a Go template expression, or null when no registered
 * plugin recognises it (→ the generic lowering). Matchers — including the
 * built-in `queryHref` plugin (#2042) — are bound to the component metadata at
 * init (`ctx.state.loweringMatchers`), so this is one uniform loop with no
 * per-API branch.
 *
 * Cheap-out: no active matchers → null; else reuse `preParsed` when it's already
 * a call, otherwise a regex pre-filter gates the parse so non-call expressions
 * never pay for `parseExpression`.
 */
export function lowerRegisteredCall(
  ctx: GoEmitContext,
  jsExpr: string,
  preParsed?: ParsedExpr,
): string | null {
  if (ctx.state.loweringMatchers.length === 0) return null

  let call: ParsedExpr | undefined = preParsed?.kind === 'call' ? preParsed : undefined
  if (!call) {
    if (!/^\s*[A-Za-z_$][\w$]*\s*\(/.test(jsExpr)) return null
    const parsed = parseExpression(jsExpr)
    if (parsed.kind !== 'call') return null
    call = parsed
  }

  return lowerRegisteredCallNode(ctx, call.callee, call.args)
}

/**
 * Attribute-position twin of `lowerRegisteredCall` (#2743). When an intrinsic
 * element attribute's value is a `query` guard-list (the neutral node the
 * `queryHref` plugin — or any plugin reusing the `query` helper — produces),
 * emit the WHOLE attribute as one `bf_attr` action returning
 * `template.HTMLAttr`, instead of `name="{{bf_query …}}"`. html/template
 * infers a URL context from the attribute NAME (`href`, `src`, `action`,
 * `data-*`, anything containing `src`/`uri`/`url`, …) and percent-encodes the
 * entire value there; the JS reference (Hono) only HTML-escapes. Keyed on the
 * neutral `helper` id, not the attribute name (Go's URL-context table is a
 * heuristic we must not re-implement) and not the JS API name. Returns null
 * for a non-call, an unmatched call, or any other node kind/helper — the
 * caller then takes its ordinary path.
 *
 * Also accepts a `conditional` node directly (#2743 follow-up, pullfrog
 * review on #2841): a ternary with a real, non-`undefined` alternate
 * (`cond ? queryHref(...) : '/fallback'`) is syntactically valid and already
 * lowers its branches correctly via `lowerTernary` — but the CALLER used to
 * still wrap the resulting `(bf_ternary …)` pipeline in the ordinary
 * `name="{{...}}"` form, which leaves it exposed to the same URL-context
 * percent-encoding this function exists to route around. Whenever EITHER
 * branch (recursing through a right-folded nested ternary chain, the same
 * shape `lowerTernary` itself right-folds) is a `query` guard-list call, the
 * whole ternary is wrapped in `bf_attr` too — matching the reference, which
 * HTML-escapes the picked branch's value the same way regardless of which
 * branch won.
 *
 * The caller passes the CONSEQUENT ALONE (not the full ternary) for the
 * `undefined`-alternate omission shape (`cond ? queryHref(...) : undefined`,
 * #2842) — omission needs the `{{if}}` wrapper that shape's caller already
 * builds; a `bf_ternary … ""` inside `bf_attr` can't express it (`Attr`
 * renders `name=""` for an empty value, not attribute absence).
 */
export function lowerRegisteredAttrCall(
  ctx: GoEmitContext,
  attrName: string,
  parsed: ParsedExpr,
): string | null {
  if (parsed.kind === 'conditional') {
    if (!ternaryHasQueryBranch(ctx, parsed.consequent, parsed.alternate)) return null
    // `lowerTernary` already returns a complete parenthesised `(bf_ternary …)`
    // pipeline — pass it straight through as `bf_attr`'s value argument
    // rather than re-wrapping it in a redundant second set of parens.
    const rendered = lowerTernary(ctx, parsed.test, parsed.consequent, parsed.alternate)
    return `{{bf_attr ${JSON.stringify(attrName)} ${rendered}}}`
  }
  if (parsed.kind !== 'call') return null
  const node = matchRegisteredCall(ctx, parsed.callee, parsed.args)
  if (!node || node.kind !== 'guard-list' || node.helper !== 'query') return null
  const rendered = renderLoweringNode(ctx, node)
  return rendered === null ? null : `{{bf_attr ${JSON.stringify(attrName)} (${rendered})}}`
}

/** Whether a `call` node is a recognised `query` guard-list lowering. */
function isQueryGuardListCall(ctx: GoEmitContext, node: ParsedExpr): boolean {
  if (node.kind !== 'call') return false
  const lowered = matchRegisteredCall(ctx, node.callee, node.args)
  return lowered?.kind === 'guard-list' && lowered.helper === 'query'
}

/**
 * Whether either branch of a ternary is (or, for a right-folded chain,
 * eventually resolves to) a `query` guard-list call — the trigger for
 * routing the whole ternary through `bf_attr` in `lowerRegisteredAttrCall`.
 */
function ternaryHasQueryBranch(
  ctx: GoEmitContext,
  consequent: ParsedExpr,
  alternate: ParsedExpr,
): boolean {
  const branchHasQuery = (n: ParsedExpr): boolean =>
    n.kind === 'conditional' ? ternaryHasQueryBranch(ctx, n.consequent, n.alternate) : isQueryGuardListCall(ctx, n)
  return branchHasQuery(consequent) || branchHasQuery(alternate)
}

/**
 * Render a backend-neutral lowering node to a Go template expression, or null
 * when the node's `helper` has no Go mapping — the caller then declines
 * (generic lowering → BF101), rather than emitting the raw helper id, which
 * would be invalid Go. Adapters must switch on `helper`; an unknown one is not
 * rendered.
 */
function renderLoweringNode(ctx: GoEmitContext, node: LoweringNode): string | null {
  const helper = goHelperName(node.helper)
  if (!helper) return null
  // Every argument here is Go pipeline ARGUMENT position — a `conditional`
  // lowers to `(bf_ternary …)`, a `template-literal` folds through
  // `bf_concat_str` (#2863) rather than leaking the TEXT-position
  // `{{…}}`-actions form into this call's argument list, anything else takes
  // the generic value path. `lowerValueOperand` is the one shared door every
  // such position in this file now goes through.
  if (node.kind === 'helper-call') {
    const args = node.args.map(a => lowerValueOperand(ctx, a))
    return [helper, ...args].join(' ')
  }
  // guard-list — `queryHref`-shaped. Inclusion mirrors the client exactly, where
  // every param value is a STRING (`QueryParamValue`): bf_query drops an
  // included-but-empty value and appends array members.
  //   - plain `key: v` (guard null)        → `(true) "key" v`
  //   - conditional `key: cond ? a : <omit>` → `(<cond>) "key" a`, where the
  //     non-empty check is done by bf_query, not folded into the guard.
  const parts: string[] = [lowerValueOperand(ctx, node.base)]
  for (const t of node.triples) {
    const includeGo = t.guard === null ? 'true' : lowerUrlGuard(ctx, t.guard)
    parts.push(`(${includeGo})`)
    parts.push(JSON.stringify(t.key))
    parts.push(lowerValueOperand(ctx, t.value))
  }
  return `${helper} ${parts.join(' ')}`
}
