/**
 * Stringify LoopPlan variants to source lines.
 *
 * Output shapes:
 *
 *   PlainLoopPlan, no reactive effects (single-line renderItem):
 *     <indent>mapArray(() => <arr>, <container>, <keyFn>, (<head>, <idx>, __existing) =>
 *       { <unwrap?> <preamble?>; if (__existing) return __existing; const __tpl = ...; return ... })
 *
 *   PlainLoopPlan, with reactive effects (multi-line renderItem):
 *     <indent>mapArray(() => <arr>, <container>, <keyFn>, (<head>, <idx>, __existing) => {
 *     <indent>  <unwrap?>
 *     <indent>  <preamble?>
 *     <indent>  const __el = __existing ?? (() => { ... })()
 *     <indent>  <reactive effects + preamble regions via stringifyReactiveEffects —
 *     <indent>   row-granularity (spec/slot-unification.md §3(c)): attrs, outer
 *     <indent>   texts, and preamble regions merge into ONE createEffect per row
 *     <indent>   in normal builds; profile-mode builds keep the legacy
 *     <indent>   one-effect-per-slot shape (see that module's docstring)>
 *     <indent>  return __el
 *     <indent>})
 *
 *   StaticLoopPlan: two parallel forEach blocks (attrs / texts) — see
 *     emitStaticLoop. The forEach-duplication noted in observation O-4 is
 *     preserved bug-for-bug; PR 5+ collapses them. Left untouched by the
 *     row-granularity pass above — a different (forEach, not mapArray) shape.
 *
 * Indent convention for plain loops: top-level emission uses `'  '` (2 sp);
 * passed in via `topIndent`.
 */

import { emitRefCall, varSlotId, profileBindingId, uncountedRowGuard } from '../../utils.ts'
import { emitDedupedAttrUpdate, DEDUP_STORE_DECL } from '../../emit-reactive.ts'
import { stringifyReactiveEffects } from './reactive-effects.ts'
import { emitTemplateCloneInline, emitLoopItemElementSetup, emitHoistedTemplateDecl, hoistedCloneExpr, namespaceWrapForTemplate, multiRootNamespaceWrapForTemplate, wrapHtmlForNamespace } from './template-parse.ts'
import { buildSkeletonPathPlan, type SkeletonPathPlan } from './skeleton-paths.ts'
import { stringifyComponentLoop } from './component-loop.ts'
import { stringifyCompositeLoop } from './composite-loop.ts'
import { claimPlanLiteral, claimWriterVarName, rowTextSlotKind, rowTextSlotValue, type ClaimSlotSpec } from './claim-plan.ts'
import { stringifyLazyRowLoop } from './lazy-row.ts'
import type { LoopChildRefBinding, LoopPlan, PlainLoopPlan, StaticLoopPlan } from '../plan/types.ts'
import { codeSafeStringLiteral, codeSafeStringArray } from '../../../js-string-literal.ts'
import { BF_LOOP_ITEM } from '@barefootjs/shared'

/**
 * Emit `(callback)(__rf)` for each ref on a per-item slot, looking up the
 * target element via `qsa(__el, '[bf="<slot>"]')` (or `qsaItem` for
 * multi-root bodies). A ref on the body root and a ref on any descendant
 * share the same emit shape — `qsa` matches root-or-descendant.
 *
 * Fires unconditionally on every renderItem invocation, which corresponds
 * to every actual mount: SSR hydration, initial CSR creation, and same-key
 * remount after unmount. mapArray does not call renderItem for same-key
 * reactive updates (those flow through per-item signal `setItem(...)`),
 * so the callback does not over-fire on plain prop changes (#1244).
 */
export function emitLoopChildRefs(
  lines: string[],
  refs: readonly LoopChildRefBinding[],
  opts: {
    indent: string
    elVar: string
    bodyIsMultiRoot: boolean
    elementIndexBySlot?: ReadonlyMap<string, number>
    /** The loop container; required when a ref portals its element out of the row (#3318). */
    containerVar?: string
  },
): void {
  if (refs.length === 0) return
  const { indent, elVar, bodyIsMultiRoot, elementIndexBySlot, containerVar } = opts
  for (const ref of refs) {
    // A portaled element sits outside the row once hydrated or adopted, so
    // its lookup goes through the row's registered roots (`qsaItem`).
    const lookup = bodyIsMultiRoot || ref.ssrPortalOwner ? 'qsaItem' : 'qsa'
    const varName = `__rf_${varSlotId(ref.childSlotId)}`
    const pIdx = elementIndexBySlot?.get(ref.childSlotId)
    const lookupExpr = pIdx !== undefined
      ? `__p ? __p[${pIdx}] : ${lookup}(${elVar}, '[bf="${ref.childSlotId}"]')`
      : `${lookup}(${elVar}, '[bf="${ref.childSlotId}"]')`
    lines.push(`${indent}{ const ${varName} = ${lookupExpr}`)
    if (ref.ssrPortalOwner && containerVar) {
      // Stamp `bf-po` like a top-level portal ref, then register the element
      // with its row: relayed listeners, row lookups, removal on disposal.
      lines.push(`${indent}if (${varName}) { ${emitRefCall(ref.callback, varName, true)}; adoptRowPortal(${elVar}, ${varName}, ${containerVar}) } }`)
    } else {
      lines.push(`${indent}if (${varName}) ${emitRefCall(ref.callback, varName)} }`)
    }
  }
}

/** Slot ids of the row elements a `ref` callback portals out of the row (#3318). */
export function rowPortalSlotIds(refs: readonly LoopChildRefBinding[]): string[] {
  return refs.filter(r => r.ssrPortalOwner).map(r => r.childSlotId)
}

/**
 * Hydration: pair the row with the elements SSR placed at their portal
 * outlet (#3318), before any lookup in the row body needs them. Emitted
 * right after the row element (`__el`) is bound.
 */
export function emitRowPortalClaim(
  lines: string[],
  refs: readonly LoopChildRefBinding[],
  opts: { indent: string; containerVar: string; rowVar?: string },
): void {
  const slots = rowPortalSlotIds(refs)
  if (slots.length === 0) return
  // A mapArray row claims only when hydrating (`__existing`); a static row
  // is always the SSR one, or a fresh clone the claim finds nothing for.
  const claim = `claimRowPortals(${opts.rowVar ?? '__existing'}, __scopeId, ${codeSafeStringArray(slots)}, ${opts.containerVar})`
  lines.push(opts.rowVar ? `${opts.indent}${claim}` : `${opts.indent}if (__existing) ${claim}`)
}

/**
 * Preamble-patched regions (#2389 — `arr.map(t => { const cells = []; ...;
 * return <tr>{cells}<td>{t.name}</td></tr> })`) used to get their own
 * per-region `createEffect` here. Row-granularity effects (perf,
 * spec/slot-unification.md §3(c)/§8) merged that into the SAME single row
 * effect `stringifyReactiveEffects` now emits for attrs/outer texts — see
 * that module's docstring. Both plain-loop-row call sites
 * (`stringifyPlainLoop` below, `stringify/branch-loop.ts`'s `emitPlain`) pass
 * `preambleRegions`/`mapPreambleWrapped` straight into
 * `stringifyReactiveEffects` instead of calling a separate emitter.
 */

/**
 * Single dispatch over `LoopPlan` (#1253). Narrows on `plan.kind` and
 * delegates to the per-variant stringifier. Callers should consume this
 * rather than the per-variant functions so future shared-helper extraction
 * happens in one place.
 *
 * Trailing-newline policy: every variant ends its emission with a single
 * blank line so downstream code blocks (event delegation, child-init) are
 * separated from the loop body. `stringifyStaticLoop` already pushes its
 * trailing `''` internally; the dynamic variants push one here.
 */
export function stringifyLoop(lines: string[], plan: LoopPlan): void {
  switch (plan.kind) {
    case 'static':
      stringifyStaticLoop(lines, plan)
      return
    case 'composite':
      stringifyCompositeLoop(lines, plan)
      lines.push('')
      return
    case 'component':
      stringifyComponentLoop(lines, plan)
      lines.push('')
      return
    case 'plain':
      stringifyPlainLoop(lines, plan)
      lines.push('')
      return
    default:
      return assertNever(plan)
  }
}

/**
 * Exhaustiveness guard. Adding a new `LoopPlan` variant without a matching
 * `case` in `stringifyLoop` becomes a compile-time error (the parameter
 * stops narrowing to `never`) instead of a silent no-op at runtime.
 */
function assertNever(plan: never): never {
  const kind = (plan as { kind?: string } | null)?.kind
  throw new Error(`stringifyLoop: unhandled LoopPlan kind ${JSON.stringify(kind)}`)
}

export function stringifyPlainLoop(
  lines: string[],
  plan: PlainLoopPlan,
  topIndent: string = '  ',
): void {
  const {
    containerVar,
    markerId,
    markerArg,
    arrayExpr,
    keyFn,
    paramHead,
    paramUnwrap,
    indexParam,
    mapPreambleWrapped,
    template,
    skeletonTemplate,
    reactiveEffects,
    childRefs,
    bodyIsMultiRoot,
    anchored,
    anchorKeyExpr,
    preambleRegions,
  } = plan

  // flatMap descriptor mode: the accessor flattens the source through the
  // callback body (each leaf a `({ k, h })` descriptor), mapArray keys on
  // `d.k`, and each item element is built from — and patched against — its
  // rendered HTML. Hydration adopts the SSR leaf in place (`__last` seeds
  // undefined so the first effect run records without patching — trust SSR,
  // same contract as plain rows); a later same-key HTML change patches the
  // element wholesale via `patchLeaf` (flatMap leaves carry no per-slot
  // wiring by construction — the compiler refuses leaves that would).
  if (plan.flatMapLeafItem) {
    const loopBfIdArg = plan.profileLoopId ? `, ${codeSafeStringLiteral(plan.profileLoopId)}` : ''
    lines.push(`${topIndent}mapArray(() => ${arrayExpr}, ${containerVar}, ${keyFn}, (__bfD, ${indexParam}, __existing) => {`)
    lines.push(`${topIndent}  let __el = __existing`)
    lines.push(`${topIndent}  if (!__el) { const __tpl = document.createElement('template'); __tpl.innerHTML = __bfD().h; __el = __tpl.content.firstElementChild }`)
    lines.push(`${topIndent}  let __last = __existing ? undefined : __bfD().h`)
    lines.push(`${topIndent}  createEffect(() => {`)
    lines.push(`${topIndent}    const __html = __bfD().h`)
    lines.push(`${topIndent}    if (__last === undefined) { __last = __html; return }`)
    lines.push(`${topIndent}    if (__html !== __last) { __last = __html; patchLeaf(__el, __html) }`)
    lines.push(`${topIndent}  })`)
    lines.push(`${topIndent}  return __el`)
    lines.push(`${topIndent}}, ${markerArg}${loopBfIdArg})`)
    return
  }

  // Whole-item conditional loops (#1665) render 0-or-1 element per item, so
  // they route through `mapArrayAnchored`. The renderItem returns a fragment
  // headed by a `<!--bf-loop-i:KEY-->` anchor and seeded with the
  // conditional's markers; `insert(__anchor, …)` then owns the content.
  if (anchored) {
    stringifyAnchoredLoop(lines, plan, topIndent, anchorKeyExpr)
    return
  }

  // Lazy row graph (spec/slot-unification.md §9, L3): rows carry NO per-row
  // reactive resources. `plan.lazyRow` is set only when
  // `lazyRowEligibility` accepted this loop; every other loop falls through
  // to the eager emission below, byte-for-byte unchanged.
  if (plan.lazyRow) {
    stringifyLazyRowLoop(lines, {
      indent: topIndent,
      containerVar,
      guardContainer: false,
      markerId,
      markerArg,
      arrayExpr,
      keyFn,
      paramHead,
      indexParam,
      template,
      skeletonTemplate,
      skeletonPaths: plan.skeletonPaths,
      lazyRow: plan.lazyRow,
    })
    return
  }

  // Hoisted shared-template fast path (perf, see `buildLoopSkeletonTemplate`):
  // declare the once-per-loop template BEFORE the `mapArray` call so every
  // row clones from an already-parsed node instead of re-running
  // `document.createElement('template')` + an `innerHTML` parse per row.
  // `bodyIsMultiRoot` is re-checked defensively even though the plan builder
  // only sets `skeletonTemplate` when it's already false.
  const hoistedTpl = !bodyIsMultiRoot && skeletonTemplate ? skeletonTemplate : null
  // Keyed off `markerId` (unique per loop, #1087), NOT `containerVar` —
  // sibling `.map()` calls under the same parent share the container slot,
  // so a container-derived name would collide ("has already been declared").
  const tplVar = `__tpl_${markerId.replace(/[^A-Za-z0-9_$]/g, '_')}`
  if (hoistedTpl) {
    emitHoistedTemplateDecl(lines, topIndent, tplVar, hoistedTpl)
  }

  // `childRefs` need `__el` as a handle to invoke the user's callback inside
  // the factory, so non-empty refs force the multi-line layout the same way
  // reactive effects do (#1244).
  const loopBfId = plan.profileLoopId ? `, ${codeSafeStringLiteral(plan.profileLoopId)}` : ''
  // Preamble-patched regions (#2389) need `__el` as a query root for their
  // effect, so non-empty regions force the multi-line layout — same
  // precedent as `childRefs` above.
  if (reactiveEffects === null && !bodyIsMultiRoot && childRefs.length === 0 && preambleRegions.length === 0) {
    // Single-line renderItem (no reactive effects, single root, no refs).
    const unwrapInline = paramUnwrap ? `${paramUnwrap} ` : ''
    const preamble = mapPreambleWrapped ? `${mapPreambleWrapped}; ` : ''
    const cloneExpr = hoistedTpl
      ? `return ${hoistedCloneExpr(tplVar, hoistedTpl)}`
      : emitTemplateCloneInline(template)
    lines.push(
      `${topIndent}mapArray(() => ${arrayExpr}, ${containerVar}, ${keyFn}, (${paramHead}, ${indexParam}, __existing) => { ${unwrapInline}${preamble}if (__existing) return __existing; ${cloneExpr} }, ${markerArg}${loopBfId})`,
    )
    return
  }

  // Multi-line renderItem (reactive effects present and/or multi-root and/or refs).
  lines.push(`${topIndent}mapArray(() => ${arrayExpr}, ${containerVar}, ${keyFn}, (${paramHead}, ${indexParam}, __existing) => {`)
  const bodyIndent = topIndent + '  '
  if (paramUnwrap) lines.push(`${bodyIndent}${paramUnwrap}`)
  if (mapPreambleWrapped) lines.push(`${bodyIndent}${mapPreambleWrapped}`)
  if (hoistedTpl) {
    lines.push(`${bodyIndent}const __el = __existing ?? ${hoistedCloneExpr(tplVar, hoistedTpl)}`)
  } else {
    emitLoopItemElementSetup(lines, {
      template,
      bodyIsMultiRoot,
      rowElementCount: plan.rowElementCount,
      indent: bodyIndent,
      singleRootLayout: 'inline',
    })
  }
  // A row whose ref portals an element out of it (#3318) claims the
  // element first and resolves every lookup through the row's registered
  // roots (`qsaItem`), so bindings on the portaled element still find it.
  emitRowPortalClaim(lines, childRefs, { indent: bodyIndent, containerVar })
  const itemLookup = bodyIsMultiRoot || rowPortalSlotIds(childRefs).length > 0
  // Direct child-index paths (perf, #2143): only reachable when hoistedTpl
  // is set, which itself requires a single-root, conditional-free body — so
  // `reactiveEffects.conditionals` is always empty here and needs no path
  // handling. `__p` is `null` on the hydration branch (`__existing` truthy)
  // since the skeleton's empty markers/omitted attrs don't describe the
  // SSR-rendered tree; every resolution falls back to qsa/$t there. Attr/ref
  // slots still resolve through `__p` (unchanged by slot unification A3 —
  // only CONTENT slots migrate to claim plans); text slots below embed the
  // same skeleton path directly into their claim-plan entry, guarded by the
  // same `__existing ? [] : […]` ternary so a hydrated row never tries a
  // path the skeleton doesn't actually describe.
  let pathPlan: SkeletonPathPlan | null = null
  if (hoistedTpl && plan.skeletonPaths) {
    const elementSlotIds = [
      ...(reactiveEffects?.attrSlots.map(s => s.slotId) ?? []),
      ...childRefs.map(r => r.childSlotId),
    ]
    if (elementSlotIds.length > 0) {
      const built = buildSkeletonPathPlan(plan.skeletonPaths, '__el', { elementSlotIds, textSlotIds: [] })
      if (built.arrayElems.length > 0) {
        pathPlan = built
        lines.push(`${bodyIndent}const __p = __existing ? null : [${built.arrayElems.join(', ')}]`)
      }
    }
  }
  const textClaimPathExprs = new Map<string, string>()
  if (hoistedTpl && plan.skeletonPaths) {
    for (const text of reactiveEffects?.outerTexts ?? []) {
      const path = plan.skeletonPaths.textMarkerPaths.get(text.slotId)
      if (path) textClaimPathExprs.set(text.slotId, `__existing ? [] : [${path.join(', ')}]`)
    }
  }
  if (reactiveEffects !== null || preambleRegions.length > 0) {
    // Row-granularity effects (§3(c)): attrs, outer texts, AND preamble
    // regions all merge into the SAME single row `createEffect` — pass
    // `preambleRegions`/`mapPreambleWrapped` straight through instead of a
    // separate emitter call (see `stringifyReactiveEffects`'s docstring).
    stringifyReactiveEffects(lines, reactiveEffects, {
      indent: bodyIndent,
      elVar: '__el',
      bodyIsMultiRoot: itemLookup,
      elementIndexBySlot: pathPlan?.elementIndexBySlot,
      textClaimPathExprs,
      preambleRegions,
      mapPreambleWrapped,
    })
  }
  emitLoopChildRefs(lines, childRefs, { indent: bodyIndent, elVar: '__el', bodyIsMultiRoot: itemLookup, elementIndexBySlot: pathPlan?.elementIndexBySlot, containerVar })
  lines.push(`${bodyIndent}return __el`)
  lines.push(`${topIndent}}, ${markerArg}${loopBfId})`)
}

/**
 * Emit a whole-item conditional loop via `mapArrayAnchored` (#1665).
 *
 * The renderItem identifies each item by an always-present
 * `<!--bf-loop-i:KEY-->` anchor instead of a root element (which the item may
 * not have). On CSR it returns a `DocumentFragment` of
 * `[anchor, bf-cond-start, bf-cond-end]` so `insert()`'s first run has the
 * markers to populate; on hydration (`__existing` is the SSR anchor Comment)
 * it returns that anchor and `insert()` adopts the SSR-rendered content. The
 * conditional itself is emitted by the shared reactive-effects stringifier
 * with `elVar: '__anchor'`, so `insert(__anchor, …)` range-scopes the
 * toggle to this item.
 */
function stringifyAnchoredLoop(
  lines: string[],
  plan: PlainLoopPlan,
  topIndent: string,
  anchorKeyExpr: string,
): void {
  const {
    containerVar, markerArg, arrayExpr, keyFn,
    paramHead, paramUnwrap, indexParam, mapPreambleWrapped, reactiveEffects,
  } = plan

  // The single whole-item conditional supplies the slot id used to seed the
  // CSR markers so `insert()`'s first run can find and populate them.
  const condSlot = reactiveEffects?.conditionals[0]?.slotId ?? null

  lines.push(`${topIndent}mapArrayAnchored(() => ${arrayExpr}, ${containerVar}, ${keyFn}, (${paramHead}, ${indexParam}, __existing) => {`)
  const bodyIndent = topIndent + '  '
  if (paramUnwrap) lines.push(`${bodyIndent}${paramUnwrap}`)
  if (mapPreambleWrapped) lines.push(`${bodyIndent}${mapPreambleWrapped}`)
  lines.push(`${bodyIndent}const __anchor = __existing ?? document.createComment(\`bf-loop-i:\${${anchorKeyExpr}}\`)`)
  lines.push(`${bodyIndent}let __frag = null`)
  lines.push(`${bodyIndent}if (!__existing) {`)
  lines.push(`${bodyIndent}  __frag = document.createDocumentFragment()`)
  lines.push(`${bodyIndent}  __frag.appendChild(__anchor)`)
  if (condSlot) {
    lines.push(`${bodyIndent}  __frag.appendChild(document.createComment('bf-cond-start:${condSlot}'))`)
    lines.push(`${bodyIndent}  __frag.appendChild(document.createComment('bf-cond-end:${condSlot}'))`)
  }
  lines.push(`${bodyIndent}}`)
  if (reactiveEffects !== null) {
    stringifyReactiveEffects(lines, reactiveEffects, { indent: bodyIndent, elVar: '__anchor', bodyIsMultiRoot: false })
  }
  lines.push(`${bodyIndent}return __frag ?? __anchor`)
  const loopBfId = plan.profileLoopId ? `, ${codeSafeStringLiteral(plan.profileLoopId)}` : ''
  lines.push(`${topIndent}}, ${markerArg}${loopBfId})`)
}

/**
 * Where a materialized row goes when no row follows it: the container's end,
 * or for a list passed as `children` the list's own end marker.
 */
function afterRowsExpr(containerVar: string, endMarker: string | undefined): string {
  return endMarker
    ? `Array.from(${containerVar}.childNodes).find((n) => n.nodeValue === ${codeSafeStringLiteral(endMarker)}) ?? null`
    : 'null'
}

/**
 * The row marker SSR writes, for a row materialized on the client: it bounds
 * the row's sibling lookups. A row that cannot be counted gets none, so no
 * lookup continues past its first element.
 */
function materializedRowMarker(containerVar: string, rowElementCount: number | undefined): string[] {
  if (rowElementCount === 0) return []
  return [`        ${containerVar}.insertBefore(document.createComment('${BF_LOOP_ITEM}'), __anchor)`]
}

export function stringifyStaticLoop(lines: string[], plan: StaticLoopPlan): void {
  const { containerVar, rowsExpr, endMarker, arrayExpr, param, indexParam, childIndexExpr, rowElementCount, attrsBySlot, texts, childRefs, csrMaterialize, profileComponentName: pc } = plan
  const hasAttrs = attrsBySlot.length > 0
  const hasTexts = texts.length > 0
  const hasRefs = childRefs.length > 0
  if (!hasAttrs && !hasTexts && !hasRefs && !csrMaterialize) return

  // Single forEach pass that handles reactive attrs, reactive texts, and
  // imperative ref callbacks. Pre-O-4 the legacy emitter wrote two parallel
  // forEach blocks (one per concern) over the same array — a wasted second
  // iteration plus a second `__iterEl = container.children[…]` lookup.
  // Merging them keeps the loop contract identical (`createEffect`s
  // subscribe to the same signals; attrs run before texts run before refs
  // within each iteration) while halving the setup cost.
  //
  // When `csrMaterialize` is set, the same forEach also self-heals an
  // empty container by cloning the per-iteration template — the CSR path
  // for a static loop whose array references an init-scope local (#1247).
  const parts: string[] = []
  if (hasAttrs) parts.push('Reactive attributes')
  if (hasTexts) parts.push('reactive texts')
  if (hasRefs) parts.push('ref callbacks')
  if (csrMaterialize) parts.push('CSR materialize')
  // Capitalise the first segment regardless of position so the comment reads
  // naturally when only `csrMaterialize` is set.
  if (parts.length > 0) parts[0] = parts[0][0].toUpperCase() + parts[0].slice(1)
  const afterRows = afterRowsExpr(containerVar, endMarker)
  lines.push(`  // ${parts.join(' / ')} in static array children`)
  lines.push(`  if (${containerVar}) {`)
  lines.push(`    ${arrayExpr}.forEach((${param}, ${indexParam}) => {`)
  // `mapPreamble` (the user's pre-return statements inside the .map callback's
  // block body, e.g. `const reacted = ...`) is emitted at the forEach body's
  // top so its bindings are visible BOTH to the materialize-clone branch (which
  // may interpolate them into the per-item template) AND to the reactive
  // bind branch below. Pinning it inside `if (!__iterEl)` only would leave
  // any preamble-declared local invisible to reactive-text / reactive-attr
  // expressions — a silent hidden dependency on `expandConstantForReactivity`
  // rescuing every such reference (#1247 follow-up).
  if (csrMaterialize?.mapPreamble) {
    lines.push(`      ${csrMaterialize.mapPreamble}`)
  }
  // `let` (not `const`) so the materialize branch can reassign after cloning.
  lines.push(`      let __iterEl = ${rowsExpr}[${childIndexExpr}]`)
  if (csrMaterialize) {
    lines.push(`      if (!__iterEl) {`)
    // SVG/MathML-rooted item templates parse inside a synthetic namespace
    // wrap and descend one extra level (#2219, #1096) — `template.innerHTML`
    // alone parses in the HTML namespace and the materialized elements
    // would never draw. Reads the wrap decision AND descent path through
    // the same single door as the reactive clone emitters
    // (`namespaceWrapForTemplate`, #2662 Copilot review) so a future
    // namespace or fragment-rule tweak can't update one path and miss the
    // other; HTML-rooted templates keep byte-identical
    // output. Multi-root fragments use the fragment-aware predicate so a
    // `<svg>`/`<math>`-container-first fragment isn't over-wrapped (#2233
    // Copilot review).
    const { wrapTag, childPath } = csrMaterialize.bodyIsMultiRoot
      ? multiRootNamespaceWrapForTemplate(csrMaterialize.itemTemplate)
      : namespaceWrapForTemplate(csrMaterialize.itemTemplate)
    const itemHtml = wrapHtmlForNamespace(csrMaterialize.itemTemplate, wrapTag)
    if (csrMaterialize.bodyIsMultiRoot) {
      // Multi-root: clone every top-level sibling of the per-item template and
      // insert them in order. `__iterEl` is the first root (the one reactive
      // bindings attach to); the rest land alongside it via insertBefore.
      lines.push(`        const __mtpl = document.createElement('template')`)
      // Materialize runs during init, after the parent's own template
      // evaluation (and its ambient parent-scope id) has already unwound —
      // `withParentScope` re-establishes it just for this row's HTML so
      // `renderChild` inside it stamps `bf-h` with the same `__scopeId` the
      // static init's own selector interpolates (#2833).
      lines.push(`        __mtpl.innerHTML = withParentScope(__scopeId, () => \`${itemHtml}\`)`)
      lines.push(`        const __anchor = ${rowsExpr}[${childIndexExpr}] ?? ${afterRows}`)
      lines.push(`        let __first = null`)
      lines.push(...materializedRowMarker(containerVar, rowElementCount))
      lines.push(`        let __sib = __mtpl.content${childPath}.firstElementChild`)
      lines.push(`        while (__sib) {`)
      lines.push(`          const __next = __sib.nextElementSibling`)
      lines.push(`          const __cloned = __sib.cloneNode(true)`)
      lines.push(`          ${containerVar}.insertBefore(__cloned, __anchor)`)
      lines.push(`          if (!__first) __first = __cloned`)
      lines.push(`          __sib = __next`)
      lines.push(`        }`)
      lines.push(`        __iterEl = __first`)
    } else {
      lines.push(`        const __tpl = document.createElement('template')`)
      // See the multi-root branch's comment above (#2833).
      lines.push(`        __tpl.innerHTML = withParentScope(__scopeId, () => \`${itemHtml}\`)`)
      lines.push(`        const __cloned = __tpl.content${childPath}`)
      lines.push(`        if (__cloned) {`)
      lines.push(`          const __anchor = ${rowsExpr}[${childIndexExpr}] ?? ${afterRows}`)
      lines.push(`          ${containerVar}.insertBefore(__cloned, __anchor)`)
      lines.push(`          __iterEl = __cloned`)
      lines.push(`        }`)
    }
    lines.push(`      }`)
  }
  lines.push(`      if (__iterEl) {`)
  lines.push(...uncountedRowGuard('__iterEl', rowElementCount).map(stmt => `        ${stmt}`))
  // See `stringifyPlainLoop` (#3318). A static row is never disposed on its
  // own, so its portaled elements live as long as the component.
  emitRowPortalClaim(lines, childRefs, { indent: '        ', containerVar, rowVar: '__iterEl' })
  const rowHasPortal = rowPortalSlotIds(childRefs).length > 0
  if (attrsBySlot.length > 0) lines.push(`        ${DEDUP_STORE_DECL}`)
  let ordinal = 0
  for (const [slotId, attrs] of attrsBySlot) {
    const varName = `__t_${varSlotId(slotId)}`
    lines.push(`        const ${varName} = ${rowHasPortal ? 'qsaItem' : 'qsa'}(__iterEl, '[bf="${slotId}"]')`)
    lines.push(`        if (${varName}) {`)
    for (const attr of attrs) {
      lines.push(`          createEffect(() => {`)
      for (const stmt of emitDedupedAttrUpdate(varName, attr.attrName, attr.expression, attr, ordinal++)) {
        lines.push(`            ${stmt}`)
      }
      lines.push(`          }${profileBindingId(pc, slotId)})`)
    }
    lines.push(`        }`)
  }
  if (texts.length > 0) {
    const slots: ClaimSlotSpec[] = texts.map(t => ({ id: t.slotId, kind: rowTextSlotKind(t), path: [] }))
    const writer = claimWriterVarName(slots, varSlotId)
    lines.push(`        const ${writer} = lazySlots(__iterEl, ${claimPlanLiteral(slots)})`)
    for (const text of texts) {
      lines.push(`        createEffect(() => { ${writer}('${text.slotId}', ${rowTextSlotValue(text, text.expression)}) }${profileBindingId(pc, text.slotId)})`)
    }
  }
  // Ref callbacks fire on every forEach iteration — initial mount and any
  // future array-change-driven re-iteration (#1244). For static arrays the
  // array is non-reactive, so refs effectively fire once per item.
  emitLoopChildRefs(lines, childRefs, { indent: '        ', elVar: '__iterEl', bodyIsMultiRoot: rowHasPortal, containerVar })
  lines.push(`      }`)
  lines.push(`    })`)
  lines.push(`  }`)
  lines.push('')
}
