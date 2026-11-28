/**
 * IR → HTML template string generation and validation.
 */

import type { AttrValue, CallbackOuterRead, FlatMapCallback, IRAttribute, IRElement, IRExpression, IRLoop, IRNode, IRProp, IRText, MapCallbackPreamble, JsSourceText, SpreadAttr } from '../types.ts'
import { isBooleanAttr } from '../html-constants.ts'
import { codeSafeStringLiteral, toHtmlAttrName, attrValueToString, quotePropName, PROPS_PARAM, keyRelayParam, componentPlaceholderMarkup, keyAttrName, loopStartMarker, loopEndMarker, loopItemMarker, freeIdsFromRefs, setIntersects, wrapExprWithLoopParams, specsInsideRow } from './utils.ts'
import type { LoopParamSpec } from './utils.ts'
import { nameForRegistryRef } from './component-scope.ts'
import { assertNever, walkIR } from './walker.ts'
import { buildSignalMemoEnv, csrSubstitute, extractFreeIdentifiersFromText, type CsrEnv, type CsrSubstitution } from './csr-substitute.ts'
import { bindTemplateConsts, noteBindingReads, notePropReads, templateBindingPlan, wrapTemplateBindings, propOnlyBindings, type TemplateBindingPlan, type TemplateConstBindings, type TemplateValue } from './template-const-bindings.ts'
import { rewritePropsObjectRef } from './rewrite-props-object.ts'
import type { ClientJsContext } from './types.ts'
import { BF_KEY, BF_PARENT_SCOPE_PLACEHOLDER, BF_SCOPE, classifyDOMProp, escapeHtml, isRawTextTag } from '@barefootjs/shared'
import { buildLoopChainExpr } from '../loop-chain.ts'
import { renderChildScopeArgs } from '../adapters/child-scope.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { interp, rawTextChildError, rawTextContent, rawTextStatic, spliceChildValue, conditionalMarkup, renderChildCall, mappedRowsMarkup, withOuterBindings, dangerousInnerHtml, EMPTY_MARKUP } from './safe-html.ts'
import { markupSlotIdsOf } from './markup-slots.ts'
import { isEventHandlerName } from '../event-handler-name.ts'
import { writesAnyBinding } from '../props-binding.ts'
import { callerBagSpreadOmit, isObjectSpreadProp, restBagExpr } from './child-props-object.ts'

/** Static HTML is embedded in a JS template literal; dynamic expressions use interp(). */
function escapeStaticTemplateHtml(text: string): string {
  return escapeForTemplateLiteral(escapeHtml(text))
}

/** `html` as a literal segment of the JS template literal the template is built in. */
function escapeForTemplateLiteral(html: string): string {
  return html
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
}

/**
 * A static text child. IRText carries the entity-DECODED value; the template
 * string is parsed as HTML (`template.innerHTML`), so it is re-escaped for
 * the HTML parser. The text of a `<style>` / `<script>` is not printed here:
 * it goes out with the whole element text (`rawTextTemplateContent`).
 */
function staticTextTemplateHtml(node: IRText): string {
  if (node.rawText) throw rawTextChildError()
  return escapeStaticTemplateHtml(node.value)
}

/**
 * The content of a `<style>` / `<script>` in a client template
 * (`IRElement.rawTextContent`, #3934), or `null` for any other element. The
 * parser reads this text undecoded, so it is not HTML-escaped; the sequences
 * that would end the element are rewritten over the WHOLE text, because an
 * end tag can be spelled across parts. All-static text is encoded here;
 * otherwise every part goes into ONE `escapeRawTextContent` call. `valueOf`
 * is the builder's own expression rewrite; a part it cannot place yet
 * (`null`) contributes nothing until the element's update effect runs.
 */
function rawTextTemplateContent(node: IRElement, valueOf: (expr: IRExpression) => string | null): string | null {
  const parts = node.rawTextContent
  if (!parts || !isRawTextTag(node.tag)) return null
  if (parts.every(part => part.type === 'text')) {
    return escapeForTemplateLiteral(rawTextStatic(node.tag, parts.map(part => (part as IRText).value).join('')))
  }
  const values = parts.map(part => (part.type === 'text' ? codeSafeStringLiteral(part.value) : (valueOf(part) ?? "''")))
  return interp(rawTextContent(node.tag, values))
}

/**
 * Split a template literal body into static segments and `${...}` interpolations,
 * correctly handling nested braces (e.g. object literals inside interpolations).
 */
export function splitTemplateInterpolations(inner: string): string[] {
  const parts: string[] = []
  let i = 0
  let segStart = 0
  while (i < inner.length) {
    if (inner[i] === '$' && inner[i + 1] === '{') {
      if (i > segStart) parts.push(inner.slice(segStart, i))
      let depth = 1
      let j = i + 2
      while (j < inner.length && depth > 0) {
        if (inner[j] === '{') depth++
        else if (inner[j] === '}') depth--
        if (depth > 0) j++
      }
      j++
      parts.push(inner.slice(i, j))
      i = j
      segStart = j
    } else {
      i++
    }
  }
  if (segStart < inner.length) parts.push(inner.slice(segStart))
  return parts
}

/**
 * Protect both template-literal static segments AND quoted string literals
 * from regex-based prop substitution. Used by prop-rewrite.ts (Phase 1)
 * and emit-reactive.ts (Phase 2) to avoid corrupting CSS selectors and
 * class values during prop name replacement.
 */
export function createTemplateAwareStringProtector(): {
  protect: (s: string) => string
  restore: (s: string) => string
  replaceProtectedCall: (haystack: string, needle: string, replacement: () => string) => string
} {
  const stash: string[] = []
  const save = (s: string) => { const i = stash.length; stash.push(s); return `__STRLIT_${i}__` }
  const STRING_LIT_RE = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g
  const protect = (s: string): string => {
    s = s.replace(/`([^`]*)`/g, (_full, inner: string) => {
      const parts = splitTemplateInterpolations(inner)
      return '`' + parts.map(p => p.startsWith('${') ? p : save(p)).join('') + '`'
    })
    s = s.replace(STRING_LIT_RE, m => save(m))
    return s
  }
  const restore = (s: string): string => {
    return s.replace(/__STRLIT_(\d+)__/g, (_, i) => stash[Number(i)])
  }
  /**
   * Replace one occurrence of `needle` (raw source text that may CONTAIN
   * string literals, e.g. a `toLocaleDateString('en-US', { timeZone:
   * 'UTC' })` call) inside an already-`protect`ed `haystack`. A plain
   * `.replace(needle, …)` can't work there: the haystack's literals are
   * `__STRLIT_i__` placeholders while the needle still carries quotes. The
   * needle's literal segments become placeholder wildcards, and each
   * candidate occurrence is verified against the stash CONTENT — so two
   * same-shaped calls differing only in their literals (two locales in one
   * expression) can't be cross-replaced, and a protected template-literal
   * static segment (stashed wholesale) can never match (#2294's hazard
   * class). Replaces the first verified occurrence only.
   */
  const replaceProtectedCall = (haystack: string, needle: string, replacement: () => string): string => {
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const litValues: string[] = []
    let pattern = ''
    let last = 0
    for (const m of needle.matchAll(STRING_LIT_RE)) {
      pattern += escape(needle.slice(last, m.index))
      pattern += '__STRLIT_(\\d+)__'
      litValues.push(m[0])
      last = m.index + m[0].length
    }
    pattern += escape(needle.slice(last))
    for (const m of haystack.matchAll(new RegExp(pattern, 'g'))) {
      const verified = m.slice(1).every((idx, i) => stash[Number(idx)] === litValues[i])
      if (!verified) continue
      return haystack.slice(0, m.index) + replacement() + haystack.slice(m.index + m[0].length)
    }
    return haystack
  }
  return { protect, restore, replaceProtectedCall }
}

// Exported (not just module-local) so `client-only-elision.ts` (slot
// unification Step B) can reuse the exact same void-element list when it
// walks the IR tree computing markerless-eligible child-index paths —
// duplicating this list would risk the two walks silently drifting apart.
export const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
])

/**
 * Mirror `IRLoop.sortComparator` / `IRLoop.filterPredicate` chaining
 * into the JS expression that backs the SSR-mirror template literal.
 * Pre-#1448-Tier-B this was a silent `node.array` reference — fine
 * when the SSR-side adapter applied the sort separately and
 * hydration only needed to match, broken on Hono / CSR where the
 * template literal is the only source of truth.
 *
 * Delegates to the shared `buildLoopChainExpr` so the
 * `.toSorted` / `.filter` order matches what `utils.ts:buildChainedArrayExpr`
 * (control-flow plans) and `hono-adapter.ts:applyHonoLoopChain` (SSR
 * runtime JSX) emit — drift between the three would silently produce
 * different sorted orders depending on which path consumed the IR.
 *
 * The `base` override lets the CSR-template path pre-substitute
 * props (`_p.items.toSorted(...)`) before the chain rides on top.
 */
function applyLoopChain(loop: import('../types.ts').IRLoop, base: string = loop.array, moduleScope = false): string {
  const filter = loop.filterPredicate
  return buildLoopChainExpr({
    base,
    sortComparator: loop.sortComparator,
    // The module-scope template reads the predicate's `_p.`-rewritten twin
    // (Phase 1's `templateRaw`, #3845), as it reads `templateArray`.
    filterPredicate: filter && moduleScope && filter.templateRaw !== undefined
      ? { param: filter.param, raw: filter.templateRaw }
      : filter,
    chainOrder: loop.chainOrder,
  })
}

/**
 * Wrap an array expression with the iterator shape and build the
 * `.map()` callback parameter for `entries` / `keys` iteration.
 * Returns the (possibly wrapped) array and the callback param string.
 */
function applyIterationShape(
  node: import('../types.ts').IRLoop,
  arrayExpr: string,
  indexParam: string,
): { array: string; callbackParam: string } {
  if (node.iterationShape === 'entries' && node.index) {
    return {
      array: `[...${arrayExpr}.entries()]`,
      callbackParam: `([${node.index}, ${node.param}])`,
    }
  }
  if (node.iterationShape === 'keys') {
    return {
      array: `[...${arrayExpr}.keys()]`,
      callbackParam: `(${node.param})`,
    }
  }
  // `objectIteration` (#2168 object-entries-map): reconstruct the STATIC
  // `Object.entries/keys/values(x)` call the compiler stripped at IR-build
  // time (`isObjectIteratorCall`, `jsx-to-ir.ts`) — `arrayExpr` here is just
  // `x` (the plain object), so the client, unlike a template adapter,
  // re-wraps it in real JS to get the actual entries/keys/values array
  // (this runs in a real JS engine, so no per-language lowering is needed).
  //
  // Unlike the array `iterationShape` case, the 'entries' ARRAY wrap does
  // NOT require `node.index` — that field is only populated for a CLEAN
  // 2-identifier destructure (`([word, n]) => …`); an elided/nested
  // pattern (`([, cfg]) => …`) falls through to the generic `paramBindings`
  // machinery instead (`node.param` stays the raw destructure TEXT, e.g.
  // `"[, cfg]"`, which is already a syntactically valid callback param that
  // correctly destructures a `[key, value]` pair — see the trailing
  // fallback below). Only the ARRAY needs wrapping in that case; the
  // callback param is unaffected either way.
  if (node.objectIteration === 'entries') {
    return {
      array: `Object.entries(${arrayExpr})`,
      callbackParam: node.index
        ? `([${node.index}, ${node.param}])`
        : `(${node.param}${indexParam})`,
    }
  }
  if (node.objectIteration === 'keys') {
    return {
      array: `Object.keys(${arrayExpr})`,
      callbackParam: `(${node.param})`,
    }
  }
  if (node.objectIteration === 'values') {
    return {
      array: `Object.values(${arrayExpr})`,
      callbackParam: `(${node.param})`,
    }
  }
  return { array: arrayExpr, callbackParam: `(${node.param}${indexParam})` }
}

function childrenPropEntry(
  children: IRNode[],
  recurse: (n: IRNode) => string,
): string | null {
  if (children.length === 0) return null
  return `children: \`${children.map(recurse).join('')}\``
}

// #1320 / #1335: emit a `bf-s` placeholder on the top-level hoisted
// element so the runtime can substitute the outer component's scope.
// The bare-element form (`children={<span/>}`) sets `needsScope: true`
// directly; the fragment-wrapped form (`children={<><span/></>}`) is
// unwrapped at IR-collection time (`unwrapHoistedFragment` in
// `jsx-to-ir.ts`) into the same shape, so both forms reach this gate.
function maybeHoistedScopeAttr(
  inHoistedChildren: boolean,
  node: { needsScope?: boolean },
): string | null {
  return inHoistedChildren && node.needsScope
    ? `${BF_SCOPE}="${BF_PARENT_SCOPE_PLACEHOLDER}"`
    : null
}

/**
 * Spelling the CSR template's `transformExpr` emits when the expression
 * references an init-body-only name (#1128), so a position that just
 * evaluates it reads `undefined`. Sites that drop a renderChild prop, swap a
 * loop array for an empty array literal, or short-circuit a text expression
 * to an empty string decide that from `transformExprOrUnsafe`'s `null`, not
 * from equality with this string: a source written as the literal
 * `undefined` spells the same (#3752). Module-internal.
 */
const UNSAFE_TEMPLATE_EXPR = 'undefined'

/**
 * Generate a template expression for a dynamic attribute.
 * Unifies boolean, presenceOrUndefined, and generic dynamic attribute handling.
 *
 * - Boolean attrs and presenceOrUndefined: render attribute name when truthy, empty string when falsy
 * - Generic dynamic attrs: render `name="value"` when non-null, empty string otherwise
 *
 * @param attrName - The HTML attribute name
 * @param valExpr - The already-transformed value expression string
 * @param attr - Attribute metadata (only presenceOrUndefined flag is used)
 */
function templateAttrExpr(attrName: string, valExpr: string, presenceOrUndefined?: boolean): string {
  // `dangerouslySetInnerHTML={{ __html }}` is not an attribute — its value
  // becomes the element's raw innerHTML (emitted as element content). Never
  // serialise the `{ __html }` object into a `dangerouslySetInnerHTML="…"`
  // attribute.
  if (attrName === 'dangerouslySetInnerHTML') return ''
  if (isBooleanAttr(attrName) || presenceOrUndefined) {
    return `\${${valExpr} ? '${attrName}' : ''}`
  }
  if (attrName === 'style') {
    return `\${((v) => v != null ? 'style="' + ${escapeAttrValueExpr('v')} + '"' : '')(styleToCss(${valExpr}))}`
  }
  // `data-key` / `data-key-N` is a reconciliation contract — every loop item
  // must carry one. Emit unconditionally; if the user passes `key={undefined}`
  // we want it to surface as `data-key="undefined"` (and ultimately a runtime
  // assertion in mapArray) rather than silently fall back to "no key" —
  // `escapeAttr(undefined)` stringifies to exactly that. The value is escaped
  // like every other dynamic attribute: SSR adapters escape it (their
  // template engines do), so an unescaped `"` in a key — surfaced by the
  // flatmap-expression-body fixture's adversarial keys — corrupted the
  // client-assembled HTML and diverged from the SSR bytes.
  if (attrName === 'data-key' || attrName.startsWith('data-key-')) {
    return `${attrName}="\${${escapeAttrValueExpr(valExpr)}}"`
  }
  return `\${(${valExpr}) != null ? '${attrName}="' + ${escapeAttrValueExpr(valExpr)} + '"' : ''}`
}

/**
 * Build a runtime expression that HTML-escapes an interpolated attribute
 * value, matching the SSR adapters' attribute escaping (Hono escapes
 * `& " ' < >`) via the `escapeAttr` runtime helper. The client template
 * assembles an HTML string inserted via `innerHTML`, so an unescaped `"`
 * / `<` / `>` in a value — e.g. UnoCSS arbitrary variants like
 * `[class*="size-"]` or `has-[>svg]` — corrupts attribute parsing (and
 * diverges from the SSR-rendered bytes). Escaping at interpolation time
 * is the only correct layer: a post-assembly pass can't tell a delimiter
 * `"` from a value `"`.
 */
function escapeAttrValueExpr(valExpr: string): string {
  return `escapeAttr(${valExpr})`
}

/**
 * `dangerouslySetInnerHTML={{ __html: E }}` makes the element's content its
 * raw innerHTML — the intentional, React-style escape hatch. Returns the
 * raw-content template expression to use *instead of* the element's normal
 * children (emitted UNescaped by design, mirroring the SSR adapters'
 * native handling), or `null` when the element carries no such attribute.
 * The attribute itself is suppressed in `templateAttrExpr`, and the
 * matching reactive update is emitted by `emitAttrUpdate` (assigns
 * `innerHTML`). `toExpr` is the walker's value transform (`wrapExpr` /
 * `transformExpr`) so the `{ __html }` object is lowered the same way an
 * attribute value would be.
 */
function dangerouslyHtmlChildren(
  attrs: ReadonlyArray<IRAttribute>,
  toExpr: (v: { expr: JsSourceText; templateExpr?: JsSourceText }) => string,
): string | null {
  const attr = attrs.find(a => a.name === 'dangerouslySetInnerHTML')
  if (!attr || attr.value.kind !== 'expression') return null
  return interp(dangerousInnerHtml(toExpr(attr.value)))
}

/**
 * Project a prop's `AttrValue` into its JS-expression string form suitable
 * for the `renderChild(..., propsObj, KEY)` `KEY` argument. `transformExpr`
 * applies the constant-inlining / props-rewrite pass used by the CSR
 * template path; for non-`expression`/`spread`/`template` variants we
 * delegate to the canonical projection.
 */
function transformKeyValue(value: AttrValue, transformExpr: (expr: JsSourceText, templateExpr?: JsSourceText) => string): string {
  switch (value.kind) {
    case 'expression':
    case 'spread':
      return transformExpr(value.expr, value.templateExpr)
    case 'template':
      return transformExpr(attrValueToString(value, { useTemplate: true }) ?? '')
    case 'literal':
      return codeSafeStringLiteral(value.value)
    case 'boolean-shorthand':
    case 'boolean-attr':
      return 'true'
    case 'jsx-children':
      return 'undefined'
  }
}

/**
 * Whether `v` is one of the component's caller bags (the props object or the
 * `{...rest}` bag, any alias: `SpreadAttr.callerBag`) spread onto an element
 * of a loop row (`loopDepth >= 0`). The init's `applyRestAttrs` only reaches
 * elements the init scope holds, and a row is built by its own template, so
 * the template reads the caller's props (`_p`) itself (#3917).
 */
function isRowCallerBagSpread(v: SpreadAttr, loopDepth: number): boolean {
  return loopDepth >= 0 && v.callerBag !== undefined
}

/**
 * Whether the spread `v` forwards the component's own caller bag (the rest
 * props or the props object, through any alias), which the init's
 * `applyRestAttrs` applies instead of the template. `name` must be one of
 * `restSpreadNames`, and Phase 1 must have resolved the spread to the bag
 * (`SpreadAttr.callerBag`): a loop row or callback parameter spelled like
 * the rest binding is that binding, spread like any other object (#3851).
 * A caller bag spread on a loop row's element is not applied there
 * (`isRowCallerBagSpread`).
 */
function isCallerBagSpread(v: SpreadAttr, restSpreadNames: ReadonlySet<string> | undefined, loopDepth: number, name: string = v.expr): boolean {
  return !isRowCallerBagSpread(v, loopDepth) && !!restSpreadNames?.has(name) && v.callerBag !== undefined
}

/**
 * The object an element spread reads in a template: the caller bag itself
 * for a caller-bag spread in a loop row (`_p`, or the `{...rest}` view
 * `restBagExpr` of it), `fallback` (the spread's own expression, rewritten
 * for the template) otherwise.
 */
function spreadSourceExpr(v: SpreadAttr, loopDepth: number, fallback: () => string): string {
  if (!isRowCallerBagSpread(v, loopDepth)) return fallback()
  return v.callerBag === 'rest' ? restBagExpr(v.restOmittedKeys ?? []) : PROPS_PARAM
}

/**
 * Render one element attribute into its template-literal substring for the
 * SSR template path. Switches on `AttrValue.kind` exhaustively so a new
 * variant becomes a type error.
 *
 * `wrap` is the loop-param-accessor rewrite (`task.title` → `task().title`)
 * applied to any runtime-evaluated expression.
 *
 * Returns `''` to skip the attribute entirely (spread whose source is a
 * known rest-prop, or `jsx-children` which never appears on intrinsic
 * elements in well-formed IR).
 */
function renderTemplateAttrPart(
  attr: IRAttribute,
  attrName: string,
  wrap: (expr: string) => string,
  restSpreadNames: ReadonlySet<string> | undefined,
  loopDepth: number,
): string {
  const v = attr.value
  switch (v.kind) {
    case 'boolean-attr':
      return attrName
    case 'literal':
      return `${attrName}="${escapeStaticTemplateHtml(v.value)}"`
    case 'expression': {
      const valExpr = wrap(v.expr)
      return templateAttrExpr(attrName, valExpr, v.presenceOrUndefined)
    }
    case 'template': {
      const tmplStr = attrValueToString(v) ?? ''
      return templateAttrExpr(attrName, wrap(tmplStr))
    }
    case 'spread': {
      if (isCallerBagSpread(v, restSpreadNames, loopDepth)) return ''
      // `wrap` lowers loop-param references — including destructured rest
      // bindings (`...rest` lifted via `paramBindings`) — into their item
      // accessor. Skipping it here meant `{...rest}` inside a `.map()`
      // emitted `spreadAttrs(rest)` with `rest` undefined at the render-item
      // scope (#1244).
      return `\${spreadAttrs(${spreadSourceExpr(v, loopDepth, () => wrap(v.expr))})}`
    }
    case 'boolean-shorthand':
    case 'jsx-children':
      // Neither variant is legal as an intrinsic-element attribute in
      // well-formed IR. Emit nothing rather than crashing.
      return ''
  }
}

/**
 * Whether a child-component call's prop reaches the CSR `renderChild(...)`
 * props object. Explicit props do (`key` is the call's own identity, not a
 * prop). A spread does when it is the component's own props object
 * (`SpreadAttr.propsObject`, decided in Phase 1): kept in source order next
 * to the explicit props, the object literal merges like the JSX call does
 * (#3688) — a later key overrides an earlier one, and the spread overrides
 * only the keys the caller passed. A spread of any other object
 * (`isObjectSpreadProp`: a loop row, an object prop, a local) is kept the
 * same way, so its keys reach the child in source order (#3861). So is a
 * `{...rest}` bag, spelled without the keys the component destructured
 * (`restBagTemplateEntry`, #3714).
 */
function keepsTemplateComponentProp(p: IRProp): boolean {
  if (p.name === 'key') return false
  if (p.name === '...' || p.name.startsWith('...')) {
    return p.value.kind === 'spread' && (callerBagSpreadOmit(p.value) !== null || isObjectSpreadProp(p))
  }
  return true
}

/** One `renderChild(...)` props-object entry: `name: value`, or `...value` for a spread. */
function templatePropEntry(p: IRProp, valueExpr: string): string {
  return p.name === '...' || p.name.startsWith('...') ? `...${valueExpr}` : `${quotePropName(p.name)}: ${valueExpr}`
}

/**
 * The `renderChild(...)` props-object entry of a `{...rest}` bag spread
 * (`SpreadAttr.callerBag === 'rest'`), or null when `p` is not one. The
 * template holds the bag as the caller's whole props object (`_p`), so the
 * entry spreads it without the keys the component destructured
 * (`restBagExpr`, the spelling the init's props object uses), in the
 * spread's source position (#3714).
 */
function restBagTemplateEntry(p: IRProp): string | null {
  if (p.value.kind !== 'spread' || p.value.callerBag !== 'rest') return null
  return `...${restBagExpr(p.value.restOmittedKeys ?? [])}`
}

/**
 * Source-of-truth predicates for the collision-safe spread-attrs merge
 * shared by all three CSR-side emit paths (`irToHtmlTemplate`,
 * `irToComponentTemplate`, `generateCsrTemplate`). (#1244)
 *
 * Why merge: when a `{...spread}` shares an element with non-`key` user
 * attrs, source-order inline emission silently inverts JSX rightmost-
 * wins on collision. Browser HTML parsing keeps the FIRST occurrence
 * of a duplicate attribute, so `class="x" ${spreadAttrs(rest)}` leaves
 * `class="x"` in the parsed DOM even when `rest.class` should override
 * (rest is to the right in JSX source). The merge collapses both into
 * one `spreadAttrs({merged})` call whose argument is an object literal
 * built in source order — JS object-literal evaluation resolves the
 * rightmost-wins collision before serialization, so the helper sees a
 * deduplicated map and emits a single attribute per key.
 *
 * `key` (which becomes `data-key`) is intentionally kept outside the
 * merge to preserve the unconditional `data-key="${value}"` emit
 * contract (`templateAttrExpr` special-case): `spreadAttrs` skips
 * `undefined` values, so a `key={undefined}` mistake would silently
 * lose its `data-key="undefined"` debug surface inside the merge.
 *
 * The three emit paths share these predicates and the
 * `buildSpreadAttrsMergeCall` builder so the merge contract has a
 * single source of truth. Per-path differences (expression lowering,
 * spread-name detection, `clientOnly` handling) are injected via the
 * `MergeContext` callbacks. Without the consolidation, future fixes
 * could land at one emit site and not the others — exactly the
 * structural drift pattern #1244 §A / §B flagged.
 */
export interface MergeContext {
  /** True when the rest-prop form runtime path handles separately. */
  isFilteredSpread: (v: Extract<AttrValue, { kind: 'spread' }>) => boolean
  /** Whether to honour `attr.clientOnly` (component / CSR template paths do). */
  honorClientOnly: boolean
}

/**
 * The client-template twin of `IRElement.keyAttr`'s SSR-side decision
 * (`jsx-to-ir.ts`'s `extractLoopKey`/`applyLoopKeyAttr`) — #2763. A raw
 * `key={}` JSX attribute survives on `.attrs` regardless of whether the
 * loop/relay actually recognized it as a row key (a fragment-bodied loop
 * row before #2763's fix, or heterogeneous keys across conditional
 * branches) — baking `data-key` from the mere presence of that attribute
 * would disagree with every SSR adapter, which all gate on `keyAttr`
 * instead. Returns the resolved attribute name only when `node.keyAttr` is
 * actually set; `null` otherwise, so the caller drops the raw `key`
 * attribute entirely rather than emitting a `data-key` no SSR adapter
 * agrees with. `keyAttr.name` and `keyAttrName(loopDepth)` are already the
 * same value (both derive from `@barefootjs/shared`'s `keyAttrName`, see
 * `IRElement.keyAttr`'s docstring) — this only decides WHETHER to use it.
 */
function resolvedKeyAttrName(node: IRElement, loopDepth: number): string | null {
  return node.keyAttr ? keyAttrName(loopDepth) : null
}

/** Return true if this attribute should participate in the merge object. */
function isMergeableAttr(a: IRAttribute, ctx: MergeContext): boolean {
  if (ctx.honorClientOnly && a.clientOnly) return false
  if (a.name === 'key') return false
  // `dangerouslySetInnerHTML` is not an attribute — its `{ __html }` value
  // becomes the element's raw innerHTML (emitted as content, set via
  // `innerHTML` in init). Keep it out of the `spreadAttrs({...})` merge so
  // it isn't serialised back into a bogus `dangerouslySetInnerHTML="…"`
  // attribute when the element also carries a spread.
  if (a.name === 'dangerouslySetInnerHTML') return false
  const v = a.value
  if (v.kind === 'jsx-children') return false
  if (v.kind === 'boolean-shorthand') return false
  if (v.kind === 'spread') return !ctx.isFilteredSpread(v)
  return true
}

/** Return true if the element should switch to the merge emit form. */
function shouldUseSpreadAttrsMerge(
  attrs: ReadonlyArray<IRAttribute>,
  ctx: MergeContext,
): boolean {
  const hasMergeableSpread = attrs.some(a => {
    if (ctx.honorClientOnly && a.clientOnly) return false
    return a.value.kind === 'spread' && !ctx.isFilteredSpread(a.value)
  })
  if (!hasMergeableSpread) return false
  return attrs.some(a => {
    if (ctx.honorClientOnly && a.clientOnly) return false
    if (a.name === 'key') return false
    const v = a.value
    if (v.kind === 'spread') return false
    if (v.kind === 'jsx-children') return false
    if (v.kind === 'boolean-shorthand') return false
    return true
  })
}

/**
 * Build the `${spreadAttrs({...})}` merge call for an element's
 * already-filtered mergeable attrs (`isMergeableAttr` true for each).
 *
 * Per-path expression lowering is injected through the callbacks so
 * the merge object construction stays adapter-agnostic. The three
 * lowerers correspond to the three emit paths' transform rules
 * (`wrap` for `irToHtmlTemplate`, `transformExpr` with `useTemplate`
 * for the other two).
 */
function buildSpreadAttrsMergeCall(args: {
  attrs: ReadonlyArray<IRAttribute>
  spreadExprFor: (v: Extract<AttrValue, { kind: 'spread' }>) => string
  expressionExprFor: (v: Extract<AttrValue, { kind: 'expression' }>) => string
  templateExprFor: (v: Extract<AttrValue, { kind: 'template' }>) => string
}): string {
  const { attrs, spreadExprFor, expressionExprFor, templateExprFor } = args
  const objMembers: string[] = []
  for (const a of attrs) {
    const v = a.value
    if (v.kind === 'spread') {
      objMembers.push(`...(${spreadExprFor(v)})`)
      continue
    }
    const memberKey = codeSafeStringLiteral(toHtmlAttrName(a.name))
    switch (v.kind) {
      case 'boolean-attr':
        objMembers.push(`${memberKey}: true`)
        break
      case 'literal':
        objMembers.push(`${memberKey}: ${codeSafeStringLiteral(v.value)}`)
        break
      case 'expression':
        objMembers.push(`${memberKey}: ${expressionExprFor(v)}`)
        break
      case 'template':
        objMembers.push(`${memberKey}: ${templateExprFor(v)}`)
        break
      case 'boolean-shorthand':
      case 'jsx-children':
        // Pre-filtered out by `isMergeableAttr`. Skip defensively.
        break
    }
    // An earlier bag's other key for this attribute (`htmlFor` beside a
    // later `for`, `IRAttribute.spreadAliasShadows`) is cleared, so the
    // attribute renders once, with this later write. `void 0`, not
    // `undefined`, which the author's scope may bind.
    for (const key of a.spreadAliasShadows ?? []) objMembers.push(`${codeSafeStringLiteral(key)}: void 0`)
  }
  return `\${spreadAttrs({${objMembers.join(', ')}})}`
}

/** Convert an IR node tree to an HTML template string (for conditionals/loops).
 *  @param loopDepth - Current nesting depth inside inner loops. 0 = outer loop level.
 *    When > 0, `key` attributes are converted to `data-key-{depth}` instead of `data-key`.
 *  @param branchSlotsVar - When set, Child-position expression interpolations
 *    are wrapped with `__bfSlot(EXPR, <branchSlotsVar>)` so the runtime can
 *    splice live `Node` returns into the parsed fragment instead of
 *    stringifying them via the template literal (#1213).
 *  Component nodes always pass their `slotId` to `renderChild` (via
 *  `renderChildScopeArgs`) — a loop-item-root component (its own scope,
 *  identified by `data-key`) keeps `bf-h`/`bf-m` slot identity without
 *  DERIVING its `bf-s` scope id from the parent slot (#2833); a component
 *  nested below the row root derives from it as usual (#2444). See
 *  `IRComponent.loopItemRoot` / `./adapters/child-scope.ts`.
 */
/**
 * Build the per-item `<!--bf-loop-i:KEY-->` anchor comment for a whole-item
 * conditional loop (#1665), where `keyExpr` is the loop's per-item key
 * expression (e.g. `t.id`). Emits a live `${keyExpr}` interpolation so each
 * rendered item carries its own key — `loopItemMarker` is reserved for
 * already-evaluated key strings (runtime / static contexts).
 *
 * The key is wrapped in `escapeCommentText` (#2795 follow-up): unlike every
 * other hole in this file, this one lands inside HTML COMMENT content, where
 * `escapeText`'s `& < > " '` escaping does nothing — the only thing that
 * matters here is that the key can't spell `-->` and close the comment
 * early. See `escapeCommentText`'s docstring (`@barefootjs/client/runtime`)
 * for why a lossy hyphen substitution is fine: nothing reads this key back
 * out of the DOM.
 */
function itemAnchorTemplate(keyExpr: string): string {
  return `<!--${loopItemMarker('${escapeCommentText(' + keyExpr + ')}')}-->`
}

/**
 * The ONLY door from a structured `.map()` preamble to emitted text (Stage 3
 * root cure, spec/callback-fidelity.md). `js` segments contribute their JS
 * text (template variant when requested, then the caller's context transform —
 * e.g. the loop-param accessor wrap); `jsx` segments render their compiled IR
 * as a template-literal HTML string. There is no sentinel substitution because
 * there is no sentinel: mixed content stays structured until this function.
 * Emitters that cannot host a string-templated preamble must not call this —
 * they refuse at plan dispatch instead of splicing.
 */
export function renderPreamble(
  preamble: Pick<MapCallbackPreamble, 'segments'>,
  opts: {
    /** Pick `templateText` on js segments (hydrate/CSR template contexts). */
    textVariant?: 'client' | 'template'
    /** Context transform for js text (e.g. wrapLoopParamAsAccessor). */
    transformJs?: (text: string) => string
    /** Context-appropriate leaf renderer (an irToHtmlTemplate variant). */
    renderLeaf: (ir: IRNode) => string
    /**
     * When true, `renderLeaf` output is spliced verbatim — the renderer
     * supplies its own delimiters (e.g. the flatMap descriptor form
     * `({ k, h })`). Default wraps each leaf in a template literal.
     */
    rawLeaf?: boolean
  },
): string {
  let out = ''
  for (const seg of preamble.segments) {
    if (seg.kind === 'js') {
      const text = opts.textVariant === 'template' ? (seg.templateText ?? seg.text) : seg.text
      out += opts.transformJs ? opts.transformJs(text) : text
    } else if (opts.rawLeaf) {
      out += opts.renderLeaf(seg.ir)
    } else {
      out += '`' + opts.renderLeaf(seg.ir) + '`'
    }
  }
  return out
}

/**
 * Project a flatMap segment leaf's `key={...}` attribute into a runtime key
 * expression, or `null` when the leaf declares none. Template-literal keys
 * (`key={\`${it.id}:${tag}\`}`) are first-class here — unlike the loop-level
 * `extractLoopKey`, the expression is evaluated inside the flatMap body where
 * the callback params are in scope, so any expression form works.
 */
export function flatMapLeafKeyExpr(ir: IRNode): string | null {
  if (ir.type !== 'element') return null
  const keyAttr = ir.attrs.find((a) => a.name === 'key')
  if (!keyAttr) return null
  switch (keyAttr.value.kind) {
    case 'expression':
      return `(${keyAttr.value.expr})`
    case 'literal':
      return codeSafeStringLiteral(keyAttr.value.value)
    case 'template':
      return attrValueToString(keyAttr.value)
    default:
      return null
  }
}

/**
 * Copy of `ir` with the loop `key` attribute replaced by the reconciliation
 * attribute the runtime keys on: `data-key={String(<key>)}` (element leaves
 * only; a keyless leaf just loses nothing). This is the one client-side
 * rendering of a flatMap leaf's key — the hydrate template, the CSR
 * descriptor and the module-scope template all go through it — and it
 * mirrors what SSR emits from the rawBody (`flatMapRawBodyWithLeafKeys`,
 * jsx-to-ir.ts) and what `mapArray` stamps on adoption/creation (`BF_KEY`;
 * the descriptor path never passes a depth-suffixed name), so every
 * construction path agrees on the attribute. Rendered as an ordinary
 * expression attribute, so it is escaped like one.
 */
function leafKeyAsDataKeyAttr(ir: IRNode): IRNode {
  if (ir.type !== 'element') return ir
  const keyExpr = flatMapLeafKeyExpr(ir)
  if (keyExpr === null) return { ...ir, attrs: ir.attrs.filter((a) => a.name !== 'key') }
  // In place, not appended: SSR splices `data-key` at the `key` attribute's
  // position, so the attribute order matches byte-for-byte.
  return {
    ...ir,
    attrs: ir.attrs.map((a) =>
      a.name === 'key' ? { ...a, name: BF_KEY, value: { kind: 'expression' as const, expr: `String(${keyExpr})` } } : a,
    ),
  }
}

/**
 * Render a `FlatMapCallback` as the CLIENT-SIDE descriptor body for
 * `mapArray` (the reconciliation twin of the string-template rendering in
 * `irToHtmlTemplate`'s `'loop'` case). Each JSX leaf becomes
 * `({ k: <keyExpr>, h: \`<html>\` })` — the flatMap flattens descriptors,
 * `mapArray` keys on `d.k` (index fallback), and the emitted renderItem
 * builds/patches the leaf element from `d.h`.
 *
 * Runs in the init scope where the loop SOURCE items are plain values (the
 * flatMap executes inside the `mapArray` accessor, BEFORE per-item signals
 * exist), so neither js segments nor leaf HTML get the accessor wrap — refs
 * stay `t.title`, not `t().title`. `data-key` is deliberately NOT emitted in
 * the leaf HTML: reconciliation identity is stamped by `mapArray` via
 * `setAttribute`, matching the SSR side (which never emits it for flatMap
 * leaves).
 */
export function renderFlatMapClientBody(
  cb: Pick<FlatMapCallback, 'segments'>,
  restSpreadNames?: ReadonlySet<string>,
): string {
  return renderPreamble(cb, {
    textVariant: 'client',
    rawLeaf: true,
    renderLeaf: (ir) => {
      const key = flatMapLeafKeyExpr(ir)
      const html = irToHtmlTemplate(leafKeyAsDataKeyAttr(ir), restSpreadNames, 1, undefined, undefined)
      return `({ k: ${key ?? 'undefined'}, h: \`${html}\` })`
    },
  })
}

/** True when any segment leaf declares a `key` — drives the mapArray keyFn. */
export function flatMapCallbackHasKeyedLeaf(cb: Pick<FlatMapCallback, 'segments'>): boolean {
  return cb.segments.some((s) => s.kind === 'jsx' && flatMapLeafKeyExpr(s.ir) !== null)
}

/**
 * Synthesize the client descriptor body for a flatMap PROJECTION loop —
 * one whose only child is a nested `IRLoop` lowered from
 * `flatMap(it => it.tags.map(tag => <li/>))`. The neutral IR is the single
 * carrier: SSR adapters templatize the nested loop natively, and this
 * derives the `mapArray` accessor's flatten projection from the SAME inner
 * loop — `<chained-inner>.map((tag, i) => ({ k: <inner.key>, h: `<leaf>` }))`.
 * Runs in the accessor context (plain source items, no per-item signals),
 * so leaf refs stay unwrapped. Leaf `key` attrs were already stripped at IR
 * build (`stripLoopLeafKeyAttrs`); the inner loop's `key` FIELD supplies
 * `k`.
 */
export function renderFlatMapProjectionClientBody(
  inner: Extract<IRNode, { type: 'loop' }>,
  restSpreadNames?: ReadonlySet<string>,
): string {
  const chained = applyLoopChain(inner)
  const params = inner.index ? `(${inner.param}, ${inner.index})` : `(${inner.param})`
  const key = inner.key ? `(${inner.key})` : 'undefined'
  const html = inner.children
    .map((c) => irToHtmlTemplate(c, restSpreadNames, 1, undefined, undefined))
    .join('')
  return `${chained}.map(${params} => ({ k: ${key}, h: \`${html}\` }))`
}

// `loopParams` here is the accessor-rewrite spec list `wrapExprWithLoopParams`
// consumes, not a `BindingScope`-trackable name set — see that function's
// docstring (`ir-to-client-js/utils.ts`) for why this stays outside #2482's
// migration (it's the client-JS-emitter twin of the Go adapter's
// `loopBindingStack`).
export function irToHtmlTemplate(node: IRNode, restSpreadNames?: ReadonlySet<string>, loopDepth = 0, loopParams?: ReadonlyArray<string | LoopParamSpec>, branchSlotsVar?: string, inHoistedChildren = false): string {
  const recurse = (n: IRNode): string => irToHtmlTemplate(n, restSpreadNames, loopDepth, loopParams, branchSlotsVar, inHoistedChildren)
  const wrapExpr = (expr: string) => wrapExprWithLoopParams(expr, loopParams)

  switch (node.type) {
    case 'element': {
      // Merge context shared with `irToComponentTemplate` /
      // `generateCsrTemplate`. Its spread rest-name detector uses
      // `v.expr` directly (no `templateExpr` fallback — those live on
      // the SSR template path).
      //
      // Why not path-local `clientOnly`: this builder emits the row /
      // branch markup that a freshly built row gets, while a row REUSED
      // by hydration carries the SSR adapter's markup instead. So the
      // two representations must agree, and `clientOnly` ("SSR omits it;
      // the effect owns it") is the same statement on both sides. Baking
      // the attribute in here made a rebuilt row carry an attribute an
      // SSR-reused row never has — visible the moment a row-count change
      // makes reused and rebuilt rows coexist in one list (#2756).
      const mergeCtx: MergeContext = {
        isFilteredSpread: (v) => isCallerBagSpread(v, restSpreadNames, loopDepth),
        honorClientOnly: true,
      }
      const useMerge = shouldUseSpreadAttrsMerge(node.attrs, mergeCtx)
      const firstMergeableIdx = useMerge
        ? node.attrs.findIndex(a => isMergeableAttr(a, mergeCtx))
        : -1
      const mergeCall = useMerge
        ? buildSpreadAttrsMergeCall({
            attrs: node.attrs.filter(a => isMergeableAttr(a, mergeCtx)),
            spreadExprFor: (v) => spreadSourceExpr(v, loopDepth, () => wrapExpr(v.expr)),
            expressionExprFor: (v) => wrapExpr(v.expr),
            templateExprFor: (v) => wrapExpr(attrValueToString(v) ?? ''),
          })
        : null

      const attrParts = node.attrs
        .map((a, idx) => {
          // Deferred to the row's own `createEffect`, which the loop-row
          // reactive-attr collector already registers for every
          // `clientOnly` attr (`collect-elements.ts`). Emitting it here
          // too would be redundant on a rebuilt row and absent on a
          // hydrate-reused one (#2756).
          if (a.clientOnly) return ''
          if (useMerge && isMergeableAttr(a, mergeCtx)) {
            // Only the first mergeable attr emits the merge call; the
            // others are already represented inside the merge object.
            return idx === firstMergeableIdx ? mergeCall! : ''
          }
          if (a.name === 'key') {
            const attrName = resolvedKeyAttrName(node, loopDepth)
            return attrName ? renderTemplateAttrPart(a, attrName, wrapExpr, restSpreadNames, loopDepth) : ''
          }
          return renderTemplateAttrPart(a, toHtmlAttrName(a.name), wrapExpr, restSpreadNames, loopDepth)
        })
        .filter(Boolean)

      const hoistedScopeAttr = maybeHoistedScopeAttr(inHoistedChildren, node)
      if (hoistedScopeAttr) attrParts.push(hoistedScopeAttr)

      if (node.slotId) {
        attrParts.push(`bf="${node.slotId}"`)
      }

      const attrs = attrParts.join(' ')
      const childrenRecurse = (n: IRNode): string => irToHtmlTemplate(n, restSpreadNames, loopDepth, loopParams, branchSlotsVar, false)
      const children = dangerouslyHtmlChildren(node.attrs, v => wrapExpr(v.expr))
        ?? rawTextTemplateContent(node, e => wrapExpr(e.expr))
        ?? node.children.map(childrenRecurse).join('')

      // Non-void elements must use open+close tags (HTML parsers ignore self-closing on div, span, etc.)
      if (children || !VOID_ELEMENTS.has(node.tag)) {
        return `<${node.tag}${attrs ? ' ' + attrs : ''}>${children}</${node.tag}>`
      }
      return `<${node.tag}${attrs ? ' ' + attrs : ''} />`
    }

    case 'text':
      return staticTextTemplateHtml(node)

    case 'expression': {
      if (node.expr === 'null' || node.expr === 'undefined') return ''
      // Slot unification Step B (`markerless`, decided once by
      // `client-only-elision.ts` before this CSR pass runs): drop the
      // marker pair and fall through to the same bare `${...}` shape the
      // no-slotId branch below already uses — `elidedPath` (not this
      // string) is what the claim plan resolves against, so no marker
      // anchor is needed here at all.
      //
      // This branch evaluates `node.expr` eagerly, while the sibling
      // top-level emitter (`generateCsrTemplateWithOpts`) emits NOTHING
      // for its `markerless` case. That difference is safe only because
      // this branch is UNREACHABLE today, which rests on three facts —
      // all three must hold, so check them before widening either one:
      //
      //   1. `markerless` is only ever set by `markElided`, which
      //      `client-only-elision.ts` calls exclusively under
      //      `child.clientOnly && child.slotId`. So today
      //      `markerless === true` IMPLIES `clientOnly && slotId` — it is
      //      never some other, eagerly-renderable kind of markerless slot.
      //   2. That walk never descends into a loop or conditional: its
      //      `default:` case freezes the level and returns without
      //      recursing (only `element` recurses).
      //   3. This function only ever runs ON loop bodies and conditional
      //      branches (every caller passes `l.children[0]`, a `renderLeaf`,
      //      or `whenTrue`/`whenFalse`), and by its own docstring "does not
      //      honour `clientOnly`".
      //
      // (2) + (3) mean no marked node reaches here; (1) means that if one
      // ever did, eager evaluation would be WRONG — it would render a
      // deferred `/* @client */` read at template time instead of leaving
      // it to init's createEffect. So if #2483 widens elision to cover
      // loop/conditional subtrees, this branch stops being dead code and
      // must gain the same `clientOnly` deferral check the sibling emitter
      // has; it cannot simply keep evaluating. The two checks were left
      // separate rather than collapsed into a shared helper precisely
      // because their `clientOnly` semantics differ — see that function's
      // own comment (#2617).

      // Never take `templateExpr` here instead of `expr`: it rebinds to
      // `_p.xxx`, dropping the `?? {}` prop-defaulting guard in this
      // builder's init scope (`client-js-generation.test.ts`). Escaping is
      // the door's job (`spliceChildValue`), not this builder's.
      const hole = interp(spliceChildValue(node, wrapExpr(node.expr), { branchSlotsVar }))
      if (node.markerless) return hole
      return node.slotId ? `<!--bf:${node.slotId}-->${hole}<!--/-->` : hole
    }

    case 'conditional': {
      const trueBranch = recurse(node.whenTrue)
      const falseBranch = recurse(node.whenFalse)
      const trueHtml = node.slotId ? addCondAttrToTemplate(trueBranch, node.slotId) : trueBranch
      const falseHtml = node.slotId ? addCondAttrToTemplate(falseBranch, node.slotId) : falseBranch
      return interp(conditionalMarkup(wrapExpr(node.condition), trueHtml, falseHtml))
    }

    case 'fragment':
      return node.children.map(recurse).join('')

    case 'component': {
      // Portal is a special pass-through component - render its children directly
      // Portal moves content to document.body, so we need the actual content in templates
      if (node.name === 'Portal') {
        return node.children.map(recurse).join('')
      }

      // Use renderChild() to render child component's registered template at runtime.
      // This allows stateless components in conditional branches to render their content
      // instead of emitting empty placeholders (#435).
      const propsEntries = node.props
        .filter(keepsTemplateComponentProp)
        // `ref` joins the `on*` handlers here: a function prop cannot run
        // during module-scope string rendering, and a ref closing over an
        // init-scope setter would leak it into the template (#2468). The
        // init path re-applies refs once real DOM exists.
        .filter(p => p.name !== 'ref' && !(isEventHandlerName(p.name)))
        .map(p => {
          // `/* @client */` defers the prop to hydrate via initChild.
          if (p.clientOnly) return null
          const restBagEntry = restBagTemplateEntry(p)
          if (restBagEntry !== null) return restBagEntry
          switch (p.value.kind) {
            case 'jsx-children': {
              const hoistedRecurse = (n: IRNode): string => irToHtmlTemplate(n, restSpreadNames, loopDepth, loopParams, branchSlotsVar, true)
              const childHtml = p.value.children.map(c => hoistedRecurse(c)).join('')
              // Brand the assembled HTML (#2651) — every text segment inside
              // `childHtml` was already escaped node-by-node during
              // `hoistedRecurse`'s own build, so the concatenated result is
              // safe to splice raw; the child's own template evaluates this
              // prop through `escapeTextOrMarkup`/`escapeTextOrNode`, which
              // trust the brand and skip re-escaping it. EXCEPT an explicit
              // `children={<jsx/>}` prop (out of scope, unchanged): the
              // child's `{children}` interpolation is the bare-passthrough
              // arm of `spliceChildValue`'s door (`safe-html.ts`), never
              // routed through an escape/unwrap call, so a branded object here
              // would stringify to `[object Object]` instead of unwrapping.
              return p.name === 'children'
                ? `${quotePropName(p.name)}: \`${childHtml}\``
                : `${quotePropName(p.name)}: bfMarkup(\`${childHtml}\`)`
            }
            case 'literal':
              return `${quotePropName(p.name)}: ${codeSafeStringLiteral(p.value.value)}`
            case 'boolean-shorthand':
              return `${quotePropName(p.name)}: true`
            case 'boolean-attr':
              return `${quotePropName(p.name)}: true`
            case 'expression':
            case 'template':
            case 'spread': {
              // Template-variant form (`useTemplate`): this props object
              // lands inside the module-scope registration template, which
              // is not a closure over init's destructured-prop extractions
              // — the raw form leaked bare refs like `${className}` into
              // `renderChild(...)` (#2468). Mirrors the sibling component
              // emit sites (`irToComponentTemplateWithOpts`,
              // `generateCsrTemplateWithOpts`), which already pick the
              // prop-rewritten variant.
              // Also wrap through `wrapExpr` (#2868 follow-up): this
              // `renderChild(...)` call can itself live inside a loop row's
              // conditional-branch HTML (a child component rendered by
              // `.map()`-row type), so a prop reading the row's own loop
              // param/index must read the live accessor, same as every
              // other expression position `irToHtmlTemplate` renders —
              // previously masked by the post-hoc `wrapLoopParamAsAccessor`
              // pass over the whole branch string, which #2868 removed.
              const expr = wrapExpr(attrValueToString(p.value, { useTemplate: true }) ?? 'undefined')
              return templatePropEntry(p, expr)
            }
          }
        })
        .filter((entry): entry is string => entry !== null)
      const childrenEntry = childrenPropEntry(node.children, recurse)
      if (childrenEntry) propsEntries.push(childrenEntry)
      const propsExpr = propsEntries.length > 0 ? `{${propsEntries.join(', ')}}` : '{}'
      const keyProp = node.props.find(p => p.name === 'key')
      const keyArg = keyProp
        ? `, ${transformKeyValue(keyProp.value, (expr, templateExpr) => wrapExpr(templateExpr ?? expr))}`
        : ''
      // Pass slotId as suffix so $c() can find the child component by slot
      // after branch swap. A loop-item-root component owns a separate scope
      // per iteration (identified by `data-key`) rather than deriving from
      // the slot — `renderChildScopeArgs` still passes its slotId with the
      // `loopItemRoot` flag (#2833) so it keeps `bf-h`/`bf-m` slot identity,
      // matching the Hono reference (#2444).
      return interp(renderChildCall(nameForRegistryRef(node.name), propsExpr, renderChildScopeArgs(node, keyArg)))
    }

    case 'loop': {
      // Generate inline .map().join('') so loop variables are properly scoped
      // Increment loopDepth so inner key attrs become data-key-N
      // Forward loopParams so expressions referencing outer/inner loop params
      // get wrapped as signal accessors (e.g., task.title → task().title).
      // Inside the row, a name the row rebinds is no longer an enclosing
      // loop's binding (#3394).
      const rowLoopParams = specsInsideRow(loopParams, node)
      const innerRecurse = (n: IRNode): string => irToHtmlTemplate(n, restSpreadNames, loopDepth + 1, rowLoopParams, branchSlotsVar)
      let childTemplate = node.children.map(innerRecurse).join('')
      // Whole-item conditional loops (#1665): prepend an always-present
      // `<!--bf-loop-i:KEY-->` anchor before each item's (possibly empty)
      // conditional content. `mapArrayAnchored` tracks items by this anchor,
      // so an item that renders no element still keeps its identity and slot.
      // The key is a per-item expression, so the marker carries a live
      // `${KEY}` interpolation (not the literal key text).
      if (node.bodyIsItemConditional && node.key) {
        childTemplate = `${itemAnchorTemplate(node.key)}${childTemplate}`
      }
      const indexParam = node.index ? `, ${node.index}` : ''
      // Apply chained sort / filter for the SSR-mirror template (#1448
      // Tier B). Pre-Tier-B this just used `node.array` directly,
      // which silently dropped any chained `.sort()` extracted to
      // `loop.sortComparator` — fine when the SSR-side adapter
      // (Go's `bf_sort`, etc.) applied the sort separately and
      // hydration only needed to match, but broken on Hono / CSR
      // where the template is the only source of truth. The chain
      // mirrors `buildChainedArrayExpr` so mapArray/mapArrayAnchored sees
      // the same array shape this template emits.
      const rawChainedArray = applyLoopChain(node)
      const { array: iterArray, callbackParam } = applyIterationShape(node, rawChainedArray, indexParam)
      const wrappedArray = wrapExpr(iterArray)
      const iterMethod = node.method ?? 'map'
      let mapExpr: string

      if (node.flatMapCallback) {
        // Complex flatMap: the body is structured segments, rendered through
        // the same single door as map preambles.
        // The leaf `key` renders as `data-key={String(<key>)}` here, in the
        // CSR descriptor (`renderFlatMapClientBody`) and in the SSR rawBody
        // (`flatMapRawBodyWithLeafKeys`, jsx-to-ir.ts) alike — the attribute
        // `mapArray` stamps on adoption/creation, so SSR, hydrate template and
        // csr-mount agree on it (see `leafKeyAsDataKeyAttr`).
        const body = renderPreamble(node.flatMapCallback, {
          renderLeaf: (ir) => irToHtmlTemplate(leafKeyAsDataKeyAttr(ir), restSpreadNames, loopDepth + 1, rowLoopParams, branchSlotsVar),
        })
        mapExpr = interp(mappedRowsMarkup(wrappedArray, 'flatMap', node.flatMapCallback.params, body))
      } else if (node.preamble) {
        // Stage 3 / D4 — render JSX leaves in an arbitrary array-builder
        // preamble (the hydrate-template context uses the bare loop param).
        const preamble = renderPreamble(node.preamble, { textVariant: 'client', renderLeaf: (ir) => irToHtmlTemplate(ir, restSpreadNames, loopDepth + 1, rowLoopParams, branchSlotsVar) })
        mapExpr = interp(mappedRowsMarkup(wrappedArray, iterMethod, callbackParam, `{ ${preamble} return \`${childTemplate}\` }`))
      } else {
        mapExpr = interp(mappedRowsMarkup(wrappedArray, iterMethod, callbackParam, `\`${childTemplate}\``))
      }
      // Wrap with loop boundary markers so reconciliation doesn't affect siblings
      return `<!--${loopStartMarker(node.markerId)}-->${mapExpr}<!--${loopEndMarker(node.markerId)}-->`
    }

    case 'if-statement':
      return ''

    case 'provider':
    case 'async':
      return node.children.map(recurse).join('')

    case 'slot':
      // Slots resolve at the host (parent component / template caller); they
      // never appear in the embedded HTML template. Preserves the pre-#1252
      // fall-through behaviour now that the switch is exhaustiveness-checked.
      return ''

    default:
      return assertNever(node)
  }
}

/**
 * Slots a top-level (`mapArray`-driven) loop body proves safe to hoist into a
 * shared, once-per-loop template (perf: avoid per-row `document.createElement
 * ('template')` + innerHTML parse + escapeText/escapeAttr, see
 * `buildLoopSkeletonTemplate`).
 */
export interface LoopSkeletonSafeSlots {
  /** `"<childSlotId>::<attrName>"` pairs already covered by a loop-child reactive-attribute `createEffect`. */
  reactiveAttrKeys: ReadonlySet<string>
  /** Text-marker slot ids already covered by a loop-child reactive-text `createEffect`. */
  reactiveTextSlotIds: ReadonlySet<string>
}

/**
 * The children of an element in a loop skeleton, or `null` when one of them
 * cannot be part of it. A `<style>` / `<script>` prints its whole text in
 * one piece (`rawTextTemplateContent`, #3934): static text is baked, and a
 * dynamic part has no anchor to backfill.
 */
function loopSkeletonChildren(node: IRElement, safe: LoopSkeletonSafeSlots): string | null {
  if (node.rawTextContent) {
    if (node.rawTextContent.some(part => part.type === 'expression')) return null
    return rawTextTemplateContent(node, () => null) ?? ''
  }
  let children = ''
  for (const child of node.children) {
    const rendered = buildLoopSkeletonTemplate(child, safe)
    if (rendered === null) return null
    children += rendered
  }
  return children
}

/**
 * Build the STATIC skeleton of a top-level loop body — the shared template
 * cloned once per row instead of re-parsed from a per-row interpolated
 * `innerHTML` string (perf: create-heavy `.map()` loops, see
 * spec/compiler.md "Loop emission shapes").
 *
 * The skeleton keeps every static element / attr / text verbatim, keeps `bf="sN"`
 * marker attributes (needed for `qsa` / `$t` lookups), and keeps text-marker
 * comments (`<!--bf:sN--><!--/-->`) but EMPTIES the interpolation between them.
 * Every dynamic attribute is DROPPED entirely rather than interpolated — both
 * forms rely on the loop-child `createEffect`s (already emitted alongside the
 * clone, see `stringifyReactiveEffects`) to fill in the real value on their
 * eager first run, so nothing is lost — UNLESS a dynamic attr/text isn't
 * proven covered by one of those effects, in which case this function refuses
 * (returns `null`) and the caller falls back to the per-row interpolated
 * template (`irToHtmlTemplate`). `key` is special-cased to an always-empty
 * `data-key=""` placeholder — `mapArray` stamps the real key onto freshly
 * created elements itself (see `map-array.ts`), so the clone path never needs
 * to bake one in.
 *
 * Refuses (returns `null`) on anything not proven safe: spread attrs,
 * `dangerouslySetInnerHTML`, a dynamic attribute/text not present in `safe`,
 * a bare (unslotted) dynamic expression (no DOM anchor to backfill later),
 * conditionals, child components, nested loops, and provider/async/if-statement
 * boundaries. Callers additionally gate on the loop shape itself (single-root,
 * non-static, no `useElementReconciliation`) before invoking this — see
 * `collect-elements.ts`'s `loop` visitor.
 */
export function buildLoopSkeletonTemplate(node: IRNode, safe: LoopSkeletonSafeSlots): string | null {
  switch (node.type) {
    case 'element': {
      const attrParts: string[] = []
      for (const a of node.attrs) {
        if (a.name === '...') return null
        if (a.name === 'dangerouslySetInnerHTML') return null
        if (a.name === 'key') {
          if (resolvedKeyAttrName(node, 0)) {
            attrParts.push(`${keyAttrName(0)}=""`)
          }
          continue
        }
        const v = a.value
        switch (v.kind) {
          case 'literal':
            attrParts.push(`${toHtmlAttrName(a.name)}="${escapeStaticTemplateHtml(v.value)}"`)
            break
          case 'boolean-attr':
            attrParts.push(toHtmlAttrName(a.name))
            break
          case 'boolean-shorthand':
          case 'jsx-children':
            // Never legal on an intrinsic element in well-formed IR — emit nothing.
            break
          case 'expression':
          case 'template': {
            const attrKey = node.slotId ? `${node.slotId}::${a.name}` : null
            if (!attrKey || !safe.reactiveAttrKeys.has(attrKey)) return null
            // #2756 (input sub-mechanism): "omit and let the effect's eager
            // first run fill it in" only holds for attribute-reflected
            // binds — the effect calls `setAttribute`, so a freshly-cloned
            // row ends up byte-identical to an SSR-baked/hydrated one. A
            // property-only bind (`value`/`checked`, `classifyDOMProp`)
            // never does: `emitAttrUpdate`'s value/boolean-attr branches
            // deliberately write only the DOM PROPERTY (#2716), never the
            // attribute. SSR still bakes the attribute (`clientOnly` is
            // false here — `clientOnly` binds, e.g. textarea/select's
            // `value`, take neither path since SSR omits their attribute
            // too, so omitting stays correct for them). Refuse the whole
            // skeleton fast path instead of just this attribute; the
            // caller falls back to `irToHtmlTemplate`, which already bakes
            // this attribute correctly.
            if (!a.clientOnly && classifyDOMProp(a.name).kind === 'property') return null
            // Covered by a loop-child createEffect — omit from the skeleton
            // entirely; the effect's eager first run fills it in.
            break
          }
          case 'spread':
            return null
        }
      }

      if (node.slotId) attrParts.push(`bf="${node.slotId}"`)

      const attrs = attrParts.join(' ')
      const children = loopSkeletonChildren(node, safe)
      if (children === null) return null

      if (children || !VOID_ELEMENTS.has(node.tag)) {
        return `<${node.tag}${attrs ? ' ' + attrs : ''}>${children}</${node.tag}>`
      }
      return `<${node.tag}${attrs ? ' ' + attrs : ''} />`
    }

    case 'text':
      return staticTextTemplateHtml(node)

    case 'expression':
      if (node.expr === 'null' || node.expr === 'undefined') return ''
      if (!node.slotId) {
        // No DOM anchor to backfill later — this is a one-time SSR-baked
        // value with no corresponding createEffect. Can't safely omit.
        return null
      }
      if (!safe.reactiveTextSlotIds.has(node.slotId)) return null
      return `<!--bf:${node.slotId}--><!--/-->`

    case 'fragment': {
      let out = ''
      for (const child of node.children) {
        const rendered = buildLoopSkeletonTemplate(child, safe)
        if (rendered === null) return null
        out += rendered
      }
      return out
    }

    // Conditionals, child components, nested loops, and provider/async/
    // if-statement/slot boundaries are all out of scope for the hoisted
    // fast path — the caller falls back to `irToHtmlTemplate`.
    case 'conditional':
    case 'component':
    case 'loop':
    case 'if-statement':
    case 'provider':
    case 'async':
    case 'slot':
      return null

    default:
      return assertNever(node)
  }
}

/**
 * Child-node index paths for a hoisted loop skeleton (perf, #2143): computed
 * alongside `buildLoopSkeletonTemplate` from the SAME IR tree, so the
 * compiler can emit direct `.firstChild`/`.nextSibling` property chains
 * (Solid-style) instead of a per-row `qsa`/`$t` runtime lookup for every
 * dynamic slot in the hoisted single-root loop fast path.
 *
 * Only ever consumed for a FRESH clone of the hoisted skeleton — hydration
 * (`__existing`, real SSR-rendered DOM) keeps using `qsa`/`$t`, since the
 * skeleton's empty text markers and omitted dynamic attrs don't describe the
 * SSR-rendered tree's actual shape (see `computeSkeletonSlotPaths`).
 */
export interface SkeletonSlotPaths {
  /** slotId -> childNodes-index path from the clone root to the element carrying `bf="slotId"`. Empty array = the root itself. */
  elementPaths: ReadonlyMap<string, readonly number[]>
  /** slotId -> path to the first Comment of the `<!--bf:slotId--><!--/-->` marker pair. */
  textMarkerPaths: ReadonlyMap<string, readonly number[]>
}

/**
 * Tags whose HTML-parser behavior can silently restructure or drop children
 * relative to the naive IR-tree model (implied table sections, `<select>`/
 * `<optgroup>` child-dropping, `<p>` auto-close, leading-newline drop in
 * `<pre>`/`<textarea>`, `<template>` content relocating into `.content`). A
 * skeleton containing any of these bails on path computation entirely —
 * the loop keeps its hoisted-clone fast path, but every slot lookup falls
 * back to `qsa`/`$t`.
 */
// Exported for reuse by `client-only-elision.ts` (Step B) — same hazard
// class, same reasoning, must never drift out of sync with a second copy.
export const SKELETON_PATH_HAZARD_TAGS = new Set([
  'table', 'thead', 'tbody', 'tfoot', 'caption', 'colgroup', 'col',
  'select', 'optgroup',
  'p',
  'pre', 'textarea', 'listing',
  'template',
  'math', // MathML foreign-content: breakout tags pop content back out, same class of hazard as SVG.
])

/**
 * Tag groups the HTML parser force-closes when a tag from the group is
 * nested inside ANY other open tag from the SAME group — not just an
 * identical tag (e.g. `<h2>` inside `<h1>` closes the `<h1>`, `<dd>` inside
 * `<dt>` closes the `<dt>`). A skeleton hitting this bails on path
 * computation entirely (see `SKELETON_PATH_HAZARD_TAGS` doc).
 */
export const SKELETON_PATH_FORCE_CLOSE_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['a']),
  new Set(['button']),
  new Set(['form']),
  new Set(['option']),
  new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']),
  new Set(['dd', 'dt']),
  new Set(['li']),
]

export function skeletonForceCloseGroup(tag: string): number {
  return SKELETON_PATH_FORCE_CLOSE_GROUPS.findIndex(group => group.has(tag))
}

interface SkeletonPathState {
  elementPaths: Map<string, readonly number[]>
  textMarkerPaths: Map<string, readonly number[]>
  bailed: boolean
}

/**
 * Compute per-slot child-index paths for a loop skeleton already proven
 * safe by `buildLoopSkeletonTemplate` — call this ONLY after that returned
 * non-null for the same `(node, safe)` pair; it assumes the same shape
 * guarantees (no spreads/conditionals/components/nested loops) and does not
 * re-derive them. Returns `null` when the tree contains a parser-hazard tag
 * (see `SKELETON_PATH_HAZARD_TAGS`) that could make the index-path model
 * diverge from the browser's actual parsed structure.
 */
export function computeSkeletonSlotPaths(node: IRNode, safe: LoopSkeletonSafeSlots): SkeletonSlotPaths | null {
  const state: SkeletonPathState = { elementPaths: new Map(), textMarkerPaths: new Map(), bailed: false }
  walkSkeletonPathNode(node, [], safe, state, new Set())
  if (state.bailed) return null
  return { elementPaths: state.elementPaths, textMarkerPaths: state.textMarkerPaths }
}

function walkSkeletonPathNode(
  node: IRNode,
  path: readonly number[],
  safe: LoopSkeletonSafeSlots,
  state: SkeletonPathState,
  forceCloseAncestors: ReadonlySet<number>,
): void {
  if (state.bailed || node.type !== 'element') return
  if (SKELETON_PATH_HAZARD_TAGS.has(node.tag)) { state.bailed = true; return }
  const groupIdx = skeletonForceCloseGroup(node.tag)
  if (groupIdx >= 0 && forceCloseAncestors.has(groupIdx)) { state.bailed = true; return }
  // Void elements never legally carry children; if the IR claims otherwise
  // the browser reparses `</tag>` as stray content instead of a close tag,
  // diverging from the naive one-node-per-element model.
  const flatChildren = flattenSkeletonChildren(node.children)
  if (VOID_ELEMENTS.has(node.tag) && flatChildren.length > 0) { state.bailed = true; return }
  // Foster parenting (#2143 review): a bare `<tr>` root is intentionally NOT
  // in SKELETON_PATH_HAZARD_TAGS (it's the common loop-row shape), but
  // non-`td`/`th` element children — and any non-whitespace text run —
  // directly inside it get foster-parented OUT of the row by the HTML
  // parser, shifting every sibling index after them. Comments (the `bf:sN`
  // marker pairs) are unaffected — comments are inserted in place even in
  // table-related insertion modes.
  if (node.tag === 'tr' && hasForeignTableRowContent(flatChildren)) { state.bailed = true; return }
  if (node.slotId) state.elementPaths.set(node.slotId, path)
  const nextAncestors = groupIdx >= 0
    ? new Set([...forceCloseAncestors, groupIdx])
    : forceCloseAncestors
  walkSkeletonPathChildren(flatChildren, path, safe, state, nextAncestors)
}

/** True if `children` (already flattened) contains anything the HTML parser would foster-parent out of a `<tr>`. */
export function hasForeignTableRowContent(children: readonly IRNode[]): boolean {
  for (const child of children) {
    if (child.type === 'text') {
      if (child.value.trim() !== '') return true
      continue
    }
    if (child.type === 'element' && child.tag !== 'td' && child.tag !== 'th') {
      return true
    }
  }
  return false
}

/** Splice fragment children inline — a fragment contributes no DOM node of its own. */
export function flattenSkeletonChildren(children: readonly IRNode[]): IRNode[] {
  const out: IRNode[] = []
  for (const child of children) {
    if (child.type === 'fragment') {
      out.push(...flattenSkeletonChildren(child.children))
    } else {
      out.push(child)
    }
  }
  return out
}

/**
 * Walk one level of (already flattened) children, tracking the DOM child
 * index as it will exist on a FRESH clone of the skeleton (empty text
 * markers, no dynamic attrs) — not the per-row interpolated template.
 * Mirrors the browser's text-node-merging behavior: adjacent text content
 * (including a dropped null/undefined expression) collapses into a single
 * Text node; an empty literal string contributes no node at all.
 */
function walkSkeletonPathChildren(
  children: readonly IRNode[],
  parentPath: readonly number[],
  safe: LoopSkeletonSafeSlots,
  state: SkeletonPathState,
  forceCloseAncestors: ReadonlySet<number>,
): void {
  let idx = 0
  let pendingText = false
  for (const child of children) {
    if (state.bailed) return
    switch (child.type) {
      case 'text': {
        if (child.value === '') continue
        if (!pendingText) idx += 1
        pendingText = true
        continue
      }
      case 'expression': {
        if (child.expr === 'null' || child.expr === 'undefined') continue
        if (!child.slotId || !safe.reactiveTextSlotIds.has(child.slotId)) { state.bailed = true; return }
        state.textMarkerPaths.set(child.slotId, [...parentPath, idx])
        idx += 2 // the marker pair: <!--bf:sN--> then <!--/-->
        pendingText = false
        continue
      }
      case 'element': {
        walkSkeletonPathNode(child, [...parentPath, idx], safe, state, forceCloseAncestors)
        idx += 1
        pendingText = false
        continue
      }
      case 'fragment':
        continue // already flattened
      default:
        // conditional/component/loop/if-statement/provider/async/slot: none
        // of these should reach here — buildLoopSkeletonTemplate would have
        // already returned null for the same tree. Bail defensively.
        state.bailed = true
        return
    }
  }
}

/**
 * Generate an HTML template for composite element reconciliation.
 * Identical to irToHtmlTemplate except component nodes become placeholder
 * elements (`componentPlaceholderMarkup`) instead of renderChild() calls.
 * The placeholders are replaced with real createComponent() elements at runtime.
 */
export function irToPlaceholderTemplate(node: IRNode, restSpreadNames?: ReadonlySet<string>, loopDepth = 0, loopParams?: ReadonlyArray<string | LoopParamSpec>): string {
  const recurse = (n: IRNode): string => irToPlaceholderTemplate(n, restSpreadNames, loopDepth, loopParams)
  const wrapExpr = (expr: string) => wrapExprWithLoopParams(expr, loopParams)

  switch (node.type) {
    case 'element': {
      const attrParts = node.attrs
        .map((a) => {
          // Same deferral as `irToHtmlTemplate` — this builder is the
          // composite-row twin of it, so a row it builds must carry the
          // same attributes a hydration-reused row does (#2756).
          if (a.clientOnly) return ''
          if (a.name === 'key') {
            const attrName = resolvedKeyAttrName(node, loopDepth)
            return attrName ? renderTemplateAttrPart(a, attrName, wrapExpr, restSpreadNames, loopDepth) : ''
          }
          const attrName = a.name === '...' ? '...' : toHtmlAttrName(a.name)
          return renderTemplateAttrPart(a, attrName, wrapExpr, restSpreadNames, loopDepth)
        })
        .filter(Boolean)

      if (node.slotId) {
        attrParts.push(`bf="${node.slotId}"`)
      }

      const attrs = attrParts.join(' ')
      const children = dangerouslyHtmlChildren(node.attrs, v => wrapExpr(v.expr))
        ?? rawTextTemplateContent(node, e => wrapExpr(e.expr))
        ?? node.children.map(recurse).join('')

      if (children || !VOID_ELEMENTS.has(node.tag)) {
        return `<${node.tag}${attrs ? ' ' + attrs : ''}>${children}</${node.tag}>`
      }
      return `<${node.tag}${attrs ? ' ' + attrs : ''} />`
    }

    case 'text':
      return staticTextTemplateHtml(node)

    case 'expression': {
      if (node.expr === 'null' || node.expr === 'undefined') return ''
      // Same "`expr`, never `templateExpr`" reasoning as `irToHtmlTemplate`
      // (#2765); escaping is the door's job.
      const hole = interp(spliceChildValue(node, wrapExpr(node.expr), {}))
      return node.slotId ? `<!--bf:${node.slotId}-->${hole}<!--/-->` : hole
    }

    case 'conditional': {
      const trueBranch = recurse(node.whenTrue)
      const falseBranch = recurse(node.whenFalse)
      const trueHtml = node.slotId ? addCondAttrToTemplate(trueBranch, node.slotId) : trueBranch
      const falseHtml = node.slotId ? addCondAttrToTemplate(falseBranch, node.slotId) : falseBranch
      return interp(conditionalMarkup(wrapExpr(node.condition), trueHtml, falseHtml))
    }

    case 'fragment':
      return node.children.map(recurse).join('')

    case 'component': {
      // Portal is a pass-through — render children directly
      if (node.name === 'Portal') {
        return node.children.map(recurse).join('')
      }
      // Emit a placeholder that will be replaced with createComponent() at runtime
      return componentPlaceholderMarkup(node.slotId || node.name)
    }

    case 'loop': {
      // Inner loops: generate inline .map().join('') with placeholders for components
      // Forward loopParams so inner loop param expressions get wrapped as signal accessors.
      // Inside the row, a name the row rebinds is no longer an enclosing
      // loop's binding (#3394).
      const rowLoopParams = specsInsideRow(loopParams, node)
      const innerRecurse = (n: IRNode): string => irToPlaceholderTemplate(n, restSpreadNames, loopDepth + 1, rowLoopParams)
      const childTemplate = node.children.map(innerRecurse).join('')
      const indexParam = node.index ? `, ${node.index}` : ''
      // Apply sort / filter chain (#1448 Tier B) — same shape as the
      // `irToHtmlTemplate` loop case above.
      const rawChainedArray = applyLoopChain(node)
      const { array: iterArray, callbackParam } = applyIterationShape(node, rawChainedArray, indexParam)
      const wrappedArray = wrapExpr(iterArray)
      const iterMethod = node.method ?? 'map'
      let mapExpr: string
      if (node.flatMapCallback) {
        const body = renderPreamble(node.flatMapCallback, {
          // Leaf `key` → `data-key` — see the irToHtmlTemplate site above.
          renderLeaf: (ir) => irToPlaceholderTemplate(leafKeyAsDataKeyAttr(ir), restSpreadNames, loopDepth + 1, rowLoopParams),
        })
        mapExpr = interp(mappedRowsMarkup(wrappedArray, 'flatMap', node.flatMapCallback.params, body))
      } else if (node.preamble) {
        // Stage 3 / D4 — render JSX leaves in an arbitrary array-builder preamble.
        const preamble = renderPreamble(node.preamble, { textVariant: 'client', renderLeaf: (ir) => irToPlaceholderTemplate(ir, restSpreadNames, loopDepth + 1, rowLoopParams) })
        mapExpr = interp(mappedRowsMarkup(wrappedArray, iterMethod, callbackParam, `{ ${preamble} return \`${childTemplate}\` }`))
      } else {
        mapExpr = interp(mappedRowsMarkup(wrappedArray, iterMethod, callbackParam, `\`${childTemplate}\``))
      }
      return `<!--${loopStartMarker(node.markerId)}-->${mapExpr}<!--${loopEndMarker(node.markerId)}-->`
    }

    case 'if-statement':
      return ''

    case 'provider':
    case 'async':
      return node.children.map(recurse).join('')

    case 'slot':
      return ''

    default:
      return assertNever(node)
  }
}

/**
 * Convert IR children into a JavaScript expression string for createComponent.
 * Produces expressions suitable for use in `get children() { return <expr> }`.
 *
 * - IRComponent → createComponent('Name', { get prop() {...}, get children() {...} })
 * - IRExpression → the expression directly
 * - IRText → JSON string literal
 * - IRElement → template literal via irToHtmlTemplate()
 * - IRFragment → recurse into children
 * - IRConditional → ternary expression
 * - Single child → single expression; multiple → array literal
 */
export function irChildrenToJsExpr(children: IRNode[], brandMarkup = false): string {
  // Flatten fragments and filter empty text nodes
  const exprs = children.flatMap(c => irNodeToJsExprs(c, brandMarkup)).filter(Boolean)
  if (exprs.length === 0) return "''"
  if (exprs.length === 1) return exprs[0]
  return `[${exprs.join(', ')}]`
}

/**
 * Build the getter-body expression for a `jsx-children` prop value —
 * `collect-elements.ts`'s `buildComponentPropsExpr` and this file's
 * `irNodeToJsExprs` 'component' case both hand a child component this exact
 * value through `get <propName>() { return <expr> }`. The ONE place that
 * decides whether (and how) to brand it with `bfMarkup()` (#2651, #2702).
 *
 * `children` itself is never branded — its consumer is a bare
 * `{children}` passthrough interpolation with no unwrap call, so a branded
 * object there would stringify to `[object Object]`.
 *
 * Otherwise, brand every `'element'` LEAF (`irNodeToJsExprs(..., true)`),
 * not the whole assembled value: `escapeTextOrNode`/`escapeTextOrMarkup`
 * (`@barefootjs/client/runtime`) unwrap a `bfMarkup()`-branded STRING, so a
 * lone element (`header={<strong/>}`), a fragment wrapping one (`header={<>
 * <strong/></>}`), and a conditional/nested-conditional between elements
 * (`header={<>{cond ? <a/> : <b/>}</>}`, #2702) all reduce, after flattening,
 * to exactly ONE branded expression — brand-at-the-leaf makes this sound
 * even when a branch is plain text or an arbitrary expression
 * (`cond ? <a/> : label()`): `irNodeToJsExprs`'s 'text'/'expression' cases
 * never brand, so `label()` still reaches `escapeTextOrNode` unescaped-HTML-free
 * and gets escaped normally, while the `<a/>` branch is trusted.
 *
 * A multi-child fragment (`header={<>text<strong/></>}`) flattens to MORE
 * than one expression — an array, per `irChildrenToJsExpr`'s own contract —
 * and neither runtime unwrapper has an array contract, so that shape stays
 * exactly as it rendered before this function existed: unbranded, via the
 * plain (unbranded) `irChildrenToJsExpr` call below. This is a pre-existing,
 * separate gap (tracked apart from #2702), not something this function
 * silently "fixes" by guessing at a new consumer contract.
 */
export function jsxChildrenPropGetterExpr(children: IRNode[], propName: string): string {
  if (propName === 'children') return irChildrenToJsExpr(children)
  const brandedExprs = children.flatMap(c => irNodeToJsExprs(c, true)).filter(Boolean)
  return brandedExprs.length === 1 ? brandedExprs[0] : irChildrenToJsExpr(children)
}

function irNodeToJsExprs(node: IRNode, brandMarkup = false): string[] {
  switch (node.type) {
    case 'component': {
      const propsEntries: string[] = node.props
        .filter(p => p.name !== 'key' && p.name !== '...' && !p.name.startsWith('...'))
        .map(p => {
          if (isEventHandlerName(p.name)) {
            return `${quotePropName(p.name)}: ${attrValueToString(p.value) ?? 'undefined'}`
          }
          switch (p.value.kind) {
            case 'jsx-children': {
              // Brand (#2651/#2702) via the shared door — see
              // `jsxChildrenPropGetterExpr`'s docstring.
              const jsxExpr = jsxChildrenPropGetterExpr(p.value.children, p.name)
              return `get ${quotePropName(p.name)}() { return ${jsxExpr} }`
            }
            case 'literal':
              return `get ${quotePropName(p.name)}() { return ${codeSafeStringLiteral(p.value.value)} }`
            case 'boolean-shorthand':
            case 'boolean-attr':
              return `get ${quotePropName(p.name)}() { return true }`
            case 'expression':
            case 'template':
            case 'spread':
              return `get ${quotePropName(p.name)}() { return ${attrValueToString(p.value) ?? 'undefined'} }`
          }
        })

      if (node.children.length > 0) {
        const childrenExpr = irChildrenToJsExpr(node.children)
        propsEntries.push(`get children() { return ${childrenExpr} }`)
      }

      const propsExpr = propsEntries.length > 0 ? `{ ${propsEntries.join(', ')} }` : '{}'
      // A slotted child gets the same slot identity SSR stamps on it
      // (`bf-h` = the authoring component, `bf-m` = its slot), so a
      // client-built tree matches the server's and a lookup of content
      // forwarded through it can tell it is a receiver (#3695). A loop row
      // root never takes a slot (`createComponent`'s own contract).
      const slotArg = node.slotId && !node.loopItemRoot
        ? `, undefined, { parent: __scopeId, mount: '${node.slotId}' }`
        : ''
      return [`createComponent('${nameForRegistryRef(node.name)}', ${propsExpr}${slotArg})`]
    }

    case 'expression':
      if (node.expr === 'null' || node.expr === 'undefined') return []
      return [node.expr]

    case 'text':
      if (!node.value.trim()) return []
      return [codeSafeStringLiteral(node.value)]

    case 'element': {
      const html = `\`${irToHtmlTemplate(node)}\``
      return [brandMarkup ? `bfMarkup(${html})` : html]
    }

    case 'fragment':
      return node.children.flatMap(c => irNodeToJsExprs(c, brandMarkup))

    case 'conditional':
      return [`${node.condition} ? ${irChildrenToJsExpr([node.whenTrue], brandMarkup)} : ${irChildrenToJsExpr([node.whenFalse], brandMarkup)}`]

    // The kinds below previously fell through to `default: return []` and so
    // were silently dropped when used as a component child. The explicit
    // cases preserve that behaviour but make the exhaustiveness check
    // visible: any new IRNode kind added to the union will now be a
    // compile error here rather than disappearing at runtime (#1252).
    //
    // The historical drop is *not* obviously correct for `provider`,
    // `async`, `if-statement`, or `loop` appearing as a component child;
    // tracking those is a follow-up — this PR only locks in the schema
    // exhaustiveness, not behaviour fixes.
    case 'loop':
    case 'slot':
    case 'if-statement':
    case 'provider':
    case 'async':
      return []

    default:
      return assertNever(node)
  }
}

/**
 * Add bf-c attribute to the first element in an HTML template string.
 * This ensures cond() can find the element for subsequent swaps.
 */
export function addCondAttrToTemplate(html: string, condId: string, clientOnly = false): string {
  // A `/* @client */` conditional has no server element to adopt: the server
  // emitted its marker pair only, so every arm mounts between the markers,
  // whatever its shape (#3921).
  if (!clientOnly && /^<\w+/.test(html) && isSingleRootElement(html)) {
    return html.replace(/^(<\w+)(\s|>)/, `$1 bf-c="${condId}"$2`)
  }
  // Text, fragments (multiple sibling elements), or comments use comment markers
  return `<!--bf-cond-start:${condId}-->${html}<!--bf-cond-end:${condId}-->`
}

function* templateHtmlTags(html: string): Generator<{ raw: string; end: number }> {
  let cursor = 0
  let noCommentEnd = false
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor)
    if (start < 0) break
    cursor = start + 1
    if (html.startsWith('<!--', start) && !noCommentEnd) {
      const commentEnd = html.indexOf('-->', start + 4)
      if (commentEnd >= 0) {
        cursor = commentEnd + 3
        continue
      }
      // A failed search covers the entire remaining suffix, not just this opener.
      noCommentEnd = true
    }
    const nameStart = html[start + 1] === '/' ? start + 2 : start + 1
    if (nameStart >= html.length || /[\s/>]/.test(html[nameStart])) continue
    const end = html.indexOf('>', nameStart + 1)
    if (end < 0) break
    cursor = end + 1
    const raw = html.slice(start, cursor)
    if (raw.startsWith('<!--')) continue
    yield { raw, end: cursor }
  }
}

/**
 * Check if HTML string has a single root element (not multiple siblings).
 *
 * Walks top-level tags tracking nesting depth rather than checking only
 * "does the string end with a closing tag of the root's tag name" — that
 * lexical shortcut matches `<div id="before">before</div><div id="after">after</div>`
 * (two sibling `<div>`s) as a false single root, because the STRING happens
 * to end in `</div>`, the same tag name the root opened with, even though
 * that closing tag belongs to the second, unrelated div (#2960). A
 * multi-root branch wrongly classified here gets `bf-c="<id>"` stamped
 * onto only its first element instead of being comment-wrapped, and
 * `insert()`'s runtime then drops every sibling but the first on a branch
 * swap (`updateElementConditional`'s `fragment.firstChild`).
 */
function isSingleRootElement(html: string): boolean {
  const trimmed = html.trim()
  // Same gate as before this fix: only a tag name matching `\w+`,
  // followed immediately by whitespace or `>`, is recognized here — that
  // is exactly the shape `addCondAttrToTemplate`'s splice regex
  // (`html.replace(/^(<\w+)(\s|>)/, ...)`) can stamp `bf-c` onto. A root
  // this gate doesn't recognize (a self-closing tag's own `/`, a
  // hyphenated custom-element tag) falls through to `false`
  // (comment-wrap) unchanged from before — widening this gate without
  // also teaching the splice regex the same shapes would silently drop
  // BOTH the `bf-c` stamp and the comment-wrap fallback for those roots.
  const match = trimmed.match(/^<(\w+)[\s>]/)
  if (!match) return false
  let depth = 0
  for (const { raw, end } of templateHtmlTags(trimmed)) {
    if (raw.endsWith('/>')) {
      if (depth === 0) return end === trimmed.length
      continue
    }
    depth += raw.startsWith('</') ? -1 : 1
    if (depth === 0) return end === trimmed.length
  }
  return false
}

/**
 * Options for template generation functions (irToComponentTemplate, generateCsrTemplate).
 * Consolidates parameters to prevent argument-passing bugs during recursion.
 */
export interface TemplateOptions {
  inlinableConstants?: Map<string, string>
  restSpreadNames?: ReadonlySet<string>
  propsObjectName?: string | null
  /**
   * The rest-bag binding's source name (`ctx.restPropsName` — `'rest'` in
   * `{ children, ...rest }`), threaded alongside `propsObjectName` into
   * `rewritePropsObjectRef` so a component that reads the rest binding
   * directly in its own body (`{rest.header}`, not just spread onto an
   * element via `applyRestAttrs`) resolves to `_p` here too (#2806).
   * Not folded into `restSpreadNames`: that set is spread-filter
   * membership keyed by raw expression text (`isFilteredSpread`,
   * `collect-elements.ts`'s exclude-key resolution) and must keep seeing
   * the untouched name; this field is the separate "identifier to rewrite"
   * input `rewritePropsObjectRef` already accepts for the init body
   * (`generate-init.ts`) — the four template builders below were the only
   * callers still passing `null` for it.
   */
  restPropsName?: string | null
  /**
   * Names that exist only in the init-body scope (or were demoted to unsafe
   * during chained-ref resolution). The CSR template runs at module scope
   * via `render()` / `renderChild()`, so any expression that reaches one
   * of these names would `ReferenceError` at template-call time (#1128).
   *
   * Substitution policy: `transformExpr` returns `UNSAFE_TEMPLATE_EXPR`
   * (the literal token `'undefined'`) whenever the resulting expression
   * still references one of these names. The init function's
   * `createEffect` / `initChild` bindings populate the real value once
   * init runs. Per-context guards (loop array, text expression, child
   * prop) test `transformExprOrUnsafe`'s `null` instead and translate it
   * into something safe for that AST position.
   */
  unsafeLocalNames?: Set<string>
  /**
   * The source file's `__bf_` spellings (`IRMetadata.generatedNameSpellings`),
   * which a generated parameter avoids.
   */
  reservedNames?: ReadonlySet<string>
  /**
   * Signal+memo substitution env for the CSR template path. Built once
   * per component from `ClientJsContext` (signal initial values + memo
   * bodies, with the `propsObjectName.X → _p.X` props normalization
   * baked in). Constants flow through `inlinableConstants` separately
   * since their `ctx.csrInlinable` entry is already chain-closed by
   * `compute-inlinability` (#1277).
   */
  csrEnv?: CsrEnv
  loopDepth?: number
  /**
   * `BindingScope` for the ENCLOSING loops' callback bindings (item /
   * index / destructured names / preamble locals), threaded through the
   * recursion one `enterLoopRow` per nesting level (#2482 Stage 1b —
   * migrated from the ad-hoc flat loop-bound-names `ReadonlySet<string>`
   * this field replaces). Inside a loop body, `csrSubstitute` receives each
   * expression in isolation — no enclosing arrow text — so its own
   * bound-name tracking can't see the loop binding; the `loop` case
   * instead filters these names out of the child recursion's `csrEnv`
   * (via `scope.boundNames()`, the SHADOW-GUARD query — see
   * `BindingScope.valueBoundNames`'s doc comment for why this must stay
   * the all-sources query, not the value-only one), so an inlinable
   * const / signal / memo whose name is shadowed by a loop-row binding —
   * including a `.map()` callback preamble local (#2447) — never
   * substitutes at the shadowed occurrence. Scope-accurate per nesting
   * level (the CURRENT level's own `transformExpr` — e.g. the loop's
   * array-source expression — keeps the unfiltered env). `undefined` at
   * the top of the recursion means "no enclosing loop" (treated as
   * `BindingScope.EMPTY`).
   */
  scope?: BindingScope
  /** Emit `bf-s` placeholder on scoped elements inside a jsx-children prop (#1320). */
  inHoistedChildren?: boolean
  /**
   * Slot ids of direct child components whose render must be DEFERRED to
   * init because at least one forwarded (non-`/* @client *\/`) prop value
   * references an init-scope-only / non-inlinable local — the module-scope
   * template lambda can't supply it, so eagerly calling `renderChild` with
   * the prop dropped would make the child template read `undefined`.
   *
   * For these slots the CSR `component` case emits a `data-bf-ph`
   * placeholder instead of `renderChild(...)`; the parent init replaces it
   * via `upsertChild` (→ `createComponent` with the complete getter props).
   * Computed up front by `computeDeferredChildSlots` so the init phase and
   * the template phase agree on which children defer (dropped-prop fix).
   */
  deferredChildSlots?: ReadonlySet<string>
  /**
   * Slot ids of top-level, non-conditional dynamic expressions
   * (`ctx.dynamicElements`, populated by `collectElements` — the exact set
   * `emit-reactive.ts`'s `emitDynamicTextUpdates` claims `kind: 'markup'`
   * for on the REACTIVE side, #2651). When a text-marker expression's
   * `slotId` is a member, `spliceChildValue`'s door (`safe-html.ts`) emits
   * `escapeTextOrMarkup` instead of `escapeText` so a `bfMarkup()`-branded prop value (a JSX
   * element passed at a non-`children` component prop position) reaches
   * the initial-render template raw, matching what the reactive writer
   * already does via `escapeTextOrNode`. Computed once per component from
   * `ctx.dynamicElements` by `irToComponentTemplate` / `generateCsrTemplate`
   * — never re-derived here.
   */
  markupSlotIds?: ReadonlySet<string>
  /**
   * The consts this template evaluation binds once (#4021,
   * `template-const-bindings.ts`): the env substitutes each with its
   * parameter, and every emitted expression records the parameters it reads
   * here, so the top of the recursion wraps the body in only those.
   */
  constBindings?: TemplateConstBindings
  /**
   * The static template path's constant env, when the top of the recursion
   * built it (with `constBindings`' parameters in place of bound consts).
   * Absent: built from `inlinableConstants`.
   */
  constantEnv?: CsrEnv | null
  /**
   * The template's row-key parameter when the component renders the caller's
   * row key itself (`keyRelayParam`, utils.ts, #4054): each element carrying
   * a valueless `keyAttr` emits the key from it.
   */
  keyRelayParam?: string | null
}

/**
 * The row-key relay a `keyRelay` template renders on an element carrying a
 * valueless `IRElement.keyAttr` (#4054), or null when this element renders
 * none. Same condition as Hono's `__dataKey !== undefined` relay.
 */
function keyRelayTemplateAttr(node: IRElement, opts: TemplateOptions): string | null {
  const param = opts.keyRelayParam
  if (!param || !node.keyAttr || node.keyAttr.value !== undefined) return null
  return `\${${param} !== undefined ? '${node.keyAttr.name}="' + ${escapeAttrValueExpr(param)} + '"' : ''}`
}

/**
 * The component-template attributes an element gets after its own: the
 * hoisted-children scope placeholder (#1320) and the row-key relay (#4054).
 */
function scopeAndKeyRelayAttrs(node: IRElement, opts: TemplateOptions): string[] {
  const parts: string[] = []
  const hoistedScopeAttr = maybeHoistedScopeAttr(!!opts.inHoistedChildren, node)
  if (hoistedScopeAttr) parts.push(hoistedScopeAttr)
  const keyRelayAttr = keyRelayTemplateAttr(node, opts)
  if (keyRelayAttr) parts.push(keyRelayAttr)
  return parts
}

/**
 * Generate HTML template for registerTemplate().
 * Used for client-side component creation via createComponent().
 *
 * This is similar to irToHtmlTemplate but:
 * - Expressions are transformed to use the template function's props parameter
 * - Local constant references are inlined with their resolved values (#343)
 * - bf markers ARE included so client code can find elements
 */
export function irToComponentTemplate(
  node: IRNode,
  inlinableConstants?: Map<string, string>,
  restSpreadNames?: ReadonlySet<string>,
  propsObjectName?: string | null,
  markupSlotIds?: ReadonlySet<string>,
  restPropsName?: string | null,
  bindingPlan?: TemplateBindingPlan,
  unsafeLocalNames?: ReadonlySet<string>,
): string {
  const opts: TemplateOptions = { inlinableConstants, restSpreadNames, propsObjectName, loopDepth: -1, markupSlotIds, restPropsName, keyRelayParam: keyRelayParam(node, bindingPlan?.reserved) }
  const constantEnv = inlinableConstantEnv(inlinableConstants)
  // A bound parameter prop's value is evaluated as a top-level template
  // expression (#3980), with the constants read as at any other read (a
  // bound one through its parameter); a value still naming a binding only
  // init declares cannot run here.
  const propValue = (env: CsrEnv) => (value: string): TemplateValue | null => {
    const result = staticTemplateExpr(value, env, opts)
    return unsafeLocalNames && setIntersects(result.freeIdentifiers, unsafeLocalNames) ? null : result
  }
  if (!constantEnv || !bindingPlan || bindingPlan.names.size === 0) {
    const bindings = bindingPlan ? propOnlyBindings(bindingPlan) : undefined
    // With a prop to bind, every expression goes through the substitution
    // walk (an empty one when no constant is inlined), whose free identifiers
    // record the parameters it reads.
    const env = constantEnv ?? (bindings ? EMPTY_CONSTANT_ENV : null)
    const html = irToComponentTemplateWithOpts(node, { ...opts, constantEnv: env, constBindings: bindings })
    return wrapTemplateBindings(html, bindingPlan, bindings, propValue(env ?? EMPTY_CONSTANT_ENV))
  }
  // A read of a fresh-per-evaluation const sees the one value the template
  // evaluation binds (#4021); the value is what a top-level read splices.
  const { env, bindings } = bindTemplateConsts(constantEnv, bindingPlan, (name) =>
    staticTemplateExpr(name, constantEnv, opts).text)
  const html = irToComponentTemplateWithOpts(node, { ...opts, constantEnv: env, constBindings: bindings })
  return wrapTemplateBindings(html, bindingPlan, bindings, propValue(env))
}

/** A substitution environment that inlines nothing, for its free-identifier walk. */
const EMPTY_CONSTANT_ENV: CsrEnv = { substitutions: new Map(), propsObjectName: null }

/**
 * The `csrSubstitute` environment that inlines each template constant by
 * name (#3535), or null when there is none to inline.
 */
function inlinableConstantEnv(inlinableConstants: ReadonlyMap<string, string> | undefined): CsrEnv | null {
  if (!inlinableConstants || inlinableConstants.size === 0) return null
  const substitutions = new Map<string, CsrSubstitution>()
  for (const [name, value] of inlinableConstants) {
    substitutions.set(name, { kind: 'identifier', replacement: value, freeIdentifiers: new Set() })
  }
  return { substitutions, propsObjectName: null }
}

/**
 * A template expression in the static template path: each constant inlined
 * (#343, #3535) and source-level props access normalized. Returns the text
 * and the free identifiers of the substituted form (empty when nothing was
 * substituted).
 */
function staticTemplateExpr(
  source: JsSourceText,
  constantEnv: CsrEnv | null,
  opts: TemplateOptions,
): { text: string; freeIdentifiers: ReadonlySet<string> } {
  const { propsObjectName, restPropsName } = opts
  // Inline constant references with their resolved values (#343), on the
  // expression tree: a constant's name inside a string or template
  // literal, a member name, or a binding that shadows it is never
  // replaced, and a shorthand `{ size }` expands to `size: (value)`
  // (#3535).
  const substituted = constantEnv ? csrSubstitute(source, constantEnv, opts.scope) : null
  const restored = substituted ? substituted.rewritten : source

  // Normalize source-level props object access (e.g., props.xxx → _p.xxx),
  // also on the tree: a parenthesised receiver — `(props).label`, produced
  // by the constant inlining just above when the inlined value is itself
  // `props` (a local alias of the whole props object) — resolves too.
  //
  // The gate stays keyed on `propsObjectName` for the destructured-prop
  // case (unconditionally rewriting here would also change static-path
  // output for components with neither a props object nor a rest binding
  // — a separate alignment, not this fix) but widens to fire when only
  // a rest binding exists (`{ children, ...rest }` with no whole-props
  // param), so `rest.header` resolves to `_p.header` here the same way
  // it already does in the init body (`generate-init.ts`, #2723) instead
  // of reaching the template as a bare, undeclared `rest` (#2806).
  const text = (propsObjectName && propsObjectName !== PROPS_PARAM) || restPropsName
    ? rewritePropsObjectRef(restored, propsObjectName ?? null, restPropsName ?? null, { enclosingScope: opts.scope })
    : restored
  return { text, freeIdentifiers: substituted?.freeIdentifiers ?? new Set() }
}

/** The static path's constant env: the one the top of the recursion built, else one from `inlinableConstants`. */
function staticConstantEnv(opts: TemplateOptions): CsrEnv | null {
  return opts.constantEnv !== undefined ? opts.constantEnv : inlinableConstantEnv(opts.inlinableConstants)
}

function irToComponentTemplateWithOpts(node: IRNode, opts: TemplateOptions): string {
  const { restSpreadNames, loopDepth = 0 } = opts
  const constantEnv = staticConstantEnv(opts)
  // `recurse` preserves `inHoistedChildren` for structural pass-through
  // (fragment / conditional); `childrenRecurse` clears it so element
  // descendants don't re-emit the placeholder. (#1320)
  const recurse = (n: IRNode): string => irToComponentTemplateWithOpts(n, opts)
  const childrenRecurse = (n: IRNode): string => irToComponentTemplateWithOpts(n, { ...opts, inHoistedChildren: false })
  // Transform expression for client JS template.
  // Bare prop name prefixing (org → _p.org) is handled by templateExpr
  // from Phase 1 AST rewrite. Only constant inlining and props object
  // normalization are done here. (#807)
  const transformExpr = (expr: JsSourceText, templateExpr?: JsSourceText): string => {
    const { text, freeIdentifiers } = staticTemplateExpr(templateExpr ?? expr, constantEnv, opts)
    noteBindingReads(freeIdentifiers, opts.constBindings)
    return text
  }

  switch (node.type) {
    case 'element': {
      // When a `{...spread}` shares an element with other non-`key` user
      // attrs, source-order inline emission inverts JSX rightmost-wins on
      // collision (browser HTML parsing keeps the FIRST duplicate). Merge
      // via `spreadAttrs({...source-order...})` so JS object-literal
      // evaluation resolves the collision before serialization. (#1244)
      //
      // Reuses the shared `shouldUseSpreadAttrsMerge` / `isMergeableAttr` /
      // `buildSpreadAttrsMergeCall` helpers so the merge contract has one
      // source of truth across all three CSR-side emit paths. Per-path
      // wiring this path injects:
      //   - `clientOnly` skip (SSR template defers `/* @client */` attrs
      //     to hydrate's `reactiveAttrs`).
      //   - `templateExpr ?? expr` rest-prop detector — the SSR-side
      //     rest-name set is keyed by the template-form expression.
      //   - `transformExpr` (constant inlining + props-object rewrite)
      //     and `useTemplate: true` for template literal AttrValues.
      // `key` stays inline below (outer loops skip it entirely; inner
      // loops emit `data-key-N` unconditionally per the reconciliation
      // contract).
      const mergeCtx: MergeContext = {
        isFilteredSpread: (v) => isCallerBagSpread(v, restSpreadNames, loopDepth, v.templateExpr ?? v.expr),
        honorClientOnly: true,
      }
      const useMerge = shouldUseSpreadAttrsMerge(node.attrs, mergeCtx)
      const firstMergeableIdx = useMerge
        ? node.attrs.findIndex(a => isMergeableAttr(a, mergeCtx))
        : -1
      const mergeCall = useMerge
        ? buildSpreadAttrsMergeCall({
            attrs: node.attrs.filter(a => isMergeableAttr(a, mergeCtx)),
            spreadExprFor: (v) => spreadSourceExpr(v, loopDepth, () => transformExpr(v.expr, v.templateExpr)),
            expressionExprFor: (v) => transformExpr(v.expr, v.templateExpr),
            templateExprFor: (v) => transformExpr(attrValueToString(v, { useTemplate: true }) ?? ''),
          })
        : null

      const attrParts = node.attrs
        .map((a, idx) => {
          // `/* @client */` defers the attribute to hydrate via
          // `reactiveAttrs`. Skip from the SSR template so init's
          // createEffect is the sole authority on the attribute.
          if (a.clientOnly) return ''
          const v = a.value
          if (useMerge && isMergeableAttr(a, mergeCtx)) {
            // Only the first mergeable attr emits the merge call.
            return idx === firstMergeableIdx ? mergeCall! : ''
          }
          if (v.kind === 'spread') {
            if (mergeCtx.isFilteredSpread(v)) return ''
            return `\${spreadAttrs(${spreadSourceExpr(v, loopDepth, () => transformExpr(v.expr, v.templateExpr))})}`
          }
          // Skip key for outer loop elements (reconcileTemplates sets data-key at runtime).
          // But render data-key-N for inner loop elements (needed for event delegation).
          if (a.name === 'key') {
            if (loopDepth === 0) return ''  // outer loop: skip (runtime handles it)
            const keyName = keyAttrName(loopDepth)
            switch (v.kind) {
              case 'expression':
                return templateAttrExpr(keyName, transformExpr(v.expr, v.templateExpr), v.presenceOrUndefined)
              case 'template': {
                const tmplStr = attrValueToString(v, { useTemplate: true }) ?? ''
                return templateAttrExpr(keyName, transformExpr(tmplStr))
              }
              case 'literal':
                return `${keyName}="${escapeStaticTemplateHtml(v.value)}"`
              default:
                return ''
            }
          }
          const attrName = toHtmlAttrName(a.name)
          switch (v.kind) {
            case 'boolean-attr':
              return attrName
            case 'literal':
              return `${attrName}="${escapeStaticTemplateHtml(v.value)}"`
            case 'expression':
              return templateAttrExpr(attrName, transformExpr(v.expr, v.templateExpr), v.presenceOrUndefined)
            case 'template': {
              const tmplStr = attrValueToString(v, { useTemplate: true }) ?? ''
              return templateAttrExpr(attrName, transformExpr(tmplStr))
            }
            case 'boolean-shorthand':
            case 'jsx-children':
              return ''
          }
        })
        .filter(Boolean)

      attrParts.push(...scopeAndKeyRelayAttrs(node, opts))

      if (node.slotId) {
        attrParts.push(`bf="${node.slotId}"`)
      }

      const attrs = attrParts.join(' ')
      const children = dangerouslyHtmlChildren(node.attrs, v => transformExpr(v.expr, v.templateExpr))
        ?? rawTextTemplateContent(node, e => transformExpr(e.expr, e.templateExpr))
        ?? node.children.map(childrenRecurse).join('')

      if (children || !VOID_ELEMENTS.has(node.tag)) {
        return `<${node.tag}${attrs ? ' ' + attrs : ''}>${children}</${node.tag}>`
      }
      return `<${node.tag}${attrs ? ' ' + attrs : ''} />`
    }

    case 'text':
      return staticTextTemplateHtml(node)

    case 'expression': {
      if (node.expr === 'null' || node.expr === 'undefined') return ''
      // `/* @client */` defers the expression to hydrate — init's
      // clientOnlyElements effect owns the value (#2645). Mirror
      // `generateCsrTemplateWithOpts`'s identical branch byte-for-byte:
      // empty marker pair for SSR parity, or nothing at all when the
      // elision pass dropped the markers (`markerless` — the claim plan
      // resolves via `elidedPath`, slot unification Step B). Without this,
      // this builder inlined the (possibly lowered) expression value
      // directly into the static template, breaking SSR/CSR byte parity —
      // SSR renders the region empty, this builder rendered it populated.
      if (node.clientOnly && node.slotId) {
        if (node.markerless) return ''
        return `<!--bf:${node.slotId}--><!--/-->`
      }
      const hole = interp(spliceChildValue(node, transformExpr(node.expr, node.templateExpr), { markupSlotIds: opts.markupSlotIds }))
      return node.slotId ? `<!--bf:${node.slotId}-->${hole}<!--/-->` : hole
    }

    case 'conditional': {
      // A client-only conditional (auto-deferred brand read or manual
      // `/* @client */`) is owned by init's `insert()`, not the module-scope
      // template lambda. Match the SSR adapter: emit empty cond markers so
      // the client-render path (`createComponent`) produces the same DOM SSR
      // does, instead of evaluating an init-scope condition here (#1645).
      if (node.clientOnly && node.slotId) {
        return `<!--bf-cond-start:${node.slotId}--><!--bf-cond-end:${node.slotId}-->`
      }
      const trueBranch = recurse(node.whenTrue)
      const falseBranch = recurse(node.whenFalse)
      const trueHtml = node.slotId ? addCondAttrToTemplate(trueBranch, node.slotId) : trueBranch
      const falseHtml = node.slotId ? addCondAttrToTemplate(falseBranch, node.slotId) : falseBranch
      return interp(conditionalMarkup(transformExpr(node.condition, node.templateCondition), trueHtml, falseHtml))
    }

    case 'fragment':
      return node.children.map(recurse).join('')

    case 'component': {
      if (node.name === 'Portal') {
        return node.children.map(recurse).join('')
      }

      // Use renderChild() to render child component's template at runtime (#435)
      const propsEntries = node.props
        .filter(keepsTemplateComponentProp)
        // `ref` joins the `on*` handlers here: a function prop cannot run
        // during module-scope string rendering, and a ref closing over an
        // init-scope setter would leak it into the template (#2468). The
        // init path re-applies refs once real DOM exists.
        .filter(p => p.name !== 'ref' && !(isEventHandlerName(p.name)))
        .map(p => {
          // `/* @client */` defers the prop to hydrate via initChild.
          if (p.clientOnly) return null
          const restBagEntry = restBagTemplateEntry(p)
          if (restBagEntry !== null) return restBagEntry
          switch (p.value.kind) {
            case 'jsx-children': {
              const hoistedRecurse = (n: IRNode): string => irToComponentTemplateWithOpts(n, { ...opts, inHoistedChildren: true })
              const childHtml = p.value.children.map(c => hoistedRecurse(c)).join('')
              // Brand the assembled HTML (#2651), except an explicit
              // `children={<jsx/>}` prop — see the identical
              // `irToHtmlTemplate` case above for both arguments.
              return p.name === 'children'
                ? `${quotePropName(p.name)}: \`${childHtml}\``
                : `${quotePropName(p.name)}: bfMarkup(\`${childHtml}\`)`
            }
            case 'literal':
              return `${quotePropName(p.name)}: ${codeSafeStringLiteral(p.value.value)}`
            case 'boolean-shorthand':
            case 'boolean-attr':
              return `${quotePropName(p.name)}: true`
            case 'expression':
              return `${quotePropName(p.name)}: ${transformExpr(p.value.expr, p.value.templateExpr)}`
            case 'spread':
              return templatePropEntry(p, transformExpr(p.value.expr, p.value.templateExpr))
            case 'template': {
              const valueStr = attrValueToString(p.value, { useTemplate: true })!
              return `${quotePropName(p.name)}: ${transformExpr(valueStr)}`
            }
          }
        })
        .filter((entry): entry is string => entry !== null)
      const childrenEntry = childrenPropEntry(node.children, recurse)
      if (childrenEntry) propsEntries.push(childrenEntry)
      const propsExpr = propsEntries.length > 0 ? `{${propsEntries.join(', ')}}` : '{}'
      const keyProp = node.props.find(p => p.name === 'key')
      const keyArg = keyProp ? `, ${transformKeyValue(keyProp.value, transformExpr)}` : ''
      return interp(renderChildCall(nameForRegistryRef(node.name), propsExpr, keyArg))
    }

    case 'loop': {
      const innerOpts = { ...opts, loopDepth: loopDepth + 1 }
      const innerRecurse = (n: IRNode): string => irToComponentTemplateWithOpts(n, innerOpts)
      return node.children.map(innerRecurse).join('')
    }

    case 'if-statement': {
      // Lower a component-level multi-return body to a ternary chain
      // (#1401). Previously this case returned `''`, which produced an
      // empty `template:` field — consumers resolving the component via
      // `createComponent(name, props)` then hit the "Template not found"
      // runtime warning and a placeholder rendered. The CSR template
      // path (`generateCsrTemplate`) already handles this shape the
      // same way; mirror it here so the static-template path agrees
      // with the conditional-template path.
      const consequent = recurse(node.consequent)
      const alternate = node.alternate ? recurse(node.alternate) : ''
      return interp(conditionalMarkup(transformExpr(node.condition, node.templateCondition), consequent, alternate))
    }

    case 'provider':
    case 'async':
      return node.children.map(recurse).join('')

    case 'slot':
      return ''

    default:
      return assertNever(node)
  }
}

/**
 * Check if a component can have a simple static template generated.
 * Returns false if the component has:
 * - Loops (which use dynamic signal arrays)
 * - Child components (which can't be fully represented in templates)
 * - A free reference that the module-scope template lambda cannot reach:
 *   a signal getter or memo (`todos().length`, `label + count()`), or a local
 *   variable not available at module scope (#343)
 *
 * Components that fail this check should not have registerTemplate() generated
 * as the template would reference undefined variables at module scope.
 *
 * The decision reads only the IR's free identifiers (`origin.freeRefs` for
 * expressions and conditions, `freeIdentifiers` for attributes), never the
 * expression text, so it does not depend on operand order (#3509).
 *
 * @param node - IR node to check
 * @param reactiveGetterNames - Signal getter and memo names (not callable in the template lambda)
 * @param inlinableConstants - Constants that can be substituted with their values
 * @param unsafeLocalNames - Local names that cannot be used in module-scope templates
 */
export function canGenerateStaticTemplate(
  node: IRNode,
  reactiveGetterNames: ReadonlySet<string>,
  inlinableConstants?: Map<string, string>,
  unsafeLocalNames?: Set<string>
): boolean {
  const recurse = (child: IRNode): boolean =>
    canGenerateStaticTemplate(child, reactiveGetterNames, inlinableConstants, unsafeLocalNames)
  const hasUnreachableRef = (freeIds: ReadonlySet<string> | undefined): boolean =>
    setIntersects(freeIds, reactiveGetterNames) || setIntersects(freeIds, unsafeLocalNames)

  switch (node.type) {
    case 'loop':
      return false

    case 'component':
      return false

    case 'expression':
      return !hasUnreachableRef(freeIdsFromRefs(node.origin?.freeRefs))

    case 'element':
      for (const attr of node.attrs) {
        // Only `expression` / `template` / `spread` carry runtime references
        // worth probing. A spread (`{...rest}`) of a computed local is handled
        // by spreadAttrs() at runtime, so the same reachability check applies.
        const probes = attr.name === '...' || attr.value.kind === 'expression' ||
          attr.value.kind === 'template' || attr.value.kind === 'spread'
        if (probes && attrValueToString(attr.value) && hasUnreachableRef(attr.freeIdentifiers)) return false
      }
      return node.children.every(recurse)

    case 'conditional':
      if (hasUnreachableRef(freeIdsFromRefs(node.origin?.freeRefs))) return false
      return recurse(node.whenTrue) && recurse(node.whenFalse)

    case 'fragment':
      return node.children.every(recurse)

    case 'if-statement':
      return recurse(node.consequent) && (!node.alternate || recurse(node.alternate))

    case 'provider':
    case 'async':
      return node.children.every(recurse)

    case 'text':
      return true

    case 'slot':
      // Slots resolve at the host — they don't disqualify static generation
      // on their own. Preserves the pre-#1252 `default: true` behaviour.
      return true

    default:
      return assertNever(node)
  }
}

/**
 * Generate HTML template for CSR mode.
 * Unlike irToComponentTemplate(), this handles stateful components:
 * - Signal getter calls (e.g., count()) are replaced with initial value expressions
 * - Memo getter calls (e.g., doubled()) are replaced with their computation expressions
 * - Loops generate .map().join('') for inline rendering
 * - Child components use renderChild() for runtime template lookup
 *
 * The substitution data — signal initial values, memo bodies, and the
 * chain-closed inlinable-const values — comes from
 * `SignalInfo.initialFreeIdentifiers` / `MemoInfo.computationFreeIdentifiers`
 * (core IR) and `ctx.csrInlinable` (CSR-internal side map populated by
 * `compute-inlinability`, #1277). `csrSubstitute` walks the AST so
 * member-access shadowing (`ctx.bars()`) is preserved structurally
 * instead of via the legacy `(?<![-.])` lookbehind.
 *
 * @param node - IR node to render
 * @param inlinableConstants - Map of constant names to their resolved CSR values
 * @param ctx - ClientJsContext supplying signals/memos for `csrSubstitute`
 */
export function generateCsrTemplate(
  node: IRNode,
  inlinableConstants: Map<string, string> | undefined,
  ctx: ClientJsContext,
  restSpreadNames?: ReadonlySet<string>,
  propsObjectName?: string | null,
  unsafeLocalNames?: Set<string>,
  deferredChildSlots?: ReadonlySet<string>,
): string {
  // Build the substitution env once per component. Signals + memos come
  // from `buildSignalMemoEnv`; inlinable constants layer in here so
  // each call to `transformExpr` is a pure AST projection over the
  // shared env (no per-call Map cloning). `ctx.localConstants` lets
  // `buildSignalMemoEnv` also resolve a bare getter-alias chain
  // (`const items__alias = items`, #2778) to the same call-kind entry
  // its origin has.
  const base = buildSignalMemoEnv(ctx.signals, ctx.memos, propsObjectName ?? null, ctx.localConstants)
  const csrEnv: CsrEnv = { substitutions: new Map(base.substitutions), propsObjectName: base.propsObjectName }
  if (inlinableConstants) {
    for (const [name, value] of inlinableConstants) {
      if (!csrEnv.substitutions.has(name)) {
        csrEnv.substitutions.set(name, { kind: 'identifier', replacement: value, freeIdentifiers: new Set() })
      }
    }
  }
  const effectiveUnsafeLocalNames = mergeCsrNullUnsafe(ctx, unsafeLocalNames)
  const markupSlotIds = markupSlotIdsOf(ctx)
  const opts: TemplateOptions = { inlinableConstants, restSpreadNames, propsObjectName, csrEnv, unsafeLocalNames: effectiveUnsafeLocalNames, deferredChildSlots, loopDepth: -1, markupSlotIds, restPropsName: ctx.restPropsName, keyRelayParam: keyRelayParam(node, ctx.generatedNameSpellings), reservedNames: ctx.generatedNameSpellings }
  const plan = templateBindingPlan(ctx)
  // A bound parameter prop's value is evaluated as a top-level template
  // expression (#3980); one the template cannot evaluate reads the bare prop.
  const propValue = (env: CsrEnv) => (value: string): TemplateValue | null => csrTemplateExpr(value, env, opts)
  if (plan.names.size === 0) {
    const bindings = propOnlyBindings(plan)
    const html = generateCsrTemplateWithOpts(node, { ...opts, constBindings: bindings })
    return wrapTemplateBindings(html, plan, bindings, propValue(csrEnv))
  }
  // A read of a fresh-per-evaluation const sees the one value the template
  // evaluation binds (#4021); the value is what a top-level read splices,
  // and a const the template cannot evaluate keeps its splice.
  const { env, bindings } = bindTemplateConsts(csrEnv, plan, (name) => csrTemplateExpr(name, csrEnv, opts)?.text ?? null)
  const html = generateCsrTemplateWithOpts(node, { ...opts, csrEnv: env, constBindings: bindings })
  return wrapTemplateBindings(html, plan, bindings, propValue(env))
}

/**
 * Fold `ctx.csrInlinable`'s null verdicts into `unsafeLocalNames`, so
 * `generateCsrTemplate`'s callers can't independently drift out of sync
 * with `ctx.csrInlinable` (#2106).
 *
 * The two "is this constant's value safe to inline into a module-scope
 * template" checks in `compute-inlinability.ts` can legitimately disagree:
 *
 *   - Stage-2 classification (`classifyConstantInitial`) runs
 *     `isInlinableInTemplate` on the RAW initializer text — deliberately,
 *     so it can still see bridged prop args (`useYjs(props.X)`) for the
 *     #1138 rejection. A call whose raw receiver is an identifier path
 *     (`someModuleArray.includes(name)`) can pass this check (e.g. an
 *     adapter with a broad `acceptsTemplateCall` accepts any
 *     identifier-path callee) even though `name` is a bridged prop arg.
 *   - `populateCsrInlinable` re-runs the same check on the
 *     CSR-*substituted* form, where `someModuleArray` has already been
 *     literal-inlined (`['a','b'].includes(name)`). The callee is no
 *     longer an identifier path at all, so the adapter can't vouch for
 *     it, and the bridged-arg rejection correctly fires — recorded as
 *     `ctx.csrInlinable.get(name) === null`.
 *
 * `unsafeLocalNames` (passed in from the Stage-2-derived
 * `toLegacyInlinability` result) only reflects the first, looser verdict,
 * so a name `populateCsrInlinable` refused could still be missing from
 * it. Left alone, `transformExpr` below finds no CSR substitution for the
 * name (`inlinableConstants` — built from `ctx.csrInlinable` by the
 * caller — excludes null entries) AND no unsafe flag, so the bare,
 * module-scope-invisible identifier leaks straight into the emitted
 * template text (`ReferenceError` at template evaluation, #2106).
 *
 * `ctx.csrInlinable` is the ground truth for the CSR path — this makes it
 * the single source added to (never subtracted from) the effective
 * unsafe set used below: any post-substitution refusal is unsafe here,
 * full stop, regardless of what the looser Stage-2 check concluded.
 * Doing this once, inside `generateCsrTemplate` itself, means every
 * caller (the full-init path in `emit-registration.ts` AND the
 * template-only path in `index.ts`) gets the correction for free instead
 * of each needing to remember to fold `ctx.csrInlinable` in themselves.
 *
 * System-construct (`createContext()`, `new WeakMap()`) and JSX-inline
 * constants are exempted even though `populateCsrInlinable` also marks
 * them `null` — that's "not applicable" routing (module-scope singleton
 * referenced by name at runtime / already inlined at IR level), not an
 * unsafe reference, and `toLegacyInlinability` never treated them as
 * unsafe either.
 */
function mergeCsrNullUnsafe(ctx: ClientJsContext, unsafeLocalNames: Set<string> | undefined): Set<string> | undefined {
  let merged: Set<string> | null = null
  // Built lazily on the first null verdict, so the common all-inlinable
  // component pays nothing; a Set keeps the merge linear in the number
  // of local constants instead of a per-name `.find()` scan.
  let exemptNames: Set<string> | null = null
  for (const [name, entry] of ctx.csrInlinable) {
    if (entry !== null || unsafeLocalNames?.has(name)) continue
    exemptNames ??= new Set(ctx.localConstants.filter((c) => c.isJsx || c.systemConstructKind).map((c) => c.name))
    if (exemptNames.has(name)) continue
    if (!merged) merged = new Set(unsafeLocalNames ?? [])
    merged.add(name)
  }
  return merged ?? unsafeLocalNames
}

/**
 * The substitutions visible inside a loop row whose bindings are
 * `boundHere`. A name the row binds is dropped: it means the row binding
 * there, not the outer signal / memo / const. An entry the row keeps is
 * spliced INTO the row, so its replacement must not mention a name the row
 * binds either: a memo `label = () => s()` read as `label()` under a row
 * param `s` would otherwise splice `s()` where `s` is the row item (#3352).
 * Such a replacement is first resolved against the outer `env`, the scope
 * the memo / const was declared in, so its own references are already
 * substituted before it reaches the row.
 *
 * A resolved replacement can still name a row binding when the name is not
 * a substitution at all (a module-level helper the row param shadows). Those
 * entries are returned in `hoisted`: the caller evaluates them once outside
 * the row, where the names still mean what they meant at the declaration.
 */
function closeOverLoopBindings(
  env: CsrEnv,
  boundHere: ReadonlySet<string>,
): { substitutions: Map<string, CsrSubstitution>; hoisted: string[] } {
  const substitutions = new Map<string, CsrSubstitution>()
  const hoisted: string[] = []
  for (const [name, sub] of env.substitutions) {
    if (boundHere.has(name)) continue
    if (!setIntersects(extractFreeIdentifiersFromText(sub.replacement), boundHere)) {
      substitutions.set(name, sub)
      continue
    }
    const closed = csrSubstitute(sub.replacement, env)
    if (setIntersects(closed.freeIdentifiers, boundHere)) hoisted.push(name)
    substitutions.set(name, { ...sub, replacement: closed.rewritten, freeIdentifiers: closed.freeIdentifiers })
  }
  return { substitutions, hoisted }
}

/**
 * What a loop row reads from outside it in the module-scope template: the
 * substitutions visible in the row (`closeOverLoopBindings`), the parameters
 * the row is wrapped in, and the scope its preamble (or flatMap body) JS runs
 * in. Each hoisted entry is read once, outside the row, into a parameter the
 * row's substitution points at (#3352); its value cannot depend on the row,
 * since it was declared outside the loop. The preamble's reads of component
 * bindings are bound the same way (`preambleReadBindings`, #4076).
 */
function rowOuterBindings(
  node: IRLoop,
  rowScope: BindingScope,
  env: CsrEnv,
  opts: TemplateOptions,
  valueOf: (expr: JsSourceText) => string | null,
): { substitutions: Map<string, CsrSubstitution>; params: string[]; values: string[]; preambleScope: PreambleScope | null } {
  const { substitutions, hoisted } = closeOverLoopBindings(env, rowScope.boundNames())
  const params: string[] = []
  const values: string[] = []
  for (const name of hoisted) {
    const sub = env.substitutions.get(name)!
    const value = valueOf(sub.kind === 'call' ? `${name}()` : name)
    // An init-only value stays on the resolved substitution, whose free
    // identifiers still name the init-only local, so a row expression
    // reading it is deferred like any other unsafe read rather than
    // handed a bound `undefined` to dereference.
    if (value === null) continue
    const param = `__bf_outer_${name}`
    params.push(param)
    values.push(value)
    substitutions.set(name, { kind: sub.kind, replacement: param, freeIdentifiers: new Set([param]) })
  }
  const preamble = preambleReadBindings(node, rowScope, env, opts, name => valueOf(name as JsSourceText))
  params.push(...preamble.params)
  values.push(...preamble.values)
  return { substitutions, params, values, preambleScope: preamble.scope }
}

/**
 * The scope a row's preamble JS runs in: each source name it reads from the
 * component (`names`) bound to an argument (`args`) that reads the row's
 * generated parameter for it.
 */
interface PreambleScope {
  readonly names: readonly string[]
  readonly args: readonly string[]
}

/**
 * The bindings a loop row's preamble or flatMap body needs in the
 * module-scope template (#4076). The template splices that JS verbatim
 * (`renderPreamble`), so a name it reads from the component (`outerReads`)
 * would be unbound there: init declares the component's consts, signals and
 * memos, and relocates the module consts it reads.
 *
 * Each such name the row does not bind itself is read once, outside the row,
 * into a generated parameter (`__bf_read_<name>`, avoiding every `__bf_`
 * spelling of the source), to what a read of it there substitutes to: a
 * const its value, a signal or memo getter its value (the scope's argument
 * is an accessor returning that one value, so two reads in one row see the
 * same object). The preamble then runs in a scope of its own that binds the
 * source names to those parameters (`scopedPreambleText`), so a source name
 * never reaches the generated array, key or markup expressions around it.
 * Each bound parameter prop it reads (#3980) is recorded for the template's
 * prop bindings.
 *
 * A name the template cannot evaluate (an init-only binding) stays unbound:
 * either the text reads it only in an event handler, which the template never
 * calls, or the loop renders no rows (`loopRowsDeferToInit`).
 */
function preambleReadBindings(
  node: IRLoop,
  rowScope: BindingScope,
  env: CsrEnv,
  opts: TemplateOptions,
  valueOf: (name: string) => string | null,
): { params: string[]; values: string[]; scope: PreambleScope | null } {
  const params: string[] = []
  const values: string[] = []
  const names: string[] = []
  const args: string[] = []
  const reads = loopOuterReads(node).filter(read => !rowScope.isBound(read.name))
  notePropReads(reads.map(read => read.name), opts.constBindings)
  for (const { name } of reads) {
    const sub = env.substitutions.get(name)
    if (!sub && !opts.unsafeLocalNames?.has(name)) continue
    const value = valueOf(sub?.kind === 'call' ? `${name}()` : name)
    if (value === null) continue
    const param = freshReadParam(name, opts.reservedNames, params)
    params.push(param)
    values.push(value)
    names.push(name)
    args.push(sub?.kind === 'call' ? `() => ${param}` : param)
  }
  return { params, values, scope: names.length > 0 ? { names, args } : null }
}

/** `__bf_read_<name>`, suffixed until it is no `__bf_` spelling of the source and no parameter already chosen. */
function freshReadParam(name: string, reserved: ReadonlySet<string> | undefined, chosen: readonly string[]): string {
  const base = `__bf_read_${name}`
  let param = base
  for (let n = 1; reserved?.has(param) || chosen.includes(param); n++) param = `${base}_${n}`
  return param
}

/** The outer reads of a loop's preamble and flatMap body JS. */
function loopOuterReads(node: IRLoop): CallbackOuterRead[] {
  return [...(node.preamble?.outerReads ?? []), ...(node.flatMapCallback?.outerReads ?? [])]
}

/**
 * The preamble text run in `scope`: `((o, value) => { <preamble> return [x] })
 * (__bf_read_o, () => __bf_read_value)`, its declarations (`declared`)
 * returned to the row, which reads them in its markup. Unchanged when there
 * is no scope.
 */
function scopedPreambleText(preamble: string, declared: readonly string[], scope: PreambleScope | null): string {
  if (!scope) return preamble
  const run = (body: string) => `((${scope.names.join(', ')}) => { ${body} })(${scope.args.join(', ')});`
  if (declared.length === 0) return `${run(preamble)} `
  return `const [${declared.join(', ')}] = ${run(`${preamble} return [${declared.join(', ')}];`)} `
}

/** A flatMap body (an arrow body) run in `scope`. Unchanged when there is no scope. */
function scopedFlatMapBody(body: string, scope: PreambleScope | null): string {
  if (!scope) return body
  return `((${scope.names.join(', ')}) => ${body})(${scope.args.join(', ')})`
}

/**
 * Whether the module-scope template renders no rows for `loop` and leaves
 * them to init (#4076, #1128): its preamble, or that of a loop nested in its
 * rows, reads a name `unevaluable` reports outside an event handler, so the
 * row cannot be built there. The one decision for the template's loop array
 * and for a static loop's init, which then builds the rows
 * (`StaticLoopPlan.csrMaterialize`).
 */
export function loopRowsDeferToInit(loop: IRLoop, scope: BindingScope, unevaluable: (name: string) => boolean): boolean {
  let found = false
  walkIR<BindingScope>(loop, scope, {
    loop: ({ node, scope: outer, walk }) => {
      if (found) return
      const row = outer.enterLoopRow(node)
      if (loopOuterReads(node).some(r => !r.onlyInEventHandlers && !row.isBound(r.name) && unevaluable(r.name))) {
        found = true
        return
      }
      for (const child of node.children) walk(child, row)
      for (const seg of [...(node.preamble?.segments ?? []), ...(node.flatMapCallback?.segments ?? [])]) {
        if (seg.kind === 'jsx') walk(seg.ir, row)
      }
    },
    component: ({ descend, descendJsxChildren }) => {
      descend()
      descendJsxChildren()
    },
  })
  return found
}

/**
 * The array a loop iterates in the module-scope template: `[]` when its rows
 * are left to init (`loopRowsDeferToInit`) or the array itself reads a name
 * only init has (#1128), else `arrayExpr`'s template expression.
 */
function templateLoopArray(node: IRLoop, env: CsrEnv, opts: TemplateOptions, arrayExpr: () => string | null): string {
  if (loopRowsDeferToInit(node, opts.scope ?? BindingScope.EMPTY, name => templateCannotEvaluate(name, env, opts))) return '[]'
  return arrayExpr() ?? '[]'
}

/** A name the module-scope template has no value for: a binding only init declares or computes. */
function templateCannotEvaluate(name: string, env: CsrEnv, opts: TemplateOptions): boolean {
  if (!env.substitutions.has(name) && !opts.unsafeLocalNames?.has(name)) return false
  return csrTemplateExpr(name as JsSourceText, env, opts) === null
}

/**
 * `loopRowsDeferToInit` for a top-level loop of `ctx`, with the substitution
 * env and init-only names `generateCsrTemplate` builds for the same component.
 */
export function topLevelLoopRowsDeferToInit(
  loop: IRLoop,
  ctx: ClientJsContext,
  inlinableConstants: Map<string, string> | undefined,
  unsafeLocalNames: Set<string> | undefined,
): boolean {
  if (loopOuterReads(loop).length === 0 && !loopHasNestedReads(loop)) return false
  const env = buildCsrEnvForCtx(ctx, inlinableConstants, ctx.propsObjectName)
  const opts: TemplateOptions = { propsObjectName: ctx.propsObjectName, restPropsName: ctx.restPropsName, unsafeLocalNames: mergeCsrNullUnsafe(ctx, unsafeLocalNames) }
  return loopRowsDeferToInit(loop, BindingScope.EMPTY, name => templateCannotEvaluate(name, env, opts))
}

/** Whether a loop nested in `loop`'s rows reads anything from outside its preamble. */
function loopHasNestedReads(loop: IRLoop): boolean {
  let found = false
  walkIR<null>(loop, null, {
    loop: ({ node, descend }) => {
      if (node !== loop && loopOuterReads(node).length > 0) found = true
      if (!found) descend()
    },
  })
  return found
}

/**
 * Build the per-component CSR substitution env (signals + memos + inlinable
 * constants), matching what `generateCsrTemplate` builds. Shared so the
 * deferred-child analysis and the template emit agree on substitution
 * results.
 */
function buildCsrEnvForCtx(
  ctx: ClientJsContext,
  inlinableConstants: Map<string, string> | undefined,
  propsObjectName?: string | null,
): CsrEnv {
  const base = buildSignalMemoEnv(ctx.signals, ctx.memos, propsObjectName ?? null, ctx.localConstants)
  const csrEnv: CsrEnv = { substitutions: new Map(base.substitutions), propsObjectName: base.propsObjectName }
  if (inlinableConstants) {
    for (const [name, value] of inlinableConstants) {
      if (!csrEnv.substitutions.has(name)) {
        csrEnv.substitutions.set(name, { kind: 'identifier', replacement: value, freeIdentifiers: new Set() })
      }
    }
  }
  return csrEnv
}

/**
 * Decide whether a single forwarded component prop value would be DROPPED
 * by the CSR `component` emit — i.e. after `csrSubstitute` its expression
 * still references a name in `unsafeLocalNames`. Mirrors the
 * `transformExpr` UNSAFE gate so the deferral analysis matches the actual
 * template output exactly.
 */
function propResolvesUnsafe(
  prop: IRProp,
  env: CsrEnv,
  unsafeLocalNames: ReadonlySet<string>,
): boolean {
  let source: string | undefined
  switch (prop.value.kind) {
    case 'expression':
    case 'spread':
      // The same text the CSR `component` emit reads (`transformExpr(expr,
      // templateExpr)`): a prop read Phase 1 already lowered to
      // `_p.<key> ?? <default>` in `templateExpr` names no init local (#3579).
      source = prop.value.templateExpr ?? prop.value.expr
      break
    case 'template':
      source = attrValueToString(prop.value, { useTemplate: true }) ?? undefined
      break
    default:
      // literal / boolean / jsx-children carry no init-scope identifiers.
      return false
  }
  if (!source) return false
  const { freeIdentifiers, writes } = csrSubstitute(source, env)
  return writes.size > 0 || setIntersects(freeIdentifiers, unsafeLocalNames)
}

/**
 * Walk the component IR and collect the slot ids of DIRECT child
 * components whose render must be deferred to init because at least one
 * forwarded (non-`/* @client *\/`, non-event) prop resolves to an
 * init-scope-only / non-inlinable local. The module-scope CSR template
 * lambda can't supply such a value, so `renderChild(...)` would drop the
 * prop and the child template would read `undefined` and throw.
 *
 * Only top-level (non-loop, non-clientOnly-conditional) children are
 * considered — those are the ones rendered via the `renderChild(...)` form
 * in the registration template and wired through `ctx.childInits`. Loop /
 * conditional-branch children already go through their own
 * placeholder + `createComponent` materialize paths.
 */
export function computeDeferredChildSlots(
  node: IRNode,
  ctx: ClientJsContext,
  inlinableConstants: Map<string, string> | undefined,
  unsafeLocalNames: ReadonlySet<string> | undefined,
  propsObjectName?: string | null,
): Set<string> {
  const deferred = new Set<string>()
  // A prop can also be dropped for writing a binding (`get={() => ++id}`,
  // see `transformExpr`), which only a component that writes one can have.
  if (!writesAnyBinding(ctx) && (!unsafeLocalNames || unsafeLocalNames.size === 0)) return deferred
  const unsafe = unsafeLocalNames ?? new Set<string>()
  const env = buildCsrEnvForCtx(ctx, inlinableConstants, propsObjectName)

  const visit = (n: IRNode): void => {
    switch (n.type) {
      case 'component': {
        if (n.name === 'Portal') {
          n.children.forEach(visit)
          return
        }
        if (n.slotId) {
          const dropped = n.props.some(p => {
            // A caller-bag spread (`...props`, `...rest`) is forwarded off
            // `_p`, not the per-prop inline form, so it is out of scope for
            // this drop check; a spread of any other object is inlined like
            // an explicit prop and checked the same way (#3861). `key` and
            // event handlers (`onX`) never carry init-scope render values.
            // This filter set MUST mirror the `propsEntries` filter in the
            // CSR `component` emit below so the deferral decision matches
            // output.
            if (p.name === 'key') return false
            if ((p.name === '...' || p.name.startsWith('...')) && !isObjectSpreadProp(p)) return false
            if (p.name === 'ref') return false
            if (isEventHandlerName(p.name)) return false
            if (p.clientOnly) return false
            return propResolvesUnsafe(p, env, unsafe)
          })
          if (dropped) deferred.add(n.slotId)
        }
        // Do not descend into a component's JSX-children props here: those
        // children render in the parent scope only when hoisted, and the
        // deferral concern is the direct child component's own props.
        return
      }
      case 'element':
        n.children.forEach(visit)
        return
      case 'fragment':
        n.children.forEach(visit)
        return
      case 'conditional':
        // Conditional branch children are handled by the branch
        // materialize path, not the top-level renderChild form.
        return
      case 'loop':
        // Loop children go through the loop materialize path.
        return
      default:
        return
    }
  }
  visit(node)
  return deferred
}

/**
 * A template expression in the CSR template path, or `null` when it cannot
 * run in the module-scope template (it writes a binding or reads an
 * init-only name). Call sites that drop or replace such an expression test
 * this, not `transformExpr`'s `UNSAFE_TEMPLATE_EXPR` spelling: that sentinel
 * is also what a source written as the literal `undefined` transforms to,
 * and a child prop `label={undefined}` must keep its key (it overrides an
 * earlier spread value, #3752). `freeIdentifiers` is the substituted form's.
 */
function csrTemplateExpr(
  source: JsSourceText,
  env: CsrEnv,
  opts: TemplateOptions,
): { text: string; freeIdentifiers: ReadonlySet<string> } | null {
  // Single AST substitution pass: replaces signal getter calls
  // (`count()` → `(initialValue)`), memo calls (`bars()` → `(body)`),
  // and inlinable-const refs (`label` → `(rewrittenValue)`) in one
  // walk. The walker uses structural position checks instead of
  // regex lookbehind, so `ctx.bars()` survives intact when a local
  // memo `bars` exists (#1100). All substitution values come from
  // the IR — emit does no string transformation of its own (#1277).
  if (!source) return { text: source, freeIdentifiers: new Set() }
  const { rewritten, freeIdentifiers, writes } = csrSubstitute(source, env, opts.scope)

  // An expression that writes a binding (`{++nextId}`, a child prop
  // `() => ++start`) cannot run here: the template has no binding to
  // write, and the write belongs to init's run of the component.
  if (writes.size > 0) return null

  // The CSR template runs at module scope, so any post-substitution
  // free identifier that lands in `unsafeLocalNames` (init-body-only
  // bindings, demoted const refs) is unreachable. Surface the UNSAFE
  // sentinel; per-AST-context call sites translate it (loop array →
  // `[]`, text expression → `''`, child component prop → drop) and
  // init's createEffect / initChild bindings repaint the real value
  // once init runs (#1128).
  //
  // The check is now a pure set intersection of IR-tracked
  // identifiers; the legacy `tokenContainsAny` lexer scan
  // (and its `'foo-className'` / `a.className` false-match risk)
  // is gone (#1267 / #1277).
  if (opts.unsafeLocalNames && opts.unsafeLocalNames.size > 0 && setIntersects(freeIdentifiers, opts.unsafeLocalNames)) {
    return null
  }
  // Final emit-form: rewrite `propsName.X → _p.X` (and a direct
  // rest-bag read, `restName.X → _p.X` — the rest binding IS `_p` at
  // runtime, same as the init body's `rewritePropsObjectRef` call and
  // `applyRestAttrs`'s exclude-key filtering both already assume; a
  // computed "props minus consumed keys" object here would be a second,
  // divergent implementation of that same decision, #2806). Deferred
  // until after the unsafe-name check because the check used raw form
  // (consistent with `populateCsrInlinable`'s `isInlinableInTemplate`
  // gate — #1138).
  const { propsObjectName, restPropsName } = opts
  const text = rewritePropsObjectRef(rewritten, propsObjectName ?? null, restPropsName ?? null, { enclosingScope: opts.scope })
  return { text, freeIdentifiers }
}

function generateCsrTemplateWithOpts(node: IRNode, opts: TemplateOptions): string {
  const { restSpreadNames, propsObjectName, restPropsName, csrEnv, loopDepth = 0 } = opts
  const env: CsrEnv = csrEnv ?? { substitutions: new Map(), propsObjectName: propsObjectName ?? null }
  // `null` when the expression cannot run in the module-scope template
  // (it writes a binding or reads an init-only name). Call sites that drop
  // or replace such an expression test this, not `transformExpr`'s
  // `UNSAFE_TEMPLATE_EXPR` spelling: that sentinel is also what a source
  // written as the literal `undefined` transforms to, and a child prop
  // `label={undefined}` must keep its key (it overrides an earlier
  // spread value, #3752).
  const transformExprOrUnsafe = (expr: JsSourceText, templateExpr?: JsSourceText): string | null => {
    const result = csrTemplateExpr(templateExpr ?? expr, env, opts)
    if (result === null) return null
    noteBindingReads(result.freeIdentifiers, opts.constBindings)
    return result.text
  }
  const transformExpr = (expr: JsSourceText, templateExpr?: JsSourceText): string =>
    transformExprOrUnsafe(expr, templateExpr) ?? UNSAFE_TEMPLATE_EXPR

  // `recurse` preserves `inHoistedChildren` for structural pass-through
  // (fragment / conditional); `childrenRecurse` clears it — a new element
  // root starts a fresh scope. (#1320)
  const recurse = (n: IRNode): string => generateCsrTemplateWithOpts(n, opts)
  const childrenRecurse = (n: IRNode): string => generateCsrTemplateWithOpts(n, { ...opts, inHoistedChildren: false })

  switch (node.type) {
    case 'element': {
      // Same JSX-rightmost-wins merge rationale as `irToHtmlTemplate` /
      // `irToComponentTemplate`: a `{...spread}` mixed with non-`key`
      // explicit attrs collapses into one `spreadAttrs({...})` call so
      // JS object-literal evaluation resolves rightmost-wins before
      // serialization. (#1244) The same shared helpers
      // (`shouldUseSpreadAttrsMerge`, `isMergeableAttr`,
      // `buildSpreadAttrsMergeCall`) keep the contract aligned with
      // the other two CSR-side emit paths.
      const mergeCtx: MergeContext = {
        isFilteredSpread: (v) => isCallerBagSpread(v, restSpreadNames, loopDepth, v.templateExpr ?? v.expr),
        honorClientOnly: true,
      }
      const useMerge = shouldUseSpreadAttrsMerge(node.attrs, mergeCtx)
      const firstMergeableIdx = useMerge
        ? node.attrs.findIndex(a => isMergeableAttr(a, mergeCtx))
        : -1
      const mergeCall = useMerge
        ? buildSpreadAttrsMergeCall({
            attrs: node.attrs.filter(a => isMergeableAttr(a, mergeCtx)),
            spreadExprFor: (v) => spreadSourceExpr(v, loopDepth, () => transformExpr(v.expr, v.templateExpr)),
            expressionExprFor: (v) => transformExpr(v.expr, v.templateExpr),
            templateExprFor: (v) => transformExpr(attrValueToString(v, { useTemplate: true }) ?? ''),
          })
        : null

      const attrParts = node.attrs
        .map((a, idx) => {
          // `/* @client */` defers the attribute to hydrate. The
          // `reactiveAttrs` push in collect-elements wires a
          // `createEffect` that sets the attribute via the existing
          // hydrate-time path; the SSR template must not race that
          // by emitting an initial value, so skip the attribute
          // entirely here.
          if (a.clientOnly) return ''
          const v = a.value
          if (useMerge && isMergeableAttr(a, mergeCtx)) {
            // Only the first mergeable attr emits the merge call.
            return idx === firstMergeableIdx ? mergeCall! : ''
          }
          if (v.kind === 'spread') {
            if (mergeCtx.isFilteredSpread(v)) return ''
            return `\${spreadAttrs(${spreadSourceExpr(v, loopDepth, () => transformExpr(v.expr, v.templateExpr))})}`
          }
          if (a.name === 'key') {
            const keyName = resolvedKeyAttrName(node, loopDepth)
            if (!keyName) return ''
            switch (v.kind) {
              case 'boolean-attr':
                return keyName
              case 'literal':
                return `${keyName}="${escapeStaticTemplateHtml(v.value)}"`
              case 'expression':
                return templateAttrExpr(keyName, transformExpr(v.expr, v.templateExpr), v.presenceOrUndefined)
              case 'template': {
                const valueStr = attrValueToString(v, { useTemplate: true })
                return valueStr ? templateAttrExpr(keyName, transformExpr(valueStr)) : ''
              }
              case 'boolean-shorthand':
              case 'jsx-children':
                return ''
            }
          }
          const attrName = toHtmlAttrName(a.name)
          switch (v.kind) {
            case 'boolean-attr':
              return attrName
            case 'literal':
              return `${attrName}="${escapeStaticTemplateHtml(v.value)}"`
            case 'expression':
              return templateAttrExpr(attrName, transformExpr(v.expr, v.templateExpr), v.presenceOrUndefined)
            case 'template': {
              const valueStr = attrValueToString(v, { useTemplate: true })
              return valueStr ? templateAttrExpr(attrName, transformExpr(valueStr)) : ''
            }
            case 'boolean-shorthand':
            case 'jsx-children':
              return ''
          }
        })
        .filter(Boolean)

      attrParts.push(...scopeAndKeyRelayAttrs(node, opts))

      if (node.slotId) {
        attrParts.push(`bf="${node.slotId}"`)
      }

      const attrs = attrParts.join(' ')
      const children = dangerouslyHtmlChildren(node.attrs, v => transformExpr(v.expr, v.templateExpr))
        ?? rawTextTemplateContent(node, e => transformExprOrUnsafe(e.expr, e.templateExpr))
        ?? node.children.map(childrenRecurse).join('')

      if (children || !VOID_ELEMENTS.has(node.tag)) {
        return `<${node.tag}${attrs ? ' ' + attrs : ''}>${children}</${node.tag}>`
      }
      return `<${node.tag}${attrs ? ' ' + attrs : ''} />`
    }

    case 'text':
      return staticTextTemplateHtml(node)

    case 'expression':
      if (node.expr === 'null' || node.expr === 'undefined') return ''
      if (node.clientOnly && node.slotId) {
        // Ordinary claimed 'text' slot pair (slot unification A3) — matches
        // the SSR adapters' `renderExpression` byte-for-byte (byte parity):
        // empty at CSR mount too, since the expression is evaluated only
        // once init's createEffect runs, same as the SSR case.
        //
        // Slot unification Step B (`markerless`, decided once by
        // `client-only-elision.ts` before this CSR pass runs; mirrors the
        // nested `if (expr.markerless) return ''` shape all nine SSR
        // adapters' `renderExpression` use inside their own identical
        // `clientOnly && slotId` branch — see `spec/slot-unification.md`
        // §5a): when the marker pair itself was ALSO elided, drop it and
        // emit nothing. The claim plan resolves the elided slot via
        // `elidedPath` (a precomputed child-index path), not a marker
        // scan, so no anchor comment is needed here at all — matches SSR's
        // fully-empty output for this case byte-for-byte (#2617; this is
        // one of three whole-component/CSR-path emitters — alongside
        // `irToHtmlTemplate` (loop/conditional bodies) and
        // `irToComponentTemplateWithOpts` (the static whole-component
        // template — #2645 added its own identical branch after this
        // exact gap let a `/* @client */` text expression inline its
        // value into the static template, breaking SSR/CSR byte parity)
        // — that must each consult `markerless` — see those functions'
        // own checks at this file's `case 'expression'` for why the
        // three aren't collapsed into one).
        if (node.markerless) return ''
        return `<!--bf:${node.slotId}--><!--/-->`
      }
      {
        const transformed = transformExprOrUnsafe(node.expr, node.templateExpr)
        // Init-body-only refs would render the literal text "undefined"
        // before init's createEffect overwrites the slot (#1128). Emit
        // an empty placeholder instead — a literal, so it bypasses the door.
        const hole = interp(
          transformed === null
            ? EMPTY_MARKUP
            : spliceChildValue(node, transformed, { markupSlotIds: opts.markupSlotIds }),
        )
        return node.slotId ? `<!--bf:${node.slotId}-->${hole}<!--/-->` : hole
      }

    case 'conditional': {
      // An auto-deferred conditional (e.g. `{form.field('x').error() && …}`)
      // reads per-instance init-scope state the module-scope template lambda
      // can't evaluate — re-deriving it here yields `undefined.field(...)` or
      // a throwaway re-inlined `createForm({...})`. Match the SSR adapter:
      // emit empty cond markers and let init's `insert()` populate the branch
      // at hydrate time via the reactive binding (#1645).
      if (node.clientOnly && node.slotId) {
        return `<!--bf-cond-start:${node.slotId}--><!--bf-cond-end:${node.slotId}-->`
      }
      const trueBranch = recurse(node.whenTrue)
      const falseBranch = recurse(node.whenFalse)
      const trueHtml = node.slotId ? addCondAttrToTemplate(trueBranch, node.slotId) : trueBranch
      const falseHtml = node.slotId ? addCondAttrToTemplate(falseBranch, node.slotId) : falseBranch
      return interp(conditionalMarkup(transformExpr(node.condition, node.templateCondition), trueHtml, falseHtml))
    }

    case 'fragment':
      return node.children.map(recurse).join('')

    case 'component': {
      if (node.name === 'Portal') {
        return node.children.map(recurse).join('')
      }

      // Deferred child (dropped-prop fix): at least one forwarded prop
      // resolves to an init-scope-only local the module-scope template
      // lambda can't supply. Emitting `renderChild('Child', { /* prop
      // dropped */ })` would make the child template read `undefined` and
      // throw. Emit a `data-bf-ph` placeholder instead — the parent init
      // resolves it via `upsertChild` → `createComponent` with the full
      // getter props (mirrors the `irToPlaceholderTemplate` deferral and
      // the clientOnly-conditional empty-marker precedent).
      if (node.slotId && opts.deferredChildSlots?.has(node.slotId)) {
        return componentPlaceholderMarkup(node.slotId)
      }

      const propsEntries = node.props
        .filter(keepsTemplateComponentProp)
        // `ref` joins the `on*` handlers here: a function prop cannot run
        // during module-scope string rendering, and a ref closing over an
        // init-scope setter would leak it into the template (#2468). The
        // init path re-applies refs once real DOM exists.
        .filter(p => p.name !== 'ref' && !(isEventHandlerName(p.name)))
        .map(p => {
          // `/* @client */` defers the prop to hydrate. Drop from the
          // SSR `renderChild` props — `initChild`'s `propsExpr` getter
          // (built in collect-elements) reads the value once init
          // runs, mirroring the existing UNSAFE strip path below.
          if (p.clientOnly) return null
          const restBagEntry = restBagTemplateEntry(p)
          if (restBagEntry !== null) return restBagEntry
          switch (p.value.kind) {
            case 'jsx-children': {
              const hoistedRecurse = (n: IRNode): string => generateCsrTemplateWithOpts(n, { ...opts, inHoistedChildren: true })
              const childHtml = p.value.children.map(c => hoistedRecurse(c)).join('')
              // Brand the assembled HTML (#2651), except an explicit
              // `children={<jsx/>}` prop — see the identical
              // `irToHtmlTemplate` case (top of this file) for both
              // arguments.
              return p.name === 'children'
                ? `${quotePropName(p.name)}: \`${childHtml}\``
                : `${quotePropName(p.name)}: bfMarkup(\`${childHtml}\`)`
            }
            case 'literal':
              return `${quotePropName(p.name)}: ${codeSafeStringLiteral(p.value.value)}`
            case 'boolean-shorthand':
            case 'boolean-attr':
              return `${quotePropName(p.name)}: true`
            case 'expression':
            case 'spread': {
              const transformed = transformExprOrUnsafe(p.value.expr, p.value.templateExpr)
              // An init-scope-only reference (#1128) drops the prop from
              // renderChild — initChild's getter binding will populate it once
              // init runs. A prop written as the literal `undefined` is not
              // unsafe and keeps its key (#3752).
              if (transformed === null) return null
              return templatePropEntry(p, transformed)
            }
            case 'template': {
              const valueStr = attrValueToString(p.value, { useTemplate: true })
              if (!valueStr) return null
              const transformed = transformExprOrUnsafe(valueStr)
              if (transformed === null) return null
              return `${quotePropName(p.name)}: ${transformed}`
            }
          }
        })
        .filter((entry): entry is string => entry !== null)
      const childrenEntry = childrenPropEntry(node.children, recurse)
      if (childrenEntry) propsEntries.push(childrenEntry)
      const propsExpr = propsEntries.length > 0 ? `{${propsEntries.join(', ')}}` : '{}'
      const keyProp = node.props.find(p => p.name === 'key')
      const keyArg = keyProp ? `, ${transformKeyValue(keyProp.value, transformExpr)}` : ''
      // See `renderChildScopeArgs`'s docstring — a loop item root still gets
      // its slotId, plus the `loopItemRoot` flag (#2833), rather than no
      // slot argument at all.
      return interp(renderChildCall(nameForRegistryRef(node.name), propsExpr, renderChildScopeArgs(node, keyArg)))
    }

    case 'loop': {
      // Enter this loop's row frame and filter its bound names out of the
      // child recursion's substitution env (#2222, #2482 Stage 1b): an
      // inlinable const / signal / memo whose name the callback shadows —
      // item, index, a destructured binding, OR a `.map()` callback
      // preamble local (#2447) — must never substitute inside the body.
      // `enterLoopRow` mirrors `jsx-to-ir.ts`'s legacy mutable loop-param
      // set semantics exactly (see its doc comment): a raw pattern-text `param` (the
      // BF025 fallback shapes) with no `paramBindings` still gets added,
      // but as non-identifier pattern text it can never collide with a
      // real const/signal/memo name, so it's a harmless no-op for this
      // filter. `boundNames()` (not `valueBoundNames()`) is the correct
      // query here — this is a SHADOW GUARD (every binding source must
      // hide an outer same-named const), not a reactivity classifier.
      const childScope = (opts.scope ?? BindingScope.EMPTY).enterLoopRow(node)
      const outer = rowOuterBindings(node, childScope, env, opts, transformExprOrUnsafe)
      const { substitutions: childSubstitutions, params: hoistParams, values: hoistValues, preambleScope } = outer
      const childEnv: CsrEnv = { ...env, substitutions: childSubstitutions }
      const recurseInLoopBody = (n: IRNode): string => generateCsrTemplateWithOpts(n, {
        ...opts,
        loopDepth: loopDepth + 1,
        inHoistedChildren: false,
        scope: childScope,
        csrEnv: childEnv,
      })
      let childTemplate = node.children.map(recurseInLoopBody).join('')
      // Whole-item conditional loops (#1665): prepend the per-item
      // `<!--bf-loop-i:KEY-->` anchor so `mapArrayAnchored` can track items
      // that render no element. Mirrors the `irToHtmlTemplate` loop case.
      if (node.bodyIsItemConditional && node.key) {
        childTemplate = `${itemAnchorTemplate(node.key)}${childTemplate}`
      }
      const indexParam = node.index ? `, ${node.index}` : ''
      // An init-scope-only array would `undefined.map(...)` ⇒ TypeError.
      // Substitute an empty array; init's reconcile pass populates the loop
      // once the real binding exists (#1128).
      //
      // Sort / filter chain (#1448 Tier B): when the loop carries a
      // `sortComparator` or `filterPredicate`, fold them into the
      // un-substituted form (`applyLoopChain(node)`) and let
      // `transformExpr` rewrite bare prop refs through csrSubstitute.
      // Pre-Tier-B this used `node.templateArray` directly, which
      // never carried the chain — fine for adapters that applied
      // sort separately, broken on Hono / CSR where the template
      // literal is the only source.
      // Build the chained template form on top of `node.templateArray`
      // (already prop-substituted) so the chain inherits the same
      // `_p.X` rewrites the pre-Tier-B path used.
      const chainedTemplateArray = node.sortComparator || node.filterPredicate
        ? applyLoopChain(node, node.templateArray, true)
        : node.templateArray
      // A preamble the template cannot evaluate renders no rows here; init's
      // first run of the loop renders them (#1128).
      const safeRawArrayExpr = templateLoopArray(node, env, opts, () => transformExprOrUnsafe(node.array, chainedTemplateArray))
      const { array: iterArrayExpr, callbackParam } = applyIterationShape(node, safeRawArrayExpr, indexParam)
      const iterMethod = node.method ?? 'map'
      let mapExpr: string
      if (node.flatMapCallback) {
        // Module-scope template context: pick the templateText variant
        // (destructured-prop refs rewritten to _p.xxx) and apply the
        // props-object rewrite to js segments only — a rendered leaf handles
        // its own props context via recurseInLoopBody.
        const body = renderPreamble(node.flatMapCallback, {
          textVariant: 'template',
          transformJs: (t) => rewritePropsObjectRef(t, propsObjectName ?? null, restPropsName ?? null, { enclosingScope: childScope }),
          // Leaf `key` → `data-key` — see the irToHtmlTemplate site above.
          renderLeaf: (ir) => recurseInLoopBody(leafKeyAsDataKeyAttr(ir)),
        })
        mapExpr = interp(withOuterBindings(hoistParams, hoistValues, mappedRowsMarkup(iterArrayExpr, 'flatMap', node.flatMapCallback.params, scopedFlatMapBody(body, preambleScope))))
      } else if (node.preamble) {
        // Stage 3 / D4 — template-variant js text with the props rewrite
        // applied per segment; JSX leaves render via the loop-body recursion.
        const preamble = renderPreamble(node.preamble, { textVariant: 'template', transformJs: (t) => rewritePropsObjectRef(t, propsObjectName ?? null, restPropsName ?? null, { enclosingScope: childScope }), renderLeaf: (ir) => recurseInLoopBody(ir) })
        const scoped = scopedPreambleText(preamble, node.preamble.declaredNames, preambleScope)
        mapExpr = interp(withOuterBindings(hoistParams, hoistValues, mappedRowsMarkup(iterArrayExpr, iterMethod, callbackParam, `{ ${scoped} return \`${childTemplate}\` }`)))
      } else {
        mapExpr = interp(withOuterBindings(hoistParams, hoistValues, mappedRowsMarkup(iterArrayExpr, iterMethod, callbackParam, `\`${childTemplate}\``)))
      }
      return `<!--${loopStartMarker(node.markerId)}-->${mapExpr}<!--${loopEndMarker(node.markerId)}-->`
    }

    case 'if-statement': {
      const consequent = recurse(node.consequent)
      const alternate = node.alternate ? recurse(node.alternate) : ''
      return interp(conditionalMarkup(transformExpr(node.condition, node.templateCondition), consequent, alternate))
    }

    case 'provider':
    case 'async':
      return node.children.map(recurse).join('')

    case 'slot':
      return ''

    default:
      return assertNever(node)
  }
}

