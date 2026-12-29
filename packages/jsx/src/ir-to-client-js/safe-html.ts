/**
 * Escape-by-default for client-JS HTML template strings (#2795).
 *
 * Every builder in `html-template.ts` assembles a JS template literal whose
 * `${...}` holes are evaluated in the browser and parsed as HTML
 * (`innerHTML`). Whether a hole's value is escaped used to be an OPT-IN each
 * builder remembered separately — `escapeInClientTemplate` on the IR node, a
 * pre-baked `escapeText(...)` string in `templateExpr`, an
 * `escapeLeafTextExpressions` rewrite pass, and a hand-rolled `escapeText`
 * in `buildPreambleRegionPlans` — and a forgotten opt-in shipped raw text
 * twice (#1694, #2765/#2792). This module inverts that:
 *
 *   - `SafeHtml` is a compile-time nominal brand (the `TsxSourceText`
 *     precedent, `types.ts`) on a JS EXPRESSION STRING meaning "when this
 *     evaluates in the client template, the result is HTML that is safe to
 *     concatenate in". Nothing outside this module can construct one, so a
 *     `SafeHtml` value is the compiler vouching for itself — unlike the
 *     runtime `bfMarkup()` brand (`@barefootjs/client/runtime`), which
 *     vouches for a value the compiler never saw.
 *   - `interp` is the ONLY way to turn a value into a `${...}` hole, and it
 *     accepts `SafeHtml` only. A builder holding a plain `string` cannot
 *     splice it: it must either go through a named producer below (each of
 *     which documents WHY its output is safe) or through `spliceChildValue`,
 *     the door for a child-position expression, whose default is
 *     `escapeText(...)`.
 *
 * The runtime dispatch that already existed for values the compiler cannot
 * classify statically is unchanged: a branch-slot value still goes through
 * `__bfSlot` (may be a live Node), a claim-plan `'markup'` slot still goes
 * through `escapeTextOrMarkup` (may be a `bfMarkup()`-branded prop). Those
 * are producers here too — they escape internally, so their output is safe
 * by construction.
 *
 * Attribute-value holes (`escapeAttr`, `spreadAttrs`) are a separate,
 * always-on path in `html-template.ts` and are not routed through this
 * module; `client-template-escape-soundness.test.ts` pins their count.
 */

import { escapeRawText, type RawTextTag } from '@barefootjs/shared'
import type { IRExpression } from '../types.ts'
import { PROPS_PARAM } from './utils.ts'
import { MARKUP_OR_EMPTY } from './imports.ts'

/**
 * A JS expression string that evaluates, in the client template, to HTML
 * safe to splice raw. Branded at construction by the producers below; only
 * `interp` consumes it.
 */
export type SafeHtml = string & { readonly __safeHtmlBrand: unique symbol }

/** The single place the brand is applied. Module-private on purpose. */
function safeHtml(expr: string): SafeHtml {
  return expr as SafeHtml
}

/**
 * Emit a `${...}` hole. The parameter type is the whole mechanism: a builder
 * that has only a `string` in hand cannot call this, so "forgot to escape"
 * is a type error at the splice, not a runtime surprise in the browser.
 */
export function interp(span: SafeHtml): string {
  return `\${${span}}`
}

// ---------------------------------------------------------------------------
// Producers — escaping forms. Each wraps a runtime helper from
// `@barefootjs/client/runtime` (see `imports.ts`'s allowlist) that escapes
// its own input.
// ---------------------------------------------------------------------------

/** `escapeText(expr)` — the default for any child-position value. */
export function escapedText(expr: string): SafeHtml {
  return safeHtml(`escapeText(${expr})`)
}

/**
 * `escapeRawTextContent(tag, [part, …])` — the WHOLE text of a `<style>` /
 * `<script>` element (`IRElement.rawTextContent`, #3934). The HTML parser
 * decodes no character reference there, so the text is not HTML-escaped; the
 * runtime helper joins the parts and rewrites each `<` that could begin
 * markup, which is what makes the result safe to splice. `values` are
 * the JS expressions of every part in source order (a string literal for
 * static text): encoding the parts one by one would miss an end tag spelled
 * across two of them (`['<', v]`), so there is no per-part producer.
 */
export function rawTextContent(tag: RawTextTag, values: readonly string[]): SafeHtml {
  return safeHtml(`escapeRawTextContent('${tag}', [${values.map(v => `(${v})`).join(', ')}])`)
}

/**
 * The whole text of a `<style>` / `<script>` element whose parts are all
 * static, encoded at compile time with the same rule. Plain HTML text for
 * the template string, not yet escaped for the enclosing JS template literal.
 */
export function rawTextStatic(tag: RawTextTag, text: string): string {
  return escapeRawText(tag, text)
}

/** Thrown when a part of a `rawTextContent` reaches a per-child splice. */
export function rawTextChildError(): Error {
  return new Error(
    'A text child of <style> / <script> must be spliced with the rest of the element text (IRElement.rawTextContent), not on its own.',
  )
}

/**
 * `escapeTextOrMarkup(expr)` — `escapeText`'s strict superset that unwraps a
 * `bfMarkup()`-branded value raw (#2651). Used only for a slot whose
 * REACTIVE claim writer is `kind: 'markup'` (`markup-slots.ts`), so the
 * initial render and the update agree on whether the slot may carry a
 * compiler-built JSX prop value.
 */
export function escapedTextOrMarkup(expr: string): SafeHtml {
  return safeHtml(`escapeTextOrMarkup(${expr})`)
}

/**
 * `__bfSlot(expr, slots)` — a conditional-branch `template()` value. The
 * runtime returns raw `<!--bf-slot:N-->` markers for live Nodes (spliced
 * back by `insert()`) and `escapeText`s every string itself
 * (`branch-slot.ts`). Wrapping this in another escape corrupts the markers
 * and drops slotted content (the #1694 regression) — hence a producer, not
 * an input to `escapedText`.
 */
export function branchSlotValue(expr: string, slotsVar: string): SafeHtml {
  return safeHtml(`__bfSlot(${expr}, ${slotsVar})`)
}

// ---------------------------------------------------------------------------
// Producers — already-HTML forms. The value is markup the compiler or
// runtime built (and escaped piecewise) BEFORE it reaches the hole, or
// (children) a value whose runtime helper escapes it when it is not.
// ---------------------------------------------------------------------------

/**
 * `markupOrEmpty(expr)` — a bare `{children}` passthrough (#2775). The
 * caller's JSX children arrive marked as markup (`bfChildren(...)`) and are
 * spliced as they are; a string or number passed as the `children` attribute
 * carries no mark, so the helper escapes it; absent children are `''`.
 */
export function childrenMarkup(expr: string): SafeHtml {
  return safeHtml(`${MARKUP_OR_EMPTY}(${expr})`)
}

/**
 * `_p.children == null ? escapeText(expr) : markupOrEmpty(_p.children)` — a
 * read of the children prop with a text fallback: `children ?? 'x'`,
 * `(children ?? '<b>x</b>') ?? ''` (`absentWhen: 'nullish'`), or
 * `children || 'x'` (`absentWhen: 'falsy'`, tested as `!_p.children`); #3554.
 * Phase 1 decided from the binding that the chain's head is the component's
 * own `children` prop (`IRExpression.childrenRead`), so the head is read where
 * every client template finds that prop, `_p.children` (the same place the
 * Phase 1 `templateExpr` rewrite and the alias inlining resolve a destructured
 * or aliased `children` to). Present children are spliced as
 * `childrenMarkup` does, markup or text by their own mark; otherwise
 * `expr` (the whole lowered chain) evaluates to its fallback, which is text
 * and escaped. `expr` is not split: when the head is absent,
 * `(c ?? x) ?? y` and `c ?? (x ?? y)` both evaluate to `x ?? y`.
 */
export function childrenMarkupOrEscapedFallback(expr: string, absentWhen: 'nullish' | 'falsy'): SafeHtml {
  const children = `${PROPS_PARAM}.children`
  const absent = absentWhen === 'nullish' ? `${children} == null` : `!${children}`
  return safeHtml(`${absent} ? escapeText(${expr}) : ${MARKUP_OR_EMPTY}(${children})`)
}

/**
 * Stage 3 / D4 — a child that reads an array a `.map()` preamble built
 * (`{out}`, `{[...out, row.text]}`). `markupOrEmpty` renders it item by item:
 * each compiled leaf is marked markup and stays markup, and every other item is
 * escaped as text, so data beside the leaves is never read as HTML. Also used
 * by `buildPreambleRegionPlans` (through `spliceChildValue`) for the
 * region-patch effect's value, so the re-render matches the row template.
 */
export function joinedMarkup(expr: string): SafeHtml {
  return safeHtml(`${MARKUP_OR_EMPTY}(${expr})`)
}

/**
 * `renderChild('Name', props, ...scopeArgs)` — a child component rendered
 * from its registered template at runtime. Its output is that component's
 * own compiled template, whose holes went through this module in turn.
 */
export function renderChildCall(registryName: string, propsExpr: string, tailArgs: string): SafeHtml {
  return safeHtml(`renderChild('${registryName}', ${propsExpr}${tailArgs})`)
}

/**
 * `dangerouslySetInnerHTML={{ __html: E }}` — the intentional, React-style,
 * author-facing escape hatch, and the ONLY one: the element's content is
 * whatever `E.__html` holds, unescaped by design (mirroring every SSR
 * adapter's native handling). The name carries the warning so an audit of
 * raw-markup producers (`grep dangerousInnerHtml`) finds it.
 */
export function dangerousInnerHtml(expr: string): SafeHtml {
  return safeHtml(`((${expr}) ?? {}).__html ?? ''`)
}

/**
 * `cond ? \`whenTrue\` : \`whenFalse\`` — both branches are compiled
 * template-literal BODIES (already-assembled HTML with `interp`ed holes),
 * not values; the condition only selects between them.
 */
export function conditionalMarkup(condition: string, whenTrue: string, whenFalse: string): SafeHtml {
  return safeHtml(`${condition} ? \`${whenTrue}\` : \`${whenFalse}\``)
}

/**
 * `array.method(params => body).join('')` — a loop rendered inline. `body`
 * is either a compiled row template literal (\`...\`), a preamble block
 * returning one, or a flatMap descriptor body rendered through
 * `renderPreamble`; every hole inside it went through `interp`.
 *
 * An optional chain in `arrayExpr` (`x?.items`) short-circuits the whole call
 * chain, `.join` included, to `undefined`, which the enclosing template
 * literal would print as text, so such a loop falls back to `''`. The `?.`
 * test only has to never miss: `.join` returns a string, so a false match (a
 * `?.` inside a callback) adds a fallback that never applies.
 */
export function mappedRowsMarkup(arrayExpr: string, method: string, params: string, body: string): SafeHtml {
  const fallback = arrayExpr.includes('?.') ? ` ?? ''` : ''
  return safeHtml(`${arrayExpr}.${method}(${params} => ${body}).join('')${fallback}`)
}

/**
 * `\`body\`` — a compiled template-literal BODY (already-assembled HTML with
 * `interp`ed holes) as a value, for `withOuterBindings` to close over (#4021).
 */
export function templateLiteralMarkup(body: string): SafeHtml {
  return safeHtml(`\`${body}\``)
}

/**
 * `((p1, p2) => markup)(v1, v2)` — bind values computed outside `markup` to
 * parameters it reads (#3352). `markup` is returned unchanged when there is
 * nothing to bind.
 */
export function withOuterBindings(params: readonly string[], values: readonly string[], markup: SafeHtml): SafeHtml {
  if (params.length === 0) return markup
  return safeHtml(`((${params.join(', ')}) => ${markup})(${values.join(', ')})`)
}

/** The empty string literal — a deferred placeholder the init effect fills (#1128). */
export const EMPTY_MARKUP: SafeHtml = safeHtml("''")

// ---------------------------------------------------------------------------
// The door for a child-position expression node.
// ---------------------------------------------------------------------------

export interface ChildSpliceContext {
  /**
   * Set while emitting inside a conditional-branch `template()` arrow
   * (`irToHtmlTemplate`'s `branchSlotsVar`): every value in that context is
   * routed through `__bfSlot`, which owns its own coercion.
   */
  readonly branchSlotsVar?: string
  /**
   * Slot ids whose reactive claim writer is `kind: 'markup'`
   * (`markupSlotIdsOf(ctx)`, `markup-slots.ts`). Absent for the loop-row /
   * branch-row builders, whose reactive twin is a `kind: 'text'` writer
   * (`String(...)` into `nodeValue`) — plain `escapeText` is the consistent
   * choice there, and it is also the choice that never unwraps a
   * `bfMarkup()`-shaped object arriving in JSON-sourced loop data. The one
   * exception is a row's read of the component's own prop
   * (`IRExpression.loopRowPropRead`): its row writer is `kind: 'markup'`,
   * so the door unwraps it as it does the same read outside a loop.
   */
  readonly markupSlotIds?: ReadonlySet<string>
}

/**
 * THE door for a child-position `IRExpression` value entering a client HTML
 * template. Takes the caller's already-wrapped/transformed expression text
 * (`wrapExpr` / `transformExpr` output) and decides, in exactly one place,
 * which producer it goes through. The last arm is the default, and it
 * escapes: there is no arm that returns `valueExpr` unwrapped.
 *
 * Arms, first match wins:
 *   0. `rawText`                → throws: a `<style>` / `<script>` text part is
 *      spliced only with the whole element text (`rawTextContent`, #3934)
 *   1. `joinArrayChild`         → `joinedMarkup`      (preamble-built array: leaves
 *      as markup, data items as text)
 *   2. `branchSlotsVar`         → `branchSlotValue`   (runtime coercion, may be a Node)
 *   3. `slotId` ∈ markupSlotIds,→ `escapedTextOrMarkup`
 *      or a loop-row prop read
 *      (`loopRowPropRead`, whose
 *      row writer is 'markup' too)
 *   4. `slotId`                 → `escapedText`
 *   5. `{children}` passthrough → `childrenMarkup`    (bare splice only, #2775/#2786)
 *   6. `children ?? fallback`,  → `childrenMarkupOrEscapedFallback` (#3554)
 *      `children || fallback`
 *   7. otherwise                → `escapedText`
 *
 * Arm 5 tests BOTH `node.expr` (the original source text, stable across
 * builders) and the caller's resolved form (with parentheses handled structurally): a
 * destructured-and-renamed children (`const { children: kids } = props`)
 * reads `kids` in the source and `(_p.children)` after substitution, and
 * either alone misses one of the two shapes (#2786).
 */
export function spliceChildValue(
  node: Pick<IRExpression, 'expr' | 'slotId' | 'joinArrayChild' | 'childrenRead' | 'loopRowPropRead' | 'rawText'>,
  valueExpr: string,
  cx: ChildSpliceContext,
): SafeHtml {
  if (node.rawText) throw rawTextChildError()
  if (node.joinArrayChild) return joinedMarkup(valueExpr)
  if (cx.branchSlotsVar) return branchSlotValue(valueExpr, cx.branchSlotsVar)
  if (node.slotId) {
    const markup = cx.markupSlotIds?.has(node.slotId) || node.loopRowPropRead
    return markup ? escapedTextOrMarkup(valueExpr) : escapedText(valueExpr)
  }
  if (node.childrenRead === 'bare' || node.childrenRead === 'nullish-empty') {
    return childrenMarkup(valueExpr)
  }
  if (node.childrenRead === 'nullish-fallback') return childrenMarkupOrEscapedFallback(valueExpr, 'nullish')
  if (node.childrenRead === 'or-fallback') return childrenMarkupOrEscapedFallback(valueExpr, 'falsy')
  return escapedText(valueExpr)
}
