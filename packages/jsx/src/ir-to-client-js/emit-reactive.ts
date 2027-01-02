/**
 * Reactive attribute, text, and prop update emission.
 * Handles createEffect blocks for DOM attribute syncing, dynamic text nodes,
 * client-only expressions, and reactive component prop bindings.
 */

import ts from 'typescript'
import { type AttrMeta, type IRMetadata, isChildrenPropParam } from '../types.ts'
import { isBooleanAttr } from '../html-constants.ts'
import type { ClientJsContext } from './types.ts'
import { toHtmlAttrName, varSlotId, PROPS_PARAM, RAW_TEXT_CONTENT_ATTR } from './utils.ts'
import { claimPlanLiteral, claimWriterVarName, type ClaimSlotSpec } from './control-flow/stringify/claim-plan.ts'
import { createTemplateAwareStringProtector } from './html-template.ts'
import { DYNAMIC_ELEMENT_WRITER_KIND } from './markup-slots.ts'
import { datePlugin, DATE_METHODS } from '../date-lowering.ts'
import { toLocaleDatePlugin, foldedArgToClientJs } from '../to-locale-date-lowering.ts'
import { tsNodeToParsedExpr } from '../expression-parser.ts'
import type { LoweringMatcher } from '../lowering-registry.ts'
import { rewriteBarePropRefs } from '../prop-rewrite.ts'
import { livePropReadExpr, keepsDeclaredValue } from '../props-binding.ts'
import { clientPropsAlias } from '../generated-name-spellings.ts'
import { codeSafeStringLiteral } from '../js-string-literal.ts'

/**
 * Profile mode (#1690, SR3/SR4): the id appended to a DOM-binding effect so the
 * profiler attributes its re-runs to a source location. Keyed by `slotId` (the
 * `bf="sN"` marker) — `buildIdIndex` resolves `<Component>#binding:<slotId>`
 * from `graph.domBindings`, which carry the same slot + loc. Empty when
 * profiling is off, so the emitted effect is byte-for-byte unchanged (SR8).
 */
function bindingIdArg(ctx: ClientJsContext, slotId: string | undefined): string {
  if (!ctx.profile || !slotId) return ''
  return `, ${codeSafeStringLiteral(`${ctx.componentName}#binding:${slotId}`)}`
}

/**
 * Generate statements that write a `value` HTML ATTRIBUTE the developer
 * wrote directly on an element (`<div value={x}>`, a loop row's `<li
 * value={x}>`, …) — SSR renders that same attribute, so hydration keeping
 * it in sync is exactly the contract. Gated at runtime to elements that
 * ALREADY expose a native `.value` IDL property (`'value' in target` —
 * form controls, but also e.g. `<li value>`; the same duck-type check
 * `applyRestAttrs` uses, deliberately not a tag-name allowlist), because
 * for those `setAttribute('value', x)` only sets the INITIAL HTML
 * attribute and the live property is required after user interaction; any
 * other element falls back to a plain attribute write, which still matches
 * what SSR rendered there. Writing the live property unconditionally would
 * plant an expando SSR never had — a hydrated/SSR DOM-state divergence and a
 * hazard for anything that duck-types form controls via `'value' in el`
 * (#2716).
 *
 * A single-selection `<select>` gets one more step (#3066,
 * `select-out-of-range-selected-index`): if the assigned value matches no
 * `<option>`, the browser resolves `select.value = __val` to no selection
 * at all (`selectedIndex` -1) — but #2852 made SSR select a hidden
 * placeholder `<option value="">` (`selectedIndex` 0) for exactly this
 * case. Falling back to `selectedIndex = 0` here keeps the live post-
 * hydration state equal to what SSR already rendered, instead of the two
 * legs agreeing only visually (both blank) while their actual selection
 * state diverges. `!target.multiple && target.size <= 1` excludes list
 * boxes — mirroring `jsx-to-ir.ts`'s `isMultiSelection`, which skips the
 * SSR placeholder for EITHER `multiple` OR a `size` > 1 (a `<select
 * size={2}>` is a list box even without the `multiple` attribute): an
 * unmatched value already leaves a `multiple`/`size>1` select with nothing
 * selected on both legs (see `select-multiple-value-no-match-ssr`'s
 * docstring), so there is no placeholder to reconcile against there and
 * forcing a selection would be a behavior change of its own — checking
 * `multiple` alone would wrongly force `selectedIndex = 0` on a bare
 * `size={2}` select whose SSR leg (correctly) left nothing selected.
 *
 * NOT for the child-component-root `value` MIRROR (`emitReactivePropBindings`
 * / `emitReactiveChildProps` reflecting a named prop onto a child's root
 * element) — that mechanism has no SSR-rendered counterpart at all
 * regardless of prop name, so an attribute fallback there would itself
 * plant a fresh SSR/hydrate divergence; see `emitChildValueMirrorStatements`.
 */
function emitValueUpdateStatements(target: string, expression: string): string[] {
  return [
    `const __val = String(${expression})`,
    `if ('value' in ${target}) { if (${target}.value !== __val) { ${target}.value = __val; if (${target}.tagName === 'SELECT' && !${target}.multiple && ${target}.size <= 1 && ${target}.value !== __val) ${target}.selectedIndex = 0 } } else { ${target}.setAttribute('value', __val) }`,
  ]
}

/**
 * `value`-prop write for the CHILD-ROOT MIRROR mechanism
 * (`emitReactivePropBindings` / `emitReactiveChildProps`, both reactively
 * reflect a parent-passed NAMED PROP onto a child component's root DOM
 * element). Unlike a developer-authored `value=` attribute
 * (`emitValueUpdateStatements`), this mirror has NO SSR-rendered
 * counterpart at all — SSR never puts a `value` attribute on a child's
 * root just because the parent passed a `value` prop. So a root WITHOUT a
 * native `.value` property gets NOTHING written — not even an attribute
 * (confirmed against the oracle's structural-HTML comparison, #2716: an
 * attribute fallback here reintroduced a fresh SSR/hydrate divergence one
 * layer down from the IDL-property expando this replaces). A root that
 * already exposes `.value` (`'value' in target`, same duck-type gate as
 * the direct-attribute case) still gets the live controlled-value
 * property.
 *
 * `owner` is set where the shared effect must leave a field to the field's own
 * effect (`childValueMirror`): the statement then runs only for a root that is
 * not a field, or that no such effect has written yet.
 */
function emitChildValueMirrorStatements(target: string, expression: string, owner: string | null = null): string[] {
  const own = owner === null ? '' : ` && (!(${isEditableField(target)}) || ${owner} !== ${target})`
  return [
    `if ('value' in ${target}${own}) { ${mirrorValueWrite(target, expression)} }`,
  ]
}

/** An `<input>` or `<textarea>` whose value the reader can edit; a range input clamps its own. */
function isEditableField(target: string): string {
  return `(${target}.tagName === 'INPUT' && ${target}.type !== 'range') || ${target}.tagName === 'TEXTAREA'`
}

function mirrorValueWrite(target: string, expression: string): string {
  return `const __val = String(${expression}); if (${target}.value !== __val) ${target}.value = __val`
}

/** Where one mirrored `value` is emitted from. */
interface ValueMirrorSite {
  /** Declares `target`, when the enclosing effect queries it. */
  lookup: string[]
  target: string
  idArg: string
  alwaysMounted: boolean
  /** Slot in `__o` for the field the value's own effect has written. */
  ownerIndex: number
}

/**
 * Both halves of one child-root `value` mirror. Where the child is always
 * mounted, a field the reader can edit gets an effect of its own, so another
 * prop's change does not write the value back over what was typed, while its
 * own dependencies still do (#4372). The shared effect keeps writing any other
 * root (a `<select>` whose options may arrive later, a range input clamped to
 * `min` / `max`), and a root the child has since replaced. Elsewhere there is
 * only the shared write: an effect that ran with no child would subscribe to
 * nothing and never write the one mounted later.
 */
function childValueMirror(site: ValueMirrorSite, expression: string): { shared: string[]; own: string[] } {
  const { lookup, target, idArg, alwaysMounted } = site
  if (!alwaysMounted) return { shared: emitChildValueMirrorStatements(target, expression), own: [] }
  const owner = `__o[${site.ownerIndex}]`
  return {
    shared: emitChildValueMirrorStatements(target, expression, owner),
    own: [
      `  createEffect(() => {`,
      ...lookup.map(line => `    ${line}`),
      `    if (${target} && (${isEditableField(target)} || ${owner} === ${target})) {`,
      `      ${owner} = ${target}`,
      `      ${mirrorValueWrite(target, expression)}`,
      `    }`,
      `  }${idArg})`,
    ],
  }
}

/**
 * One prop of `emitReactiveChildProps`. `value` is the CHILD-ROOT MIRROR case,
 * not a developer-authored attribute — route it through the no-SSR-fallback
 * helper instead of `emitAttrUpdate`'s generic (attribute-fallback) dispatch;
 * see `emitChildValueMirrorStatements`'s docstring (#2716). It has its own
 * DOM-compare and consumes no dedup ordinal (#2869).
 * `mirrorSeed` (child-prop-mirror-attr-ssr) — every other prop is the
 * CHILD-ROOT MIRROR too, not an element's own attribute binding; see
 * `emitAttrUpdate`'s docstring for why only the generic/presence branches gate
 * on the child's rendered attribute, seeded once. The dedup ordinal doubles as
 * the seed slot: unique per prop here.
 */
function emitChildPropMirror(
  site: ValueMirrorSite,
  prop: ClientJsContext['reactiveChildProps'][number],
  ordinal: number,
): { shared: string[]; own: string[]; nextOrdinal: number } {
  if (toHtmlAttrName(prop.attrName) === 'value') {
    return { ...childValueMirror(site, prop.expression), nextOrdinal: ordinal }
  }
  const seed: MirrorSeed = { store: '__m', index: ordinal }
  const shared = emitDedupedAttrUpdate(site.target, prop.attrName, prop.expression, prop, ordinal, dedupGuard(ordinal), seed)
  return { shared, own: [], nextOrdinal: ordinal + 1 }
}

/** Close a mirror's shared effect, add the `value` effects, then close the store block if one is open. */
function closeMirrorBlock(lines: string[], close: string, valueEffects: string[], braced: boolean): void {
  if (valueEffects.length === 0) {
    lines.push(braced ? `${close} }` : close)
    return
  }
  lines.push(close, ...valueEffects)
  if (braced) lines.push(`  }`)
}

/** The store for the fields written by an effect of their own, declared only when there is one. */
const OWNER_STORE_DECL = 'const __o = []'

/**
 * Any other named-prop mirror of `emitReactivePropBindings`. `checked` on an
 * always mounted child is written only when it changes, so a sibling prop
 * sharing the effect does not tick a box again (#4372).
 */
function emitNamedPropMirror(target: string, prop: ClientJsContext['reactiveProps'][number], index: number): string[] {
  const seed: MirrorSeed = { store: '__m', index }
  return prop.propName === 'checked' && prop.alwaysMounted
    ? emitDedupedAttrUpdate(target, prop.propName, prop.expression, {}, index, dedupGuard(index), seed)
    : emitAttrUpdate(target, prop.propName, prop.expression, {}, seed)
}

/** The stores `emitReactivePropBindings` declares around its effect. */
function propBindingStores(props: ClientJsContext['reactiveProps']): string[] {
  const seeded = props.some(prop => prop.propName !== 'selected' && prop.propName !== 'value')
  const deduped = props.some(prop => prop.propName === 'checked' && prop.alwaysMounted)
  const owned = props.some(prop => prop.propName === 'value' && prop.alwaysMounted)
  return [
    ...(seeded ? [MIRROR_SEED_STORE_DECL] : []),
    ...(deduped ? [DEDUP_STORE_DECL] : []),
    ...(owned ? [OWNER_STORE_DECL] : []),
  ]
}

/**
 * Generate JS statements to update a DOM attribute reactively.
 * Centralizes the attribute-type dispatch (value, class, boolean, presence, generic)
 * so that new AttrMeta flags are handled in one place.
 *
 * Per-kind WRITE dispatch only — an effect body must never call this
 * directly, only through `emitDedupedAttrUpdate` below (#2869).
 *
 * `mirrorSeed` (child-prop-mirror-attr-ssr): set only by the two
 * CHILD-ROOT MIRROR callers (`emitReactivePropBindings` /
 * `emitReactiveChildProps`) writing a parent-passed named prop onto a
 * child component's root element, never for an element's OWN attribute
 * binding. Unlike a developer-authored attribute on an element the
 * compiler controls, this mirror has no way to know whether the CHILD
 * actually renders `attrName` at all — the child may consume the prop as
 * text, a class token, or not render it anywhere, in which case SSR never
 * emits the attribute and an unconditional write here would plant one
 * hydration alone created (the exact defect `child-prop-mirror-attr-ssr`
 * tracked). So the generic/presence branches gate on whether the child's
 * OWN render (SSR markup, or the child's own template on a client mount)
 * put the attribute there — never CREATING an attribute SSR wouldn't have.
 *
 * The answer is read from the DOM ONCE, on the effect's first run, and
 * remembered in the caller's `MIRROR_SEED_STORE_DECL` slot
 * (`__m[i] ??= target.hasAttribute(name)`), never re-read: this branch's
 * own `removeAttribute` (value went `null`) is what would flip a live
 * `hasAttribute` read to `false`, and a live gate would then ratchet a
 * one-time removal into a permanent stop — a forwarded prop that goes
 * `null` and back would never be re-applied. Seeding once keeps the
 * decision about the CHILD, not about the mirror's own last write.
 * `class`/`value`/boolean stay ungated: `class` mirrors an established,
 * separately-relied-on forwarding convention (icon components), and
 * `value`/boolean already have their own no-SSR-fallback handling
 * (`emitChildValueMirrorStatements`, #2716) this flag doesn't touch.
 */
export function emitAttrUpdate(
  target: string,
  attrName: string,
  expression: string,
  meta: AttrMeta,
  mirrorSeed: MirrorSeed | null = null,
): string[] {
  if (attrName === RAW_TEXT_CONTENT_ATTR) {
    // A `<style>` / `<script>` / `<textarea>` / `<title>` whose text has no
    // comment marker to find (#3910). The value is the children rendered the
    // way SSR rendered them (HTML-escaped for RCDATA, the raw text encoding
    // for `<style>` / `<script>`, #3934), so assigning it through `innerHTML`
    // re-parses it in the element's own raw-text / RCDATA mode and leaves the
    // same DOM text SSR produced; neither form can end the element early.
    return [`${target}.innerHTML = String(${expression})`]
  }
  const htmlName = toHtmlAttrName(attrName)
  if (attrName === 'dangerouslySetInnerHTML' || htmlName === 'dangerouslySetInnerHTML') {
    // `{ __html }` is not an attribute — it replaces the element's content.
    // Assign `innerHTML` (raw, intentional escape hatch) to mirror the SSR
    // adapters' native `dangerouslySetInnerHTML` handling instead of
    // stringifying the object into a bogus attribute.
    return [
      `{ const __v = ${expression}; ${target}.innerHTML = __v != null && __v.__html != null ? String(__v.__html) : '' }`,
    ]
  }
  if (htmlName === 'style') {
    return [
      `{ const __v = styleToCss(${expression}); if (__v != null) ${target}.setAttribute('style', __v); else ${target}.removeAttribute('style') }`,
    ]
  }
  if (htmlName === 'class') {
    return [
      `{ const __v = ${expression}; if (__v != null) ${target}.setAttribute('class', String(__v)); else ${target}.removeAttribute('class') }`,
    ]
  }
  if (htmlName === 'value') {
    return emitValueUpdateStatements(target, expression)
  }
  if (isBooleanAttr(htmlName)) {
    // CHILD-ROOT MIRROR case (`mirrorSeed` set): same reasoning as the
    // `presenceOrUndefined`/generic branches below — a boolean-IDL name
    // like `open`/`checked` is only a REAL property on the elements that
    // natively expose it (`<details>`, `<dialog>`, form controls); the
    // compiler can't know whether the CHILD's own root is one of those or
    // an ordinary `<div>` that merely happens to receive a prop sharing
    // that name. An unconditional `target.open = …` plants a live DOM
    // property SSR never had (and never reflects to a visible attribute
    // on a plain element), so gate it the same way: seed once from
    // whether the child's OWN render already put the attribute there.
    if (mirrorSeed) {
      return [`if (${mirrorSeedGate(mirrorSeed, target, htmlName)}) ${target}.${htmlName} = !!(${expression})`]
    }
    return [`${target}.${htmlName} = !!(${expression})`]
  }
  if (meta.presenceOrUndefined) {
    // aria-* requires explicit "true" value per WAI-ARIA spec
    const attrVal = htmlName.startsWith('aria-') ? 'true' : ''
    if (mirrorSeed) {
      return [
        `if (${mirrorSeedGate(mirrorSeed, target, htmlName)}) { if (${expression}) ${target}.setAttribute('${htmlName}', '${attrVal}'); else ${target}.removeAttribute('${htmlName}') }`,
      ]
    }
    return [
      `if (${expression}) ${target}.setAttribute('${htmlName}', '${attrVal}')`,
      `else ${target}.removeAttribute('${htmlName}')`,
    ]
  }
  const write = emitStringAttrWrite(target, htmlName, expression, meta.skipSameValueWrite === true)
  if (mirrorSeed) {
    return [`if (${mirrorSeedGate(mirrorSeed, target, htmlName)}) ${write}`]
  }
  return [write]
}

/**
 * The plain string-attribute write. With `skipSame` (see
 * `AttrMeta.skipSameValueWrite`) the value the element already holds is not
 * assigned again: SSR markup and branch templates carry it, and the effect's
 * first run would otherwise navigate an `<iframe>` a second time (#4209).
 */
function emitStringAttrWrite(target: string, htmlName: string, expression: string, skipSame: boolean): string {
  const set = `${target}.setAttribute('${htmlName}', String(__v));`
  const write = skipSame
    ? `{ if (${target}.getAttribute('${htmlName}') !== String(__v)) ${set} }`
    : set
  return `{ const __v = ${expression}; if (__v != null) ${write} else ${target}.removeAttribute('${htmlName}') }`
}

/**
 * Last-value store every deduped attribute write in one emitting block
 * shares — `const __l = []`, declared ONCE in the block that creates the
 * effect(s), so the effect closure (a stable object across its own reruns)
 * captures it and no other effect can see it. Each binding owns a fixed
 * numeric ordinal into it. The lazy row graph (`control-flow/stringify/
 * lazy-row.ts`) declares the same `__l` from the reconciler's `entry.last`
 * instead — `applyItem` / `applyOuter` are separate invocations with no
 * closure of their own to own the array — but the guard, the temp name,
 * the ordinal scheme and the record-after-write rule below are shared with
 * it (#2869).
 */
export const DEDUP_STORE_DECL = 'const __l = []'

/**
 * Per-effect store for the child-root mirror's seeded presence answers
 * (`emitAttrUpdate`'s `mirrorSeed`) — `const __m = []`, declared once in
 * the block that creates the mirror effect, indexed by the prop's ordinal
 * within that effect.
 */
export const MIRROR_SEED_STORE_DECL = 'const __m = []'

/** Where one mirrored prop keeps its seeded "does the child render this attribute?" answer. */
export interface MirrorSeed {
  /** The store variable declared by `MIRROR_SEED_STORE_DECL` in the enclosing block. */
  store: string
  /** This prop's slot in that store — unique within the effect. */
  index: number
}

/** The seeded gate: read `hasAttribute` on the first run only, then reuse the answer. */
function mirrorSeedGate(seed: MirrorSeed, target: string, htmlName: string): string {
  return `${seed.store}[${seed.index}] ??= ${target}.hasAttribute('${htmlName}')`
}

/**
 * `__l`-backed dedup test. `in` (not a truthiness check) so a legitimately
 * `undefined` value still records and still writes once; `!(N in __l)` on
 * the first run is what makes the first write unconditional — the same
 * "dedup, no trust-first-run" contract `claim-slots.ts` documents for
 * 'markup' slots. Moved here from `control-flow/stringify/lazy-row.ts`
 * so the eager paths below and the lazy row graph share one guard (#2869).
 */
export function dedupGuard(ordinal: number): string {
  return `!(${ordinal} in __l) || !Object.is(__l[${ordinal}], __x)`
}

/**
 * The ONLY way an effect body should write a reactive attribute (#2869).
 * Wraps `emitAttrUpdate`'s per-kind write in a previous-value guard:
 * compute once into `__x`, write only when `guard` holds, then record
 * `__x` into `__l[ordinal]` whether or not the write happened, so the
 * stored value always tracks the latest computation. Without this, every
 * rerun of a shared effect — a keyed row's fused effect (#2869's report),
 * or even a plain per-slot effect covering two attrs on one element — rewrote
 * every attribute in it on every rerun, no matter which binding actually
 * changed. `untrack()` cannot fix this on its own: it only suppresses
 * dependency REGISTRATION for the read inside it, not re-execution of the
 * surrounding effect when an unrelated sibling binding legitimately changes
 * — so an `<iframe srcdoc={untrack(...)}>` kept reloading every time a
 * sibling attribute in the same row effect changed.
 *
 * Self-contained block: `__x` (and `emitAttrUpdate`'s own `__v` / bare
 * `const __val`) never leak into the caller's scope, so several bindings
 * can sit in one effect body without a wrapper block of their own.
 *
 * Compares the RAW value, exactly like the lazy-row path always has: an
 * object-valued `style` / `dangerouslySetInnerHTML` is a fresh object per
 * run and simply keeps writing as before (no regression, no gain — a
 * follow-up could compare the coerced value instead).
 *
 * `guard` is overridable for the lazy row graph's `__seed`-run DOM
 * read-compare (`__seed ? <DOM read-compare> : <dedupGuard>`) and `null`
 * for its `createRow` (fresh clone: write unconditionally, still record).
 */
export function emitDedupedAttrUpdate(
  target: string,
  attrName: string,
  expression: string,
  meta: AttrMeta,
  ordinal: number,
  guard: string | null = dedupGuard(ordinal),
  mirrorSeed: MirrorSeed | null = null,
): string[] {
  const write = emitAttrUpdate(target, attrName, '__x', meta, mirrorSeed)
  const lines = [`{ const __x = ${expression}`]
  if (guard) {
    lines.push(`if (${guard}) {`)
    for (const stmt of write) lines.push(`  ${stmt}`)
    lines.push(`}`)
  } else {
    lines.push(...write)
  }
  lines.push(`__l[${ordinal}] = __x }`)
  return lines
}

/**
 * Rewrite destructured prop names in an expression to `(props.xxx ?? default)`.
 * Only applies when the component uses destructured props (not props.xxx style).
 *
 * Delegates the actual walk to `rewriteBarePropRefs` (`prop-rewrite.ts`) — the
 * one AST walk in the compiler that already distinguishes a VALUE reference
 * from an object-literal key, a property-access name, a shorthand property,
 * or a name shadowed by an inner binding (`items.map((tag) => tag.x)`).
 * This function used to run its own `\btag\b`-style regex over the raw
 * expression text with no such distinction, so `queryHref(base, { tag: tag })`
 * rewrote the KEY too (`{ _p.tag: _p.tag }`, a syntax error) — #2741.
 *
 * No `usage`/`usedAsCondition` is passed to `livePropReadExpr`: an attribute
 * read is never a loop-array source or a conditional guard, so only the
 * explicit destructure default applies here. The result survives the later
 * whole-init-body rewrite (`rewriteDestructuredPropReads`) untouched — the
 * `.name` slot of the `_p.x` it produces is a non-value position.
 */
export function rewriteDestructuredPropsInExpr(expr: string, ctx: ClientJsContext): string {
  if (ctx.propsObjectName) return expr

  const propNames = new Set<string>()
  const propAliases = new Map<string, string>()
  const propsByName = new Map<string, ClientJsContext['propsParams'][number]>()
  for (const prop of ctx.propsParams) {
    if (isChildrenPropParam(prop) || !keepsDeclaredValue(prop)) continue
    propNames.add(prop.name)
    propsByName.set(prop.name, prop)
    // `_p` is always keyed by the caller-facing name (#2524 CSR half).
    if (prop.sourceName && prop.sourceName !== prop.name) propAliases.set(prop.name, prop.sourceName)
  }
  if (propNames.size === 0) return expr

  const propsName = clientPropsAlias(ctx.generatedNameSpellings) ?? PROPS_PARAM
  const replacementFor = (localName: string): string => {
    const prop = propsByName.get(localName)
    if (!prop) return `${propsName}.${localName}`
    return livePropReadExpr(prop, undefined, false, undefined, propsName)
  }

  // Parenthesized so an object-literal or arrow-function expression parses
  // standalone — same convention `applyScopedPropRefRewrite` itself uses.
  const sourceFile = ts.createSourceFile('__bf_reactive_expr.ts', `(${expr}\n)`, ts.ScriptTarget.Latest, true)
  return rewriteBarePropRefs(expr, sourceFile, propNames, undefined, propAliases, replacementFor) ?? expr
}

/**
 * Bind `datePlugin`'s matcher (#2292) for this component's reactive-text
 * emission. Reads the same four `EvidenceMetadata` fields
 * (`rich-type-evidence.ts`) `jsx-to-ir.ts`'s `getDateLoweringMatcher` reads
 * off the analyzer for the STATIC template path, so a prop-method call
 * re-evaluated inside a `createEffect` lowers to the `date` helper under
 * the exact same evidence the static template and every SSR adapter use.
 * `ctx.propsType` is optional on `ClientJsContext` (threaded through only
 * for this purpose, `index.ts`'s `createContext`); a context predating
 * #2292 — or a hand-built test fixture — simply carries no Date evidence,
 * so this returns null and callers emit the expression unchanged.
 */
function getReactiveDateLoweringMatcher(ctx: ClientJsContext): LoweringMatcher | null {
  if (!ctx.propsType) return null
  const metadataSlice: Pick<IRMetadata, 'propsType' | 'propsObjectName' | 'propsParams' | 'typeDefinitions'> = {
    propsType: ctx.propsType,
    propsObjectName: ctx.propsObjectName,
    propsParams: ctx.propsParams,
    typeDefinitions: ctx.typeDefinitions ?? [],
  }
  return datePlugin.prepare(metadataSlice as unknown as IRMetadata)
}

/** `getReactiveDateLoweringMatcher`'s twin for `toLocaleDatePlugin` (#2324 slice 2). */
function getReactiveToLocaleMatcher(ctx: ClientJsContext): LoweringMatcher | null {
  if (!ctx.propsType) return null
  const metadataSlice: Pick<IRMetadata, 'propsType' | 'propsObjectName' | 'propsParams' | 'typeDefinitions'> = {
    propsType: ctx.propsType,
    propsObjectName: ctx.propsObjectName,
    propsParams: ctx.propsParams,
    typeDefinitions: ctx.typeDefinitions ?? [],
  }
  return toLocaleDatePlugin.prepare(metadataSlice as unknown as IRMetadata)
}

/**
 * Reactive-path counterpart to `jsx-to-ir.ts`'s `lowerToLocaleDateCalls`
 * (#2324 slice 2): rewrite a literal-locale `toLocaleDateString` call the
 * SAME `toLocaleDatePlugin` matcher claims to `formatDate(recv, pattern,
 * tz)` with the build-time-frozen pattern, for the same two reasons as the
 * `date` rewrite above — the hydrated prop is an ISO STRING (a raw
 * `.toLocaleDateString()` on it throws), and the client must render the
 * frozen pattern, not the browser's own ICU output.
 */
function lowerToLocaleCallsInReactiveExpr(expr: string, matcher: LoweringMatcher | null): string {
  if (!matcher) return expr
  let sourceFile: ts.SourceFile
  try {
    sourceFile = ts.createSourceFile('__reactive_expr__.ts', `(${expr});`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  } catch {
    return expr
  }
  const stmt = sourceFile.statements[0]
  if (!stmt || !ts.isExpressionStatement(stmt)) return expr
  const root = ts.isParenthesizedExpression(stmt.expression) ? stmt.expression.expression : stmt.expression

  const candidates: ts.CallExpression[] = []
  const visit = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      n.arguments.length === 2 &&
      ts.isPropertyAccessExpression(n.expression) &&
      !n.expression.questionDotToken &&
      n.expression.name.text === 'toLocaleDateString'
    ) {
      candidates.push(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(root)
  if (candidates.length === 0) return expr

  const { protect, restore, replaceProtectedCall } = createTemplateAwareStringProtector()
  let result = protect(expr)
  for (const call of candidates) {
    const propAccess = call.expression as ts.PropertyAccessExpression
    const node = matcher(
      tsNodeToParsedExpr(propAccess),
      call.arguments.map((a) => tsNodeToParsedExpr(a)),
    )
    if (!node || node.kind !== 'helper-call' || node.helper !== 'format_date') continue
    const [, patternArg, tzArg, namesArg] = node.args
    if (!patternArg || tzArg?.kind !== 'literal') continue
    const localeText = call.arguments[0].getText(sourceFile)
    const patternJs = foldedArgToClientJs(patternArg, localeText)
    if (patternJs === null) continue
    // The names table (#2334) — omitted when empty, same as the static path.
    let namesJs: string | null = null
    if (namesArg && !(namesArg.kind === 'array-literal' && namesArg.elements.length === 0)) {
      namesJs = foldedArgToClientJs(namesArg, localeText)
      if (namesJs === null) continue
    }
    const receiverText = propAccess.expression.getText(sourceFile)
    const matchText = call.getText(sourceFile)
    // The call text contains string literals (placeholders in the protected
    // haystack) — go through the protector's stash-verified matcher, same
    // as the static-path rewrite in jsx-to-ir.ts.
    result = replaceProtectedCall(
      result,
      matchText,
      () =>
        `formatDate(${receiverText}, ${patternJs}, ${codeSafeStringLiteral(String(tzArg.value))}${namesJs !== null ? `, ${namesJs}` : ''})`,
    )
  }
  return restore(result)
}

/**
 * Reactive-path counterpart to `jsx-to-ir.ts`'s `lowerDateCalls` (#2292):
 * without this, a Date-typed prop's catalogued accessor call re-evaluated
 * inside `createEffect` (the Solid-style wrap-by-default fallback for any
 * expression containing a function call, #937) still called the RAW
 * `.toISOString()` / etc. on the hydrated STRING prop value and threw —
 * the static template alone wasn't enough to fix hydration.
 *
 * `expr` here (`IRExpression.expr`, threaded through
 * `ctx.dynamicElements`) is ALREADY the bare-identifier source form the
 * SAME `createEffect` body closes over via the destructured-prop shim
 * (`const createdAt = _p.createdAt ?? {}` at the top of `init()`) — so
 * unlike the static-template path, the receiver does NOT need a `_p.`
 * prefix: swapping the raw call for `date(<receiver>, "<op>")` is enough.
 *
 * No live `ts.Node` survives into this phase (`expr` is a plain string),
 * so this re-parses it fresh via `ts.createSourceFile` — the same
 * technique `expression-parser.ts`'s `parseExpression` uses — rather than
 * a regex scan (per CLAUDE.md's structural-parsing rule): every candidate
 * span comes from walking the freshly-parsed AST, and `matcher(...)` is
 * the SAME `datePlugin` matcher the static path and every SSR adapter
 * bind, so a call lowers here iff it would lower there too.
 */
function lowerDateCallsInReactiveExpr(expr: string, matcher: LoweringMatcher | null): string {
  if (!matcher) return expr
  let sourceFile: ts.SourceFile
  try {
    sourceFile = ts.createSourceFile('__reactive_expr__.ts', `(${expr});`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  } catch {
    return expr
  }
  const stmt = sourceFile.statements[0]
  if (!stmt || !ts.isExpressionStatement(stmt)) return expr
  const root = ts.isParenthesizedExpression(stmt.expression) ? stmt.expression.expression : stmt.expression

  const candidates: ts.CallExpression[] = []
  const visit = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      n.arguments.length === 0 &&
      ts.isPropertyAccessExpression(n.expression) &&
      !n.expression.questionDotToken &&
      DATE_METHODS.has(n.expression.name.text)
    ) {
      candidates.push(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(root)
  if (candidates.length === 0) return expr

  // Template-aware: protect quoted strings AND template-literal static
  // segments (leaving `${…}` interpolations exposed) so the non-global
  // `.replace` can't rewrite a backtick constant that coincidentally
  // matches the call text before the real call site (Copilot review, #2294).
  const { protect, restore } = createTemplateAwareStringProtector()
  let result = protect(expr)
  for (const call of candidates) {
    const propAccess = call.expression as ts.PropertyAccessExpression
    const node = matcher(tsNodeToParsedExpr(propAccess), [])
    if (!node || node.kind !== 'helper-call' || node.helper !== 'date') continue
    const op = propAccess.name.text
    const receiverText = propAccess.expression.getText(sourceFile)
    const matchText = call.getText(sourceFile)
    // Replacer-function form: a `$` sequence in `receiverText` would
    // otherwise be reinterpreted as a `String.replace` pattern token and
    // corrupt the output (repo precedent, #2285).
    result = result.replace(matchText, () => `date(${receiverText}, "${op}")`)
  }
  return restore(result)
}

/**
 * Bind both catalogued-lowering rewrites (#2292 Date accessors, #2324
 * literal-locale `toLocaleDateString`) once per emit pass, composed into a
 * single `(expr) => expr` function — identity when this context carries no
 * Date evidence (`ctx.propsType` unset). Shared by every reactive-emission
 * site so a catalogued method call re-evaluated at hydrate routes through
 * the same runtime helper the static template lowering uses, instead of
 * splicing the raw call verbatim against a JSON-de-riched receiver
 * (#2640/#2641 — the `/* @client *\/`-expression and reactive-attribute
 * sites used to skip this; `emitDynamicTextUpdates` below is the original,
 * always-correct site this generalizes).
 */
function makeCataloguedCallLowerer(ctx: ClientJsContext): (expr: string) => string {
  const dateMatcher = getReactiveDateLoweringMatcher(ctx)
  const toLocaleMatcher = getReactiveToLocaleMatcher(ctx)
  if (!dateMatcher && !toLocaleMatcher) return (expr) => expr
  return (expr) => lowerToLocaleCallsInReactiveExpr(lowerDateCallsInReactiveExpr(expr, dateMatcher), toLocaleMatcher)
}

/** Emit createEffect blocks that update text nodes for reactive expressions. */
export function emitDynamicTextUpdates(lines: string[], ctx: ClientJsContext): void {
  const lower = makeCataloguedCallLowerer(ctx)
  // Group elements by expression to consolidate effects with same dependencies
  const byExpression = new Map<string, typeof ctx.dynamicElements>()
  for (const elem of ctx.dynamicElements) {
    const key = elem.expression
    if (!byExpression.has(key)) {
      byExpression.set(key, [])
    }
    byExpression.get(key)!.push(elem)
  }

  for (const [rawExpr, elems] of byExpression) {
    const expr = lower(rawExpr)
    // Separate conditional vs non-conditional elements
    const conditionalElems = elems.filter(e => e.insideConditional)
    const normalElems = elems.filter(e => !e.insideConditional)

    if (normalElems.length > 0 || conditionalElems.length > 0) {
      const __textSlot = (normalElems[0] ?? conditionalElems[0])?.slotId

      // Non-conditional elements: ONE claimed 'markup' writer covering every
      // slot this expression feeds (slot unification A3, row-level claim at
      // `__scope` — spec/slot-unification.md §3(a)/§5-A3). 'markup' (not
      // 'text') because the value may be a live Node (e.g. a JSX-returning
      // call like `{themeLogo(id)}`) — the writer splices a Node in by
      // identity, exactly the contract `__bfText` used to provide (#1663).
      // The kind is a named constant so the initial-render side
      // (`markup-slots.ts` → `escapeTextOrMarkup`) reads the same decision.
      let writer = ''
      if (normalElems.length > 0) {
        const slots: ClaimSlotSpec[] = normalElems.map(elem => ({ id: elem.slotId, kind: DYNAMIC_ELEMENT_WRITER_KIND, path: [] }))
        writer = claimWriterVarName(slots, varSlotId)
        lines.push(`  const ${writer} = lazySlots(__scope, ${claimPlanLiteral(slots)})`)
      }

      lines.push(`  createEffect(() => {`)
      if (normalElems.length > 0) {
        // Expression is always evaluated for non-conditional elements
        lines.push(`    const __val = ${expr}`)
        // `escapeTextOrNode`: `writeMarkup` inserts a string via
        // `innerHTML =`, which — unlike the plain `Text.nodeValue =`
        // assignment the initial SSR/CSR TEMPLATE's `escapeText(${expr})`
        // was standing in for — DOES interpret HTML, so a raw un-escaped
        // string here is an injection/byte-parity gap; a live Node (this
        // expression may return one) must pass through untouched instead.
        for (const elem of normalElems) {
          lines.push(`    ${writer}('${elem.slotId}', escapeTextOrNode(__val))`)
        }
        // Conditional elements: deferred from slot unification A3 — see
        // `__bfText`'s docstring for why. `insert()` may swap the branch's
        // DOM independently of this effect's own reruns, and a cached claim
        // door's dedup state would go stale across that swap (unlike the
        // 'text'-kind conditional cases elsewhere in the compiler, this
        // slot's value may be a live Node, so it can't reuse the "just
        // re-claim fresh every run" trick those use — a fresh 'markup'
        // claim's dedup state always starts empty, so re-claiming per-run
        // would throw away the unchanged-value skip on every single run).
        // Keeps `$t` + `__bfText`.
        for (const elem of conditionalElems) {
          const v = varSlotId(elem.slotId)
          lines.push(`    const [__el_${v}] = $t(__scope, '${elem.slotId}')`)
          lines.push(`    __bfText(__el_${v}, __val)`)
        }
      } else {
        // Only conditional elements — evaluate expression unconditionally
        // to maintain reactive subscriptions even when the DOM element hasn't
        // been created yet by insert(). Without this, the effect loses all
        // subscriptions when the text node doesn't exist and never re-runs.
        // Use try-catch because the expression may access a property of the
        // conditional guard variable (e.g., prev.title where prev may be
        // undefined when the condition is false).
        lines.push(`    let __val`)
        lines.push(`    try { __val = ${expr} } catch { return }`)
        for (const elem of conditionalElems) {
          const v = varSlotId(elem.slotId)
          lines.push(`    const [__el_${v}] = $t(__scope, '${elem.slotId}')`)
          lines.push(`    __bfText(__el_${v}, __val)`)
        }
      }
      lines.push(`  }${bindingIdArg(ctx, __textSlot)})`)
      lines.push('')
    }
  }
}

/**
 * Emit createEffect blocks for `@client` expressions. Slot unification A3:
 * these are ordinary claimed 'text' slots now (never Node-valued — `@client`
 * only ever evaluates a plain expression), one writer per slot at `__scope`,
 * replacing `updateClientMarker`'s full-tree rescan + zero-width-space
 * managed-node marker (no longer needed: a claimed Text node's identity is
 * already known, so there's nothing to disambiguate from other content).
 */
export function emitClientOnlyExpressions(lines: string[], ctx: ClientJsContext): void {
  const lower = makeCataloguedCallLowerer(ctx)
  for (const elem of ctx.clientOnlyElements) {
    // Slot unification Step B: `elem.elidedPath`, when present, was proven
    // safe by `client-only-elision.ts` before this pass ran — use the real
    // position-based path and skip the marker-scan fallback entirely.
    const slots: ClaimSlotSpec[] = elem.elidedPath
      ? [{ id: elem.slotId, kind: 'text', path: elem.elidedPath, markerless: true }]
      : [{ id: elem.slotId, kind: 'text', path: [] }]
    const writer = claimWriterVarName(slots, varSlotId)
    lines.push(`  // @client: ${elem.slotId}`)
    lines.push(`  { const ${writer} = lazySlots(__scope, ${claimPlanLiteral(slots)})`)
    lines.push(`  createEffect(() => {`)
    lines.push(`    ${writer}('${elem.slotId}', ${lower(elem.expression)})`)
    lines.push(`  }${bindingIdArg(ctx, elem.slotId)}) }`)
    lines.push('')
  }
}

/** Emit createEffect blocks that sync reactive attribute values (class, value, checked, etc.). */
export function emitReactiveAttributeUpdates(lines: string[], ctx: ClientJsContext): void {
  if (ctx.reactiveAttrs.length > 0) {
    const lower = makeCataloguedCallLowerer(ctx)
    const attrsBySlot = new Map<string, typeof ctx.reactiveAttrs>()
    for (const attr of ctx.reactiveAttrs) {
      if (!attrsBySlot.has(attr.slotId)) {
        attrsBySlot.set(attr.slotId, [])
      }
      attrsBySlot.get(attr.slotId)!.push(attr)
    }

    for (const [slotId, attrs] of attrsBySlot) {
      const v = varSlotId(slotId)
      lines.push(`  { ${DEDUP_STORE_DECL}`)
      lines.push(`  createEffect(() => {`)
      lines.push(`    if (_${v}) {`)
      let ordinal = 0
      for (const attr of attrs) {
        // Catalogued-lowering MUST run before the bare-prop-name rewrite:
        // the matcher needs the source-form receiver (a bare identifier or
        // `props.x`), the exact two shapes `resolveReceiverType` supports —
        // same ordering `jsx-to-ir.ts`'s static-template path documents.
        const expression = rewriteDestructuredPropsInExpr(lower(attr.expression), ctx)
        for (const stmt of emitDedupedAttrUpdate(`_${v}`, attr.attrName, expression, attr, ordinal++)) {
          lines.push(`      ${stmt}`)
        }
      }
      lines.push(`    }`)
      lines.push(`  }${bindingIdArg(ctx, slotId)}) }`)
      lines.push('')
    }
  }
}

/** Emit createEffect to update component element attributes when signal/memo values change. */
export function emitReactivePropBindings(lines: string[], ctx: ClientJsContext): void {
  if (ctx.reactiveProps.length > 0) {
    lines.push('')
    lines.push(`  // Reactive prop bindings`)
    // The generic named-prop mirror AND the boolean-IDL mirror below both
    // seed their presence answer once per prop (`emitAttrUpdate`'s
    // `mirrorSeed`) — same CHILD-ROOT MIRROR reasoning `emitAttrUpdate`'s
    // docstring gives for `emitReactiveChildProps`'s identical boolean
    // branch: the compiler can't know whether this slot's root is one of
    // the elements that natively expose e.g. `open`/`checked`, so an
    // unconditional `target.open = …` here would plant a live DOM property
    // SSR never rendered (`child-prop-mirror-attr-ssr`). The store is
    // declared only when some prop takes one of those two paths, so
    // effects made of `selected` / `value` mirrors alone keep their shape.
    const stores = propBindingStores(ctx.reactiveProps)
    if (stores.length > 0) lines.push(`  { ${stores.join('; ')}`)
    const valueEffects: string[] = []
    lines.push(`  createEffect(() => {`)
    let seedIndex = 0

    const propsBySlot = new Map<string, typeof ctx.reactiveProps>()
    for (const prop of ctx.reactiveProps) {
      if (!propsBySlot.has(prop.slotId)) {
        propsBySlot.set(prop.slotId, [])
      }
      propsBySlot.get(prop.slotId)!.push(prop)
    }

    for (const [slotId, props] of propsBySlot) {
      // The component's own `comment: true` root child IS `__scope` — no
      // `$c` ref was declared for it (element-refs.ts), so reference
      // `__scope` directly instead of a `_sN` var that doesn't exist
      // (#2649, see `ClientJsContext.commentScopeRootSlotId`'s docstring).
      const ref = slotId === ctx.commentScopeRootSlotId ? '__scope' : `_${varSlotId(slotId)}`
      lines.push(`    if (${ref}) {`)
      for (const prop of props) {
        const value = prop.expression
        if (prop.propName === 'selected') {
          if (prop.componentName === 'TabsContent') {
            lines.push(`      ${ref}.setAttribute('data-state', ${value} ? 'active' : 'inactive')`)
            lines.push(`      if (${value}) {`)
            lines.push(`        ${ref}.classList.remove('hidden')`)
            lines.push(`      } else {`)
            lines.push(`        ${ref}.classList.add('hidden')`)
            lines.push(`      }`)
          } else {
            // Update data-state and aria-selected attributes.
            // Visual styling is driven by CSS data-[state=active/inactive]: selectors.
            lines.push(`      ${ref}.setAttribute('aria-selected', String(${value}))`)
            lines.push(`      ${ref}.setAttribute('data-state', ${value} ? 'active' : 'inactive')`)
            lines.push(`      ${ref}.setAttribute('tabindex', ${value} ? '0' : '-1')`)
          }
        // Use DOM property assignment for value and boolean attrs, but only
        // on genuine form controls — see `emitChildValueMirrorStatements`'s
        // docstring (#2716). `ref` here is a named prop's MIRROR target
        // element (a child component's arbitrary root), not necessarily a
        // form control, and this mirror has no SSR-rendered counterpart to
        // fall back to.
        // Boolean attrs (disabled, checked, etc.) treat any attribute presence as
        // truthy, so setAttribute('disabled', 'false') still disables the element.
        } else if (prop.propName === 'value') {
          const idArg = bindingIdArg(ctx, prop.slotId)
          const site = { lookup: [], target: ref, idArg, alwaysMounted: prop.alwaysMounted, ownerIndex: valueEffects.length }
          const mirror = childValueMirror(site, value)
          for (const stmt of mirror.shared) lines.push(`      ${stmt}`)
          valueEffects.push(...mirror.own)
        } else {
          // Generic AND boolean-IDL named-prop mirror alike
          // (child-prop-mirror-attr-ssr): `mirrorSeed` restricts the write
          // to when the child's OWN render already put the
          // `${prop.propName}` attribute on `ref` — see `emitAttrUpdate`'s
          // docstring, which dispatches boolean-IDL names (`open`,
          // `checked`, …) to its own gated branch internally. Routed
          // through the shared dispatcher instead of a hand-rolled
          // `target.x = !!(...)` / `setAttribute` so this and
          // `emitReactiveChildProps`'s identical mirror share one
          // implementation of the gate — a second hand-rolled boolean
          // write here previously bypassed it entirely
          // (child-prop-mirror-attr-ssr reopened via this parallel path).
          for (const stmt of emitNamedPropMirror(ref, prop, seedIndex++)) lines.push(`      ${stmt}`)
        }
      }
      lines.push(`    }`)
    }

    closeMirrorBlock(lines, `  }${bindingIdArg(ctx, ctx.reactiveProps[0]?.slotId)})`, valueEffects, stores.length > 0)
  }
}

/** Emit createEffect to update child component DOM attributes when parent props change. */
export function emitReactiveChildProps(lines: string[], ctx: ClientJsContext): void {
  if (ctx.reactiveChildProps.length > 0) {
    lines.push('')
    lines.push(`  // Reactive child component props`)
    const owned = ctx.reactiveChildProps.some(prop => prop.alwaysMounted && toHtmlAttrName(prop.attrName) === 'value')
    lines.push(`  { ${[DEDUP_STORE_DECL, MIRROR_SEED_STORE_DECL, ...(owned ? [OWNER_STORE_DECL] : [])].join('; ')}`)
    lines.push(`  createEffect(() => {`)

    const propsByComponent = new Map<string, typeof ctx.reactiveChildProps>()
    for (const prop of ctx.reactiveChildProps) {
      const key = `${prop.componentName}_${prop.slotId ?? '__scope'}`
      if (!propsByComponent.has(key)) {
        propsByComponent.set(key, [])
      }
      propsByComponent.get(key)!.push(prop)
    }

    let ordinal = 0
    const valueEffects: string[] = []
    for (const [, props] of propsByComponent) {
      const first = props[0]
      // The component's own `comment: true` root child IS `__scope` — query
      // it directly rather than through `$c`, which cannot tell "I already
      // am this slot" apart from a coincidentally-matching descendant
      // (#2649, see `ClientJsContext.commentScopeRootSlotId`'s docstring).
      const isCommentRoot = first.slotId !== null && first.slotId === ctx.commentScopeRootSlotId
      const varSuffix = first.slotId ? varSlotId(first.slotId).replace(/-/g, '_') : first.componentName
      const varName = isCommentRoot ? '__scope' : `__${first.componentName}_${varSuffix}El`
      const lookup = isCommentRoot ? [] : [`const [${varName}] = $c(__scope, '${first.slotId ?? first.componentName}')`]
      for (const line of lookup) lines.push(`    ${line}`)
      lines.push(`    if (${varName}) {`)
      for (const prop of props) {
        const idArg = bindingIdArg(ctx, first.slotId ?? undefined)
        const site = { lookup, target: varName, idArg, alwaysMounted: prop.alwaysMounted, ownerIndex: valueEffects.length }
        const mirror = emitChildPropMirror(site, prop, ordinal)
        ordinal = mirror.nextOrdinal
        for (const stmt of mirror.shared) lines.push(`      ${stmt}`)
        valueEffects.push(...mirror.own)
      }
      lines.push(`    }`)
    }

    closeMirrorBlock(lines, `  }${bindingIdArg(ctx, ctx.reactiveChildProps[0]?.slotId ?? undefined)})`, valueEffects, true)
  }
}
