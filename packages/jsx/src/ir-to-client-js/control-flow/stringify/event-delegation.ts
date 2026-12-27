/**
 * Stringify an `EventDelegationPlan` to source lines.
 *
 * Output shape:
 *
 *     if (<container>) <container>.addEventListener('<eventName>', (__bfEvt) => {
 *       const __bfTarget = __bfEvt.target
 *       const <slot>El = __bfTarget.closest('[bf="<slotId>"]')
 *       if (<slot>El && <container>.contains(<slot>El)) {
 *         <item-lookup specific>
 *         <handlerCall>
 *         return
 *       }
 *       ... more events sharing the same name (deepest-first)
 *     })   // or `}, true)` for non-bubbling events
 *
 * Every local a lookup declares is `__bf`-prefixed, because the handler, the
 * key and the array expression are user text evaluated in the same scope:
 * a plain `key`, `item` or `li` would shadow the user's own binding.
 *
 * The synthetic event parameter is named `__bfEvt` (not `e`) so that user
 * loop params named `e` (e.g. `edges.map(e => ...)`) do not shadow the
 * event when their handler is inlined into this scope. See #135 / Block
 * Graph Editor: an inline handler `onPointerDown={(ev) => setX(e.id)}`
 * was previously called as `(handler)(e)` where `e` resolved to the loop
 * item, not the event — so `ev.target` was undefined and
 * `ev.stopPropagation()` threw at runtime.
 *
 * Item lookup shapes:
 *   - keyed (no nested loops):   `closest('[data-key]')` + `arr.find`
 *   - keyed (nested loops):       multi-level data-key-N + outer find + inner find
 *   - dynamic-index:              `closest('li, [bf-i]') + indexOf`
 *   - static-index:               walk-up + indexOf - offset
 *
 * Each shape has a `hasBindings` variant that lands on a `__bfLoopItem`
 * sentinel before destructuring (#951 TDZ-safe).
 *
 * When `plan.ownHandlers` has an entry for the group's DOM event name
 * (#2930 — the container itself also carries a directly-authored handler for
 * this event), the shape above grows two additions, BOTH gated on
 * `!__bfEvt.cancelBubble`: right after `<handlerCall>` (so a row's own
 * `stopPropagation()` suppresses it), and again after the last event in the
 * group (so a sibling `.map()` loop sharing this container/event — whose
 * listener already ran, matched one of ITS rows, and called
 * `stopPropagation()` — also suppresses it here, even though none of THIS
 * loop's rows matched). A dispatch nothing has stopped (e.g. a click on the
 * container's own background) still fires it, same as today's separate
 * listener would.
 */

import { applyObjectIterationWrap } from '../../utils.ts'
import { toDomEventName, varSlotId, buildLoopChildIndexSubtraction, DATA_KEY, keyAttrName, NON_BUBBLING_EVENTS } from '../../utils.ts'
import { extractFreeIdentifiersFromStatementText, extractFreeIdentifiersFromText } from '../../csr-substitute.ts'
import type {
  EventDelegationPlan,
  KeyedItemLookup,
  DynamicIndexItemLookup,
  StaticIndexItemLookup,
  LoopChildEvent,
} from '../plan/types.ts'
import type { JsSourceText } from '../../../types.ts'
import { codeSafeStringLiteral } from '../../../js-string-literal.ts'

/**
 * Profile mode (#1690, SR3): bracket a delegated handler call with turn
 * markers so a profiling run attributes the reactive work it triggers to one
 * turn. `call` is the inline invocation (e.g. `(handler)(__bfEvt)`); the
 * wrapper keeps it a single statement so it drops into every lookup shape.
 */
function withTurn(call: string, componentName: string | undefined, childSlotId: string, eventName: string): string {
  if (!componentName) return call
  const id = codeSafeStringLiteral(`${componentName}#handler:${childSlotId}:${eventName}`)
  return `beginTurn(${id}); try { ${call} } finally { endTurn() }`
}

interface IndexBinding {
  line: string | null
  /** The replayed preamble reads the index, so the line goes ahead of it. */
  early: boolean
}

/**
 * Bind the loop index under the user's param name for a delegated handler
 * (#2189), or for a replayed preamble that reads it. The line is dropped when
 * there is no index param, nothing reads it, or the name already equals the
 * in-scope index var (a self-alias). Uses AST free identifiers, not a token
 * match, so `item.id` (property) doesn't count.
 *
 * `collides` says that declaring the index ahead of the preamble would clash
 * with another name in the lookup; the preamble then does not get it, and the
 * binding stays where a handler-only reference puts it.
 */
function indexBinding(
  handler: JsSourceText,
  preambleLine: string | null,
  indexParam: string | null,
  indexExpr: string,
  collides: boolean,
): IndexBinding {
  if (!indexParam || indexParam === indexExpr) return { line: null, early: false }
  const early = !collides && !!preambleLine && extractFreeIdentifiersFromStatementText(preambleLine).has(indexParam)
  const needed = early || extractFreeIdentifiersFromText(handler).has(indexParam)
  return { line: needed ? `const ${indexParam} = ${indexExpr}` : null, early }
}

/** The index binding and the preamble, in the order `index.early` asks for. */
function pushRowStatements(ls: string[], indent: string, index: IndexBinding, preambleLine: string | null): void {
  const lines = index.early ? [index.line, preambleLine] : [preambleLine, index.line]
  for (const line of lines) {
    if (line) ls.push(`${indent}${line}`)
  }
}

/** The names a `.map()` row param binds: itself, or its pattern's bindings. */
function rowNames(row: { param: string; paramBindings?: readonly { name: string }[] }): string[] {
  return row.paramBindings?.length ? row.paramBindings.map((b) => b.name) : [row.param]
}

/** True when `arrayExpr` reads one of `names`. */
function arrayReads(arrayExpr: string, ...names: (string | null)[]): boolean {
  const reads = extractFreeIdentifiersFromText(arrayExpr)
  return names.some((name) => name !== null && reads.has(name))
}

/**
 * Whether a keyed lookup can declare the index ahead of the preamble. Its
 * `findIndex` evaluates the array in the row's block, where the row names and
 * the preamble's own locals are in their temporal dead zone; an inner row
 * carrying the index name would be shadowed by it. `precomputed` means the
 * index was already taken outside that block.
 */
function keyedIndexCollides(ev: LoopChildEvent, lookup: KeyedItemLookup, precomputed: boolean): boolean {
  const { arrayExpr, indexParam, mapPreambleDeclaredNames } = lookup
  if (indexParam && ev.nestedLoops.some((n) => rowNames(n).includes(indexParam))) return true
  if (precomputed) return false
  return arrayReads(arrayExpr, indexParam, ...rowNames(lookup), ...mapPreambleDeclaredNames)
}

/**
 * The handler call of a nested-loop event. A handler that reads an inner
 * loop's index gets it in a block of its own: the replayed preamble belongs to
 * the outer row, whose index may carry the same name. No binding is added when
 * a deeper row reuses the name, or when the level's own array reads it.
 */
function pushNestedHandlerCall(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  indent: string,
  indexExprFor: (nested: LoopChildEvent['nestedLoops'][number]) => string,
): void {
  const free = ev.nestedLoops.some((n) => n.index) ? extractFreeIdentifiersFromText(ev.handler) : null
  // Innermost wins when two levels declare the same index name.
  const bindings = new Map<string, string>()
  ev.nestedLoops.forEach((nested, level) => {
    const { index } = nested
    if (!index || !free?.has(index)) return
    const shadowedDeeper = ev.nestedLoops.slice(level + 1).some((n) => rowNames(n).includes(index))
    if (shadowedDeeper || arrayReads(nested.array, index)) return
    bindings.set(index, indexExprFor(nested))
  })
  if (bindings.size === 0) {
    ls.push(`${indent};${handlerCall}`)
    return
  }
  ls.push(`${indent}{`)
  for (const [name, expr] of bindings) ls.push(`${indent}  const ${name} = ${expr}`)
  ls.push(`${indent}  ;${handlerCall}`)
  ls.push(`${indent}}`)
}

/**
 * Splice-only-when-referenced (#3, BUG-3 fix part 2): a preamble is dead
 * weight for an event whose handler never reads one of the names it
 * declares — the common case (an unused array builder like `cells` in the
 * BUG-3 repro). Only emit `mapPreamble` when `handler`'s free identifiers
 * intersect `declaredNames`; otherwise the delegated handler pays nothing
 * for a preamble it never uses. `declaredNames` is empty whenever
 * `mapPreamble` is `null`, so the `!mapPreamble` short-circuit is mostly
 * redundant but keeps this correct-by-construction if that ever changes.
 */
function preambleLineForHandler(
  mapPreamble: string | null,
  declaredNames: readonly string[],
  handler: JsSourceText,
): string | null {
  if (!mapPreamble || declaredNames.length === 0) return null
  const free = extractFreeIdentifiersFromText(handler)
  return declaredNames.some((name) => free.has(name)) ? mapPreamble : null
}

export function stringifyEventDelegation(lines: string[], plan: EventDelegationPlan): void {
  const { containerVar, events, itemLookup, profileComponentName, ownHandlers, relayRowPortals } = plan
  const eventsByName = new Map<string, LoopChildEvent[]>()
  for (const ev of events) {
    if (!eventsByName.has(ev.eventName)) eventsByName.set(ev.eventName, [])
    eventsByName.get(ev.eventName)!.push(ev)
  }

  for (const [eventName, evs] of eventsByName) {
    // Sort deepest-first so child elements are checked before parents (#774)
    evs.sort((a, b) => b.domDepth - a.domDepth)
    const useCapture = NON_BUBBLING_EVENTS.has(eventName)
    const domEventName = toDomEventName(eventName)
    // Container's own directly-authored handler for this event, folded into
    // THIS listener instead of a separate `addEventListener` call (#2930):
    // `undefined` when there's no collision, which keeps every line below
    // byte-identical to before.
    const ownHandler = ownHandlers?.get(domEventName)
    const ownHandlerCall = ownHandler
      ? withTurn(`(${ownHandler.handler.trim()})(__bfEvt)`, profileComponentName, ownHandler.slotId, ownHandler.eventName)
      : null
    const listenedName = useCapture ? eventName : domEventName
    if (relayRowPortals) {
      // Named so the same listener can also be relayed to the elements rows
      // portal out of the container (#3318).
      lines.push(`  if (${containerVar}) {`)
      lines.push(`  const __bfDl = (__bfEvt) => {`)
    } else {
      lines.push(`  if (${containerVar}) ${containerVar}.addEventListener('${listenedName}', (__bfEvt) => {`)
    }
    lines.push(`    const __bfTarget = __bfEvt.target`)
    for (const ev of evs) {
      const childVar = varSlotId(ev.childSlotId)
      // Bound the slot match to the delegating container (#2367). `bf` ids are
      // unique only *within* a component, so an unscoped
      // `target.closest('[bf="sN"]')` can match a same-id element in an ancestor
      // component and silently take the wrong branch. The container holds every
      // slot it delegates on, so a same-id ancestor is never a descendant of it —
      // the `container.contains(...)` guard rejects the foreign match and the
      // handler falls through to the correct branch.
      lines.push(`    const ${childVar}El = __bfTarget.closest('[bf="${ev.childSlotId}"]')`)
      // A row-portaled element sits outside the container; the registry
      // vouches for it instead (#3318).
      const inContainer = relayRowPortals
        ? `(${containerVar}.contains(${childVar}El) || isRowPortalOf(${childVar}El, ${containerVar}))`
        : `${containerVar}.contains(${childVar}El)`
      lines.push(`    if (${childVar}El && ${inContainer}) {`)
      const handlerCall = withTurn(`(${ev.handler.trim()})(__bfEvt)`, profileComponentName, ev.childSlotId, ev.eventName)
      switch (itemLookup.kind) {
        case 'keyed':
          emitKeyedRowLookup(lines, ev, handlerCall, itemLookup)
          break
        case 'dynamic-index':
          emitDynamicIndexLookup(lines, ev, handlerCall, itemLookup)
          break
        case 'static-index':
          emitStaticIndexLookup(lines, ev, handlerCall, itemLookup, containerVar)
          break
      }
      // Row `stopPropagation()`/`stopImmediatePropagation()` blocks the
      // container's own handler too (#2930). `cancelBubble` reflects either
      // call per the DOM Standard, so a single flag read is enough — once
      // merged into this one listener there is exactly one BarefootJS
      // listener left on the container for this event, so the two APIs have
      // nothing left to distinguish (native bubbling to real ancestors, and
      // any listener attached directly via `ref`, are unaffected either
      // way). A row that never matches (e.g. a stale-DOM race) leaves
      // `cancelBubble` false, so the own handler still fires — unchanged
      // from today's always-fires behavior for that case.
      if (ownHandlerCall) {
        lines.push(`      if (!__bfEvt.cancelBubble) { ${ownHandlerCall} }`)
      }
      lines.push(`      return`)
      lines.push(`    }`)
    }
    if (ownHandlerCall) {
      // No row in THIS loop matched. Still gated on `cancelBubble` (#2930
      // review): when a sibling `.map()` loop shares this container/event,
      // its listener runs first (registration order) and may have already
      // matched one of ITS rows and called `stopPropagation()` — same-node
      // listeners aren't stopped by that, so this loop's listener still
      // runs, finds no match among its own rows, and reaches here. Without
      // the guard that reproduces the exact bug this PR fixes, just for the
      // multi-sibling-loop configuration. A genuine "click on the
      // container's own background" leaves `cancelBubble` false, so the
      // own handler still fires — same as today's separate listener.
      lines.push(`    if (!__bfEvt.cancelBubble) { ${ownHandlerCall} }`)
    }
    if (relayRowPortals) {
      const captureArg = useCapture ? ', true' : ''
      lines.push(`  }`)
      lines.push(`  ${containerVar}.addEventListener('${listenedName}', __bfDl${captureArg})`)
      lines.push(`  relayRowPortalEvents(${containerVar}, '${listenedName}', __bfDl${captureArg})`)
      lines.push(`  }`)
    } else if (useCapture) {
      lines.push(`  }, true)`)
    } else {
      lines.push(`  })`)
    }
    lines.push('')
  }
}

/**
 * A key that reads the loop index needs the index to be rebuilt, so the
 * single-level lookup for it matches by position. Every other keyed lookup
 * goes to `emitKeyedLookup`.
 */
function emitKeyedRowLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: KeyedItemLookup,
): void {
  const { keyReadsIndex, indexParam } = lookup
  if (keyReadsIndex && indexParam && ev.nestedLoops.length === 0) {
    emitIndexKeyedLookup(ls, ev, handlerCall, lookup, indexParam)
  } else if (ev.nestedLoops.length === 0) {
    emitKeyedLookup(ls, ev, handlerCall, lookup)
  } else {
    emitNestedKeyedLookup(ls, ev, handlerCall, lookup)
  }
}

/**
 * Matched by position, so a row whose item is `undefined` is still found.
 * The index is bound before the preamble, which may read it.
 */
function emitIndexKeyedLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: KeyedItemLookup,
  keyIndex: string,
): void {
  const { arrayExpr, param, key, mapPreamble, mapPreambleDeclaredNames } = lookup
  const preambleLine = preambleLineForHandler(mapPreamble, mapPreambleDeclaredNames, ev.handler)
  ls.push(`      const __bfLi = ${varSlotId(ev.childSlotId)}El.closest('[${DATA_KEY}]')`)
  ls.push(`      if (__bfLi) {`)
  ls.push(`        const __bfKey = __bfLi.getAttribute('${DATA_KEY}')`)
  ls.push(`        const __bfRows = ${arrayExpr}`)
  ls.push(`        const __bfIdx = __bfRows.findIndex((${param}, ${keyIndex}) => String(${key}) === __bfKey)`)
  ls.push(`        if (__bfIdx !== -1) {`)
  ls.push(`          const ${param} = __bfRows[__bfIdx]`)
  ls.push(`          const ${keyIndex} = __bfIdx;`)
  if (preambleLine) ls.push(`          ${preambleLine}`)
  ls.push(`          ;${handlerCall}`)
  ls.push(`        }`)
  ls.push(`      }`)
}

function emitKeyedLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: KeyedItemLookup,
): void {
  const { arrayExpr, param, key, mapPreamble, mapPreambleDeclaredNames, hasBindings, indexParam } = lookup
  const preambleLine = preambleLineForHandler(mapPreamble, mapPreambleDeclaredNames, ev.handler)

  // The key runs as authored, under the authored param (as `loopKeyFn` builds
  // it), so no text is rewritten and no name in it can be captured.
  const matchesRow = `(${param}) => String(${key}) === __bfKey`
  // `box().kids.map(box => …)`: declaring `box` beside the array expression
  // would be a TDZ read, so the item is looked up first.
  const shadows = !hasBindings && arrayReads(arrayExpr, param)
  const findIndex = `${arrayExpr}.findIndex(${matchesRow})`
  const index = indexBinding(ev.handler, preambleLine, indexParam, shadows ? '__bfIdx' : findIndex, keyedIndexCollides(ev, lookup, shadows))
  ls.push(`      const __bfLi = ${varSlotId(ev.childSlotId)}El.closest('[${DATA_KEY}]')`)
  ls.push(`      if (__bfLi) {`)
  ls.push(`        const __bfKey = __bfLi.getAttribute('${DATA_KEY}')`)
  if (hasBindings || shadows) {
    // TDZ-safe shape — see #951.
    ls.push(`        const __bfLoopItem = ${arrayExpr}.find(${matchesRow})`)
    if (shadows && index.line) ls.push(`        const __bfIdx = ${findIndex}`)
    ls.push(`        if (__bfLoopItem !== undefined) {`)
    ls.push(`          const ${param} = __bfLoopItem`)
    pushRowStatements(ls, '          ', index, preambleLine)
    // Leading `;` (not just relying on the preceding line's own
    // semicolon): `handlerCall` always starts with `(` — an ASI hazard
    // pre-existing in this branch even with neither optional line above
    // (`const ${param} = __bfLoopItem` has no trailing `;`), which glues
    // the call onto it as `__bfLoopItem(...)` and throws
    // `TypeError: __bfLoopItem is not a function`. Defend at the one
    // emission point rather than chasing every preceding-line shape.
    ls.push(`          ;${handlerCall}`)
    ls.push(`        }`)
  } else {
    // The preamble (when referenced) and the handler call both run INSIDE
    // the item null guard — a `.find()` miss (stale-DOM race, e.g. the
    // clicked row's key no longer in the current array) must short-circuit
    // before a preamble that dereferences the item ever runs (BUG-4).
    // Every item guard here tests for that miss (`undefined`), never
    // truthiness: a row item can be `0`, `''` or `false` (#3433).
    ls.push(`        const ${param} = ${arrayExpr}.find(${matchesRow})`)
    ls.push(`        if (${param} !== undefined) {`)
    pushRowStatements(ls, '          ', index, preambleLine)
    ls.push(`          ;${handlerCall}`)
    ls.push(`        }`)
  }
  ls.push(`      }`)
}

/** Nested-loop event — multi-level data-key-N resolution. */
function emitNestedKeyedLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: KeyedItemLookup,
): void {
  const { arrayExpr, param, key, mapPreamble, mapPreambleDeclaredNames, hasBindings, indexParam } = lookup
  const preambleLine = preambleLineForHandler(mapPreamble, mapPreambleDeclaredNames, ev.handler)

  const evVar = varSlotId(ev.childSlotId)
  for (const nested of ev.nestedLoops) {
    const dataAttr = keyAttrName(nested.depth)
    ls.push(`      const __bfInnerLi${nested.depth} = ${evVar}El.closest('[${dataAttr}]')`)
    ls.push(`      const __bfInnerKey${nested.depth} = __bfInnerLi${nested.depth}?.getAttribute('${dataAttr}')`)
  }
  ls.push(`      const __bfOuterLi = ${evVar}El.closest('[${DATA_KEY}]')`)
  ls.push(`      const __bfOuterKey = __bfOuterLi?.getAttribute('${DATA_KEY}')`)
  const matchesOuterRow = `(${param}) => String(${key}) === __bfOuterKey`
  const shadows = !hasBindings && arrayReads(arrayExpr, param)
  const findIndex = `${arrayExpr}.findIndex(${matchesOuterRow})`
  const index = indexBinding(ev.handler, preambleLine, indexParam, shadows ? '__bfIdx' : findIndex, keyedIndexCollides(ev, lookup, shadows))
  if (hasBindings || shadows) {
    ls.push(`      const __bfLoopItem = ${arrayExpr}.find(${matchesOuterRow})`)
    if (shadows) {
      if (index.line) ls.push(`      const __bfIdx = ${findIndex}`)
      ls.push(`      {`)
    }
    ls.push(`      const ${param} = __bfLoopItem${hasBindings ? ' ?? ({})' : ''}`)
  } else {
    ls.push(`      const ${param} = ${arrayExpr}.find(${matchesOuterRow})`)
  }
  // `nested.key` may be null for unkeyed loops; coerce to '' so the lookup
  // silently no-ops (String() never matches a real key). A key that reads the
  // declared index needs it as the predicate's second param.
  const nestedPredicate = (nested: LoopChildEvent['nestedLoops'][number]) => {
    const readsIndex = !!nested.index && extractFreeIdentifiersFromText(nested.key ?? '').has(nested.index)
    const params = readsIndex ? `${nested.param}, ${nested.index}` : nested.param
    return `(${params}) => String(${nested.key ?? ''}) === __bfInnerKey${nested.depth}`
  }
  for (const nested of ev.nestedLoops) {
    const outerRef = hasBindings ? '__bfLoopItem' : param
    ls.push(`      const ${nested.param} = ${outerRef} !== undefined ? ${applyObjectIterationWrap(nested, nested.array)}.find(${nestedPredicate(nested)}) : undefined`)
  }
  const outerGuard = hasBindings ? '__bfLoopItem' : param
  const allParams = [outerGuard, ...ev.nestedLoops.map(n => n.param)]
  // Preamble and idx binding run INSIDE the combined item guard (BUG-4) —
  // a nested `.find()` miss must short-circuit before the preamble runs.
  ls.push(`      if (${allParams.map(p => `${p} !== undefined`).join(' && ')}) {`)
  pushRowStatements(ls, '        ', index, preambleLine)
  pushNestedHandlerCall(ls, ev, handlerCall, '        ', (nested) =>
    `${applyObjectIterationWrap(nested, nested.array)}.findIndex(${nestedPredicate(nested)})`)
  ls.push(`      }`)
  if (shadows) ls.push(`      }`)
}

function emitDynamicIndexLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: DynamicIndexItemLookup,
): void {
  const { arrayExpr, param, mapPreamble, mapPreambleDeclaredNames, hasBindings, indexParam } = lookup
  const preambleLine = preambleLineForHandler(mapPreamble, mapPreambleDeclaredNames, ev.handler)
  const index = indexBinding(ev.handler, preambleLine, indexParam, '__bfIdx', false)
  ls.push(`      const __bfLi = ${varSlotId(ev.childSlotId)}El.closest('li, [bf-i]')`)
  ls.push(`      if (__bfLi && __bfLi.parentElement) {`)
  ls.push(`        const __bfIdx = Array.from(__bfLi.parentElement.children).indexOf(__bfLi)`)
  if (hasBindings || arrayReads(arrayExpr, param)) {
    ls.push(`        const __bfLoopItem = ${arrayExpr}[__bfIdx]`)
    ls.push(`        if (__bfLoopItem !== undefined) {`)
    ls.push(`          const ${param} = __bfLoopItem`)
    pushRowStatements(ls, '          ', index, preambleLine)
    ls.push(`          ;${handlerCall}`)
    ls.push(`        }`)
  } else {
    // Preamble and idx binding run INSIDE the item null guard (BUG-4) — an
    // out-of-range index (stale-DOM race) must short-circuit first.
    ls.push(`        const ${param} = ${arrayExpr}[__bfIdx]`)
    ls.push(`        if (${param} !== undefined) {`)
    pushRowStatements(ls, '          ', index, preambleLine)
    ls.push(`          ;${handlerCall}`)
    ls.push(`        }`)
  }
  ls.push(`      }`)
}

function emitStaticIndexLookup(
  ls: string[],
  ev: LoopChildEvent,
  handlerCall: string,
  lookup: StaticIndexItemLookup,
  containerVar: string,
): void {
  const { arrayExpr, param, mapPreamble, mapPreambleDeclaredNames, offset, indexParam } = lookup
  const preambleLine = preambleLineForHandler(mapPreamble, mapPreambleDeclaredNames, ev.handler)
  // A nested row shares the block the index is declared in.
  const collides = indexParam !== null && ev.nestedLoops.some((n) => rowNames(n).includes(indexParam) || arrayReads(n.array, indexParam))
  const index = indexBinding(ev.handler, preambleLine, indexParam, '__idx', collides)
  ls.push(`      let __el = ${varSlotId(ev.childSlotId)}El`)
  ls.push(`      while (__el.parentElement && __el.parentElement !== ${containerVar}) __el = __el.parentElement`)
  ls.push(`      if (__el.parentElement === ${containerVar}) {`)
  const idxOffset = buildLoopChildIndexSubtraction(offset ?? undefined)
  ls.push(`        const __idx = Array.from(${containerVar}.children).indexOf(__el)${idxOffset}`)
  const shadows = arrayReads(arrayExpr, param)
  const item = shadows ? '__bfLoopItem' : param
  ls.push(`        const ${item} = ${arrayExpr}[__idx]`)
  // Preamble and idx binding run INSIDE the item null guard (BUG-4) — an
  // out-of-range index (stale-DOM race) must short-circuit first.
  ls.push(`        if (${item} !== undefined) {`)
  if (shadows) ls.push(`          const ${param} = __bfLoopItem`)
  // Nested static `.map()` params (#3240): static arrays carry no
  // data-key markers, so — unlike `emitNestedKeyedLookup`, which
  // resolves each level via `closest('[data-key-N]')` — each nested level's
  // item is recovered positionally, the same way hydration wires up a
  // nested static loop's own bindings (`stringify/static-array-child-init.ts`'s
  // `__ic`/`indexOf` shape, #2798): scope a `containerSlotId` lookup inside
  // the previously-resolved row, walk the ORIGINAL event target up to that
  // container's direct child, and read its position. The positional lookups
  // run inside this guard (not above) because a nested `array` expression
  // may read the outer `param` (e.g. `CHOICES[group]`), which must exist
  // first; the params themselves are declared just below, once every
  // level's index has resolved (see `emitNestedIndexParams`'s docstring on
  // why the guard is on the indices, not the params).
  const { guardNames: nestedGuardNames, paramLines: nestedParamLines } = emitNestedIndexParams(ls, ev, '__el', '          ')
  const guarded = nestedGuardNames.length > 0
  if (guarded) ls.push(`          if (${nestedGuardNames.join(' && ')}) {`)
  const bodyIndent = guarded ? '            ' : '          '
  for (const line of nestedParamLines) ls.push(`${bodyIndent}${line}`)
  pushRowStatements(ls, bodyIndent, index, preambleLine)
  pushNestedHandlerCall(ls, ev, handlerCall, bodyIndent, (nested) => `__iidx${nested.depth}`)
  if (guarded) ls.push(`          }`)
  ls.push(`        }`)
  ls.push(`      }`)
}

/**
 * Resolve each nested (inner) `.map()`'s item for an index-based item lookup
 * (#3240). `ev.nestedLoops` is ordered outermost-first (depth 1, 2, …); each
 * entry's `containerSlotId` (the slot id of the element enclosing that
 * level's loop, or `null` when the loop's items are direct children of the
 * previous level's row) is looked up scoped to the previously-resolved row
 * element — never document-wide — so a same-id container in a sibling row
 * never collides. `baseScopeVar` is the already-resolved OUTERMOST row
 * element (`__el`, `static-index`'s own resolved row); the walk-up at every
 * level still starts from the actual event-target slot element
 * (`<childSlotId>El`), since that is the only DOM reference this dispatcher
 * holds — walking it up to become a direct child of each level's container
 * recovers that level's row regardless of how many levels are nested
 * beneath it.
 *
 * Emits the positional index resolution (`__icN`/`__irN`/`__iidxN`) for
 * every level up front, and returns it split into two pieces the caller
 * assembles around the rest of the handler body:
 *
 *   - `guardNames`: one `<idxVar> >= 0` condition per level, meant to be
 *     `&&`-joined into the guard that wraps the param declarations and the
 *     handler call.
 *   - `paramLines`: one `const <nested.param> = <array>[<idxVar>]` per
 *     level, in depth order, meant to be pushed INSIDE that guard.
 *
 * The guard checks the resolved INDEX, not the item's truthiness — unlike
 * an earlier version of this function, which declared `const <param> =
 * <idx> >= 0 ? <array>[<idx>] : undefined` and left the caller to guard on
 * `<param>` directly. That silently dropped a click on a falsy item
 * (`NUMS = [0, 1, 2]`, clicking `0`) since `if (0)` is false, and threw a
 * `TypeError` for a destructured `nested.param` (`({ id, label }) => ...`
 * destructuring `undefined` on a miss) since `if ({ id, label })` is always
 * true regardless of whether the lookup actually resolved. Guarding on the
 * index and declaring the (possibly-destructured) param only once every
 * level's index is known to be `>= 0` fixes both: a `0` item still passes
 * `__iidxN >= 0`, and a destructured param is never handed `undefined`.
 *
 * Declaring the params in depth order (rather than each next to its own
 * index computation) still lets a nested `array` expression read an outer
 * level's param (e.g. `CHOICES[group]`) — the container/row/index
 * computations for every level never depend on any level's param, only on
 * DOM structure, so they can all run first regardless of param order; only
 * the actual item lookups (`paramLines`) need the depth ordering, and the
 * caller pushes them in the order this function returns them.
 *
 * Returns `{ guardNames: [], paramLines: [] }` (emitting nothing) when
 * `ev.nestedLoops` is empty, so a non-nested event's emitted lines are
 * unchanged.
 *
 * Only `emitStaticIndexLookup` calls this today. `emitDynamicIndexLookup`
 * (the other unkeyed item-lookup shape) never sees a non-empty
 * `ev.nestedLoops`: a dynamic (non-static-array) loop with a nested `.map()`
 * always sets `useElementReconciliation`
 * (`collect-elements.ts`'s `decideLoopRendering`), which routes it to the
 * composite/element-reconciliation emission path — a direct
 * `addEventListener` on each row at creation, not this delegated dispatcher
 * — regardless of whether the outer loop has a key (verified by compiling
 * both a keyed and an unkeyed reactive outer array with a nested static
 * `.map()`: both emit `mapArray` + a direct per-row listener, never
 * `static-index`/`dynamic-index`/`keyed` delegation for the inner event).
 */
function emitNestedIndexParams(
  ls: string[],
  ev: LoopChildEvent,
  baseScopeVar: string,
  indent: string,
): { guardNames: string[]; paramLines: string[] } {
  const evVar = varSlotId(ev.childSlotId)
  const guardNames: string[] = []
  const paramLines: string[] = []
  let scopeVar = baseScopeVar
  for (const nested of ev.nestedLoops) {
    const containerVarName = `__ic${nested.depth}`
    const rowVarName = `__ir${nested.depth}`
    const idxVarName = `__iidx${nested.depth}`
    const containerExpr = nested.containerSlotId
      ? `${scopeVar}.querySelector('[bf="${nested.containerSlotId}"]') || ${scopeVar}`
      : scopeVar
    ls.push(`${indent}const ${containerVarName} = ${containerExpr}`)
    ls.push(`${indent}let ${rowVarName} = ${evVar}El`)
    ls.push(`${indent}while (${rowVarName}.parentElement && ${rowVarName}.parentElement !== ${containerVarName}) ${rowVarName} = ${rowVarName}.parentElement`)
    const offsetSuffix = buildLoopChildIndexSubtraction(nested.offset)
    ls.push(`${indent}const ${idxVarName} = ${rowVarName}.parentElement === ${containerVarName} ? Array.from(${containerVarName}.children).indexOf(${rowVarName})${offsetSuffix} : -1`)
    guardNames.push(`${idxVarName} >= 0`)
    paramLines.push(`const ${nested.param} = ${applyObjectIterationWrap(nested, nested.array)}[${idxVarName}]`)
    scopeVar = rowVarName
  }
  return { guardNames, paramLines }
}
