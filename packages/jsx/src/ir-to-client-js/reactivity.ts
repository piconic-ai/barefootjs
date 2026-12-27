/**
 * Reactivity detection: reactive expression checking, event/ref collection.
 */

import { type IRNode, type IRElement, type IRComponent, type IRLoop, type IRProp, type LoopParamBinding, type OriginInfo, pickAttrMetaFromIR, isReactiveOrigin, isChildrenPropParam } from '../types.ts'
import type {
  ClientJsContext,
  ConditionalBranchEvent,
  ConditionalBranchRef,
  LoopChildBindings,
  LoopChildEvent,
  LoopChildReactiveAttr,
  LoopChildRef,
  LoopChildReactiveText,
  NestedLoop,
} from './types.ts'
import { attrValueToString, freeIdsFromRefs, tokenContainsIdent } from './utils.ts'
// `resolveLoopOffset` lives in `collect-elements.ts` (the sibling-offset
// pre-pass, #1693) — imported here (not duplicated) so the delegated-event
// `NestedLoop` chain built below resolves the SAME static-sibling-count
// offset the hydration-side `NestedLoop` (`collectInnerLoops`) already
// applies, rather than growing a second copy of that resolution (#3240
// follow-up). `collect-elements.ts` imports several collectors back from
// this module, so this is a deliberate circular import; both sides only use
// the other's export inside function bodies invoked well after module init,
// never at top-level, so the cycle resolves safely.
import { resolveLoopOffset } from './collect-elements.ts'
import { expandConstantForReactivity } from './prop-handling.ts'
import { extractFreeIdentifiersFromText } from './csr-substitute.ts'
import { walkIR, stopAt } from './walker.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { identifierCallPattern } from '../identifier-pattern.ts'
import { isEventHandlerName } from '../event-handler-name.ts'

/**
 * Build the `BindingScope` for one loop row's own bindings — item /
 * destructured param / index names plus (when supplied) the `.map()`
 * callback's preamble locals (#2447) — for the `expandConstantForReactivity`
 * shadow guard (#2482 Stage 1b). `undefined` when there's no enclosing loop
 * (`loopParam` unset), matching every caller's existing "no loop" shape.
 *
 * `loopIndex` (Copilot review on #2595): a `.map((item, i) => ...)`
 * callback's second param is a real row-scoped binding exactly like
 * `item` — an `i`-shadows-a-module-const attr/text (e.g.
 * `data-idx={/* @client *\/ i}`) const-folds to the outer value exactly
 * like an item-param shadow does when the index name isn't in scope.
 * Only guarded when the CALLER passes it in, though — none of the
 * `collectLoopChild*` collectors' own callers threaded the IR loop's
 * `index` field through before this fix (see each call site's own
 * `undefined`/omitted-arg default), so `undefined` here still means "not
 * guarded," not "no index param."
 *
 * `parentScope` (#2861): stacks this loop-row frame on top of an
 * ENCLOSING loop's own scope, rather than always starting from
 * `BindingScope.EMPTY` — for a nested `.map()` inside another `.map()`'s
 * JSX body. `BindingScope.lookup`/`valueBoundNames` search innermost-first
 * across every frame, so a row expression referencing the OUTER loop's
 * item/index (with no dependency on the INNER loop's own item/index or any
 * signal) is still granted a slot and classified reactive, instead of
 * silently returning `'none'` because only the inner-most frame was ever
 * visible. Omitted (or `undefined`) for a loop with no enclosing loop —
 * identical to the pre-#2861 shape.
 */
export function buildLoopRowScope(
  loopParam?: string,
  loopParamBindings?: readonly LoopParamBinding[],
  preambleNames?: ReadonlySet<string>,
  loopIndex?: string | null,
  parentScope?: BindingScope,
): BindingScope | undefined {
  if (!loopParam) return undefined
  return (parentScope ?? BindingScope.EMPTY).enterLoopRow({
    param: loopParam,
    paramBindings: loopParamBindings,
    index: loopIndex,
    preamble: preambleNames && preambleNames.size > 0 ? { declaredNames: [...preambleNames] } : undefined,
  })
}

/**
 * Phase 2 reactivity detection: determines if a code expression needs `createEffect`
 * wrapping during IR → Client JS generation.
 *
 * This operates on string expressions (already extracted from IR), using regex matching
 * against known signal getters, memo names, and prop parameter names.
 *
 * Unlike Phase 1's `isReactiveExpression` (in jsx-to-ir.ts), this function:
 * - Has NO access to TypeChecker or AST — works purely on expression strings
 * - Does NOT follow local constants (constant taint analysis is Phase 1's job)
 * - Skips `children` props because children are server-rendered and should not
 *   trigger `createEffect` wrapping on the client
 */
/**
 * Decision about whether an expression should be wrapped in `createEffect`
 * for client-side reactivity. The `reason` field surfaces *why* the wrap
 * was chosen (proven reactive vs Solid-style fallback) so the wrap-by-default
 * gates (#937 / #939–#943) stay debuggable rather than collapsing into a
 * single boolean.
 */
export type WrapDecision =
  | { wrap: false }
  | { wrap: true; reason: WrapReason }

export type WrapReason =
  /** Phase 1 analyzer proved the expression reads a signal/memo/prop. */
  | 'proven-reactive'
  /** Expression contains a call that looks like a signal getter / memo (AST flag). */
  | 'fallback-getter-calls'
  /** Expression contains an arbitrary `identifier()` call (AST flag — Solid-style fallback). */
  | 'fallback-function-calls'
  /** String-level `needsEffectWrapper` matched (signal getter / memo / prop name in expanded value). */
  | 'string-reactive'
  /** Expanded child-component prop value contains a `props.xxx` reference. */
  | 'props-access'

/**
 * AST-flag based wrap decision for IRExpression / IRConditional / nested
 * IRConditional nodes. Consults `origin.freeRefs` (the unified Phase 1
 * classification) first when available — this collapses the historic
 * `reactive || callsReactiveGetters || hasFunctionCalls` fan-out onto a
 * single source of truth.
 *
 * `node.reactive` is checked separately even though `jsx-to-ir.ts` already
 * OR-combines it with `isReactiveOrigin(origin)` at every populate site:
 * the legacy flag still covers shapes the origin-side classifier hasn't
 * been wired through (e.g. IRConditional nodes synthesized by deeper
 * dispatchers that haven't been migrated), and the duplication is cheap.
 * `callsReactiveGetters` / `hasFunctionCalls` remain as Solid-style
 * wrap-by-default fallbacks (#937, #941); they are NOT redundant with
 * origin because they capture call-shape information that `freeRefs`
 * doesn't carry.
 *
 * Pure literals and bare identifiers (no calls) stay un-wrapped because
 * their SSR value is already in the DOM.
 */
export function decideWrapFromAstFlags(node: {
  reactive?: boolean
  callsReactiveGetters?: boolean
  hasFunctionCalls?: boolean
  origin?: OriginInfo
}): WrapDecision {
  if (node.origin && isReactiveOrigin(node.origin)) {
    return { wrap: true, reason: 'proven-reactive' }
  }
  if (node.reactive) return { wrap: true, reason: 'proven-reactive' }
  if (node.callsReactiveGetters) return { wrap: true, reason: 'fallback-getter-calls' }
  if (node.hasFunctionCalls) return { wrap: true, reason: 'fallback-function-calls' }
  return { wrap: false }
}

/**
 * Wrap decision for native-element reactive attributes (#940). Combines the
 * string-level `needsEffectWrapper` check (recognises signal getters / memos /
 * prop names inside expanded local-const references) with the AST flags from
 * the source attribute expression.
 *
 * TODO(#1255): once `IRAttribute` carries `origin.freeRefs`, switch this to
 * `isReactiveOrigin(attr.origin)` so the attr path joins the unified
 * classification — `needsEffectWrapper` should then be deletable.
 */
export function decideWrapForAttr(
  expandedValue: string,
  ctx: ClientJsContext,
  attr: { callsReactiveGetters?: boolean; hasFunctionCalls?: boolean },
): WrapDecision {
  if (needsEffectWrapper(expandedValue, ctx)) return { wrap: true, reason: 'string-reactive' }
  if (attr.callsReactiveGetters) return { wrap: true, reason: 'fallback-getter-calls' }
  if (attr.hasFunctionCalls) return { wrap: true, reason: 'fallback-function-calls' }
  return { wrap: false }
}

/**
 * Wrap decision for child-component reactive props (#942). Adds a `props.xxx`
 * substring check on top of the attr decision: when the parent's prop is
 * forwarded into a child component, the child needs to re-read it through
 * createEffect so parent re-renders propagate.
 */
export function decideWrapForChildProp(
  expandedValue: string,
  ctx: ClientJsContext,
  prop: { callsReactiveGetters?: boolean; hasFunctionCalls?: boolean },
): WrapDecision {
  if (expandedValue.includes('props.')) return { wrap: true, reason: 'props-access' }
  return decideWrapForAttr(expandedValue, ctx, prop)
}

/**
 * Decide whether an expression should be re-evaluated inside `createEffect`.
 *
 * Optional `freeIdentifiers` (#1267) is the pre-computed `Set<string>` of
 * identifiers referenced by `expr`. When supplied, prop-name detection uses
 * `freeIdentifiers.has(name)` — an O(1) lookup that respects string-literal
 * / member-access tail / comment boundaries. When absent (callers that
 * synthesise the expression and have no AST source), the check falls back
 * to the lexer-aware `tokenContainsIdent`.
 *
 * The signal-getter and memo regexes (`\b<name>\s*\(`) still run against
 * the raw string — those are call-shape patterns, not bare-identifier
 * checks, and are outside the scope of #1267.
 *
 * A reference that only reaches a signal/memo/prop through an intervening
 * `const x__alias = x` hop is walked via `ctx.localConstants` below (#2723)
 * — see that block's own comment for why this lives here rather than on
 * `BindingScope` or a new tracking structure.
 */
export function needsEffectWrapper(
  expr: string,
  ctx: ClientJsContext,
  freeIdentifiers?: ReadonlySet<string>,
): boolean {
  return needsEffectWrapperCore(expr, ctx, freeIdentifiers, new Set())
}

/**
 * `needsEffectWrapper`'s actual body, with a `visitedConstants` accumulator
 * threaded through the local-constant recursion below so a cycle
 * (`const a = b; const b = a`) terminates instead of looping forever.
 */
function needsEffectWrapperCore(
  expr: string,
  ctx: ClientJsContext,
  freeIdentifiers: ReadonlySet<string> | undefined,
  visitedConstants: Set<string>,
): boolean {
  for (const signal of ctx.signals) {
    if (identifierCallPattern(signal.getter).test(expr)) {
      return true
    }
  }

  for (const memo of ctx.memos) {
    if (identifierCallPattern(memo.name).test(expr)) {
      return true
    }
  }

  // Check individual prop names (excluding children which is server-rendered
  // and should not trigger effect wrapping on the client)
  for (const prop of ctx.propsParams) {
    if (isChildrenPropParam(prop)) continue
    if (freeIdentifiers ? freeIdentifiers.has(prop.name) : tokenContainsIdent(expr, prop.name)) {
      return true
    }
  }

  // Fallback: detect props.xxx pattern directly when propsObjectName is known.
  // Catches cases where extractPropsFromType couldn't resolve inherited props
  // (e.g., CheckboxProps extends ButtonHTMLAttributes → 'disabled' not in propsParams).
  if (ctx.propsObjectName) {
    const propsAccess = new RegExp(`\\b${ctx.propsObjectName}\\.(?!children\\b)\\w+`)
    if (propsAccess.test(expr)) return true
  }

  // #2723: a bare `const x__alias = x` hop between a destructured prop and
  // its use site breaks every check above — `expr` (or its precomputed
  // `freeIdentifiers`) names the ALIAS, never the prop it stands for, so
  // none of the direct prop/signal/memo checks fire even though the value
  // is exactly as reactive as `x` itself. Phase 1's `isReactiveExpression`
  // already sees through this (`isPropsReference` / `isSignalOrMemoReference`
  // in jsx-to-ir.ts recursively walk `ctx.patterns.constants`, the
  // `TransformContext` twin of this function's `ctx.localConstants`) —
  // this is that SAME constant-chain walk, ported onto Phase 2's string
  // expression so its independent wrap decision agrees with Phase 1's
  // `hasReactiveAttributes` slotId decision instead of silently
  // disagreeing on whether the attribute gets a `createEffect` at all.
  //
  // This is NOT loop/callback binding resolution — `BindingScope` (#2482)
  // answers "what name is this loop row's own item/index/destructure
  // binding," a question with no bearing on a component-body `const`
  // aliasing a prop — so it does not belong there. It also isn't a new ad
  // hoc tracking structure: `ctx.localConstants` is the existing per-
  // component constant list this file already reads (see
  // `expandConstantForReactivity` above), walked here with a `visited`
  // guard for the same reason `free-refs.ts`'s `resolveConstantInitializerRefs`
  // carries one — a constant cycle must terminate, not loop forever.
  //
  // Constants whose initializer contains an arrow/function expression are
  // skipped, mirroring `resolveConstantInitializerRefs`'s `containsArrow`
  // skip: refs inside a function body run when (and if) the function is
  // invoked, not merely because something reads the bare function value.
  for (const constant of ctx.localConstants) {
    if (visitedConstants.has(constant.name)) continue
    if (constant.value === undefined || constant.containsArrow) continue
    const referenced = freeIdentifiers
      ? freeIdentifiers.has(constant.name)
      : tokenContainsIdent(expr, constant.name)
    if (!referenced) continue
    visitedConstants.add(constant.name)
    if (needsEffectWrapperCore(constant.value, ctx, constant.freeIdentifiers, visitedConstants)) {
      return true
    }
  }

  return false
}

/**
 * Why a given expression should be treated as reactive inside a loop item.
 *
 * Surfaces the three distinct reasons loop-child collectors care about:
 * - `signal-or-memo-or-prop` — the expression reads a signal getter, a memo,
 *   or a prop name (what `needsEffectWrapper` already classifies).
 * - `loop-param` — the expression reads the loop's item (or a destructured
 *   binding of it), which becomes a per-item signal accessor at runtime;
 *   the string-level `needsEffectWrapper` does not know about loop params.
 * - `loop-index` (#2861) — the expression reads ONLY the loop's index
 *   parameter (`.map((item, i) => ...)`'s `i`), with no item/signal/memo/prop
 *   read anywhere else in it (e.g. bare `{i}`, `class={i % 2 === 0 ? …}`).
 *   `mapArray`/`mapArrayAnchored` hand `renderItem` an index ACCESSOR
 *   exactly like the item accessor (#2859/#2860), and `mapArrayLazy` tracks
 *   a row's position on `entry.index` exactly like `entry.item` — but
 *   before this classification existed, nothing ever put such an
 *   expression in front of that machinery in the first place: Phase 1
 *   (`jsx-to-ir.ts`'s `referencesLoopParam`) already grants it a patchable
 *   slot via `BindingScope.valueBoundNames()` (item/index/destructure
 *   together), while this function — Phase 2 — had no equivalent case for
 *   the index alone, so the slot was written once at row-creation time and
 *   never revisited.
 *
 * `none` means none of the three applies and the collector can skip the
 * expression.
 *
 * Consolidates the duplicated reactive-classification check shared by
 * `collectLoopChildReactiveTexts`, `collectLoopChildReactiveAttrs`, and
 * `collectLoopChildConditionals`.
 */
export type ReactivitySource =
  | { kind: 'none' }
  | { kind: 'signal-or-memo-or-prop' }
  | { kind: 'loop-param'; param: string }
  | { kind: 'loop-index'; param: string }

/**
 * Classify a (constant-expanded) expression as reactive inside a loop item.
 * See `ReactivitySource` for the three reasons we care about. Loop-param
 * and loop-index matching take precedence so one of them is reported even
 * when the expression also reads a signal — the `kind` is purely
 * informational and collectors only care about `kind !== 'none'`.
 *
 * Takes the row's `BindingScope` (#2482) rather than a raw `(loopParam,
 * loopParamBindings)` pair so this reads the EXACT SAME query Phase 1's
 * `referencesLoopParam` reads (`scope.valueBoundNames()` — item/index/
 * destructure together) to decide whether an expression gets a patchable
 * slot at all. `undefined` means no enclosing loop.
 *
 * For destructured `.map()` callbacks (#951), a `'destructure'`-sourced
 * binding is reported as `loop-param` — the pattern text itself (e.g.
 * `{ id, label }`) never word-matches on a bare binding like `id`, so
 * iterating `valueBoundNames()` (rather than testing the raw param text)
 * is what catches a destructured reference at all.
 *
 * Item/destructure bindings are checked before the index so `loop-param`
 * wins when an expression reads both (e.g. `` `${item.id}-${i}` ``) — this
 * only affects which `kind` is reported, since every caller of this
 * function besides the two `ReactivitySource`-typed union members simply
 * tests `.kind !== 'none'`.
 */
export function classifyReactivity(
  expr: string,
  ctx: ClientJsContext,
  scope: BindingScope | undefined,
  freeIdentifiers?: ReadonlySet<string>,
): ReactivitySource {
  const has = (name: string): boolean =>
    freeIdentifiers ? freeIdentifiers.has(name) : tokenContainsIdent(expr, name)
  if (scope) {
    let indexHit: string | undefined
    for (const name of scope.valueBoundNames()) {
      if (!has(name)) continue
      const source = scope.lookup(name)?.binding.source
      if (source === 'index') {
        indexHit ??= name
        continue
      }
      return { kind: 'loop-param', param: name }
    }
    if (indexHit) return { kind: 'loop-index', param: indexHit }
  }
  if (needsEffectWrapper(expr, ctx, freeIdentifiers)) {
    return { kind: 'signal-or-memo-or-prop' }
  }
  return { kind: 'none' }
}

/**
 * Recursively collect all event handler expressions from an IR node tree.
 * Used to extract function identifiers from loop children.
 */
export function collectEventHandlersFromIR(node: IRNode): string[] {
  const handlers: string[] = []
  walkIR(node, null, {
    element: ({ node, descend }) => {
      for (const event of node.events) handlers.push(event.handler)
      descend()
    },
    component: ({ node, descend }) => {
      for (const prop of node.props) {
        if (isEventHandlerName(prop.name)) {
          const handler = attrValueToString(prop.value)
          if (handler) handlers.push(handler)
        }
      }
      descend()
    },
    // Non-container kinds (text / expression / slot) have no children, so
    // the walker's default no-descent behaviour is correct for them.
    // Every other container kind (fragment / conditional / if-statement /
    // provider / async / loop) uses the walker's default descent.
  })
  return handlers
}

/**
 * Traverse an IR tree depth-first, calling visitor for each element node.
 * Shared by collectConditionalBranchEvents, collectConditionalBranchRefs,
 * collectLoopChildRefs, and collectLoopChildEvents to avoid duplicating the
 * traversal logic.
 *
 * 'loop' is intentionally skipped. Nested .map() event delegation requires
 * a different approach (nested data-key lookup + inner loop variable
 * resolution) that isn't implemented yet. See memory:
 * compiler-reconcile-templates-events.md
 *
 * `stopAtReactiveConditionals` (#2347): when true, a nested `conditional`
 * with a `slotId` is NOT descended into — the caller is one that also
 * separately collects that nested conditional via `collectBranchConditionals`
 * / `collectLoopChildConditionals` and gives it its own `insert()` call, so
 * descending here too would double-bind (against the enclosing scope's own
 * initial template node, in addition to the nested conditional's own
 * `bindEvents` against whatever node `insert()` mounts). Defaults to false
 * because several callers (e.g. a plain nested `.map()`'s own per-item
 * bindings, `collectInnerLoops`'s non-branch path) have no such sibling
 * collector — for those, a slotId'd conditional's content is ONLY ever
 * reachable by unconditionally descending here, since it's inlined directly
 * into that scope's template rather than switched via its own `insert()`.
 */
function traverseElements(
  node: IRNode,
  visitor: (el: IRElement, domDepth: number) => void,
  stopAtReactiveConditionals = false,
): void {
  walkIR(node, 0, {
    element: ({ node: el, scope: domDepth, descend }) => {
      visitor(el, domDepth)
      descend(domDepth + 1)
    },
    loop: () => {
      // skip: nested-loop event delegation is handled separately
    },
    ...(stopAtReactiveConditionals
      ? {
          conditional: ({ node: c, scope: domDepth, descend }: { node: IRNode & { type: 'conditional' }; scope: number; descend: (s: number) => void }) => {
            if (!c.slotId) descend(domDepth)
          },
        }
      : {}),
  })
}

/**
 * Collect events from a conditional branch for use with insert().
 * These events will be bound via the branch's bindEvents function.
 *
 * Always stops at a nested reactive conditional (#2347): every caller
 * (`summarizeBranch`, `summarizeLoopChildBranch`) also collects that nested
 * conditional separately (`collectBranchConditionals` /
 * `collectLoopChildConditionals`), so its own `insert()`/bindEvents owns
 * its events.
 */
export function collectConditionalBranchEvents(node: IRNode): ConditionalBranchEvent[] {
  const events: ConditionalBranchEvent[] = []
  traverseElements(node, (el) => {
    if (el.slotId && el.events.length > 0) {
      for (const event of el.events) {
        events.push({
          slotId: el.slotId,
          eventName: event.name,
          handler: event.handler,
        })
      }
    }
  }, true)
  return events
}

/**
 * Collect refs from a conditional branch for use with insert().
 * These refs will be called via the branch's bindEvents function.
 *
 * Always stops at a nested reactive conditional (#2347): its sole caller
 * (`summarizeBranch`) also collects that nested conditional separately via
 * `collectBranchConditionals`, so its own `insert()`/bindEvents owns its refs.
 */
export function collectConditionalBranchRefs(node: IRNode): ConditionalBranchRef[] {
  const refs: ConditionalBranchRef[] = []
  traverseElements(node, (el) => {
    if (el.slotId && el.ref) {
      refs.push({
        slotId: el.slotId,
        callback: el.ref,
        ...(el.ssrPortalOwnerScope && { ssrPortalOwner: true }),
      })
    }
  }, true)
  return refs
}

/**
 * Collect imperative ref callbacks from a loop body for use inside the
 * `mapArray` per-item factory (#1244). Mirrors `collectConditionalBranchRefs`
 * but keys the entry on `childSlotId` to match the other per-item collectors
 * (`LoopChildEvent`, `LoopChildReactiveAttr`, `LoopChildReactiveText`).
 *
 * `traverseElements` already stops at nested loops, so refs on elements
 * inside a `.map().map()` are picked up by that nested loop's own collector
 * pass, not by the outer one.
 *
 * Also stops at a nested reactive conditional (#3009, matching
 * `collectConditionalBranchEvents`'s `true`): its caller collects that
 * conditional separately and gives its branches their own ref collection
 * (`LoopChildBranchSummary.refs`). Descending here too would hoist a
 * branch's ref to row level, where it fires only once at row creation
 * instead of on every branch activation — the bug #3009 fixed.
 */
export function collectLoopChildRefs(node: IRNode): LoopChildRef[] {
  const refs: LoopChildRef[] = []
  traverseElements(node, (el) => {
    if (el.slotId && el.ref) {
      refs.push({
        childSlotId: el.slotId,
        callback: el.ref,
        ...(el.ssrPortalOwnerScope && { ssrPortalOwner: true }),
      })
    }
  }, true)
  return refs
}

/**
 * Construct an empty `LoopChildBindings` value (#1244). Used wherever a
 * `LoopCore`-extending record is built without per-item bindings (e.g.
 * synthesized event-delegation `NestedLoop` chain entries) so the required
 * field is initialized.
 */
export function emptyLoopChildBindings(): LoopChildBindings {
  return {
    events: [],
    reactiveAttrs: [],
    reactiveTexts: [],
    refs: [],
    conditionals: [],
  }
}

/**
 * Collect detailed event info from loop children for event delegation.
 */
export function collectLoopChildEvents(node: IRNode): LoopChildEvent[] {
  const events: LoopChildEvent[] = []
  traverseElements(node, (el, domDepth) => {
    if (el.slotId) {
      for (const event of el.events) {
        events.push({
          eventName: event.name,
          childSlotId: el.slotId,
          handler: event.handler,
          nestedLoops: [],
          domDepth,
        })
      }
    }
  })
  return events
}

/**
 * Collect events from loop children INCLUDING nested inner loops.
 * Recursively descends into nested IRLoop nodes, building NestedLoop
 * for multi-level event delegation (data-key-N resolution).
 */
export function collectLoopChildEventsWithNesting(
  node: IRNode,
  initialNestingStack: NestedLoop[] = [],
  /**
   * The whole-component sibling-offset pre-pass (`computeLoopSiblingOffsets`,
   * `collect-elements.ts`), keyed by IR loop-node identity. Optional — a
   * caller with no sibling-offset data (none exist today) gets `nested.offset`
   * left `undefined`, same as before #3240's follow-up fix, rather than a
   * required param forcing every call site to thread an empty Map.
   */
  siblingOffsets?: Map<IRLoop, IRNode[]>,
): LoopChildEvent[] {
  type Scope = {
    nestingStack: NestedLoop[]
    lastElementSlotId: string | null
    domDepth: number
    /** Slot ids of the components below the row root whose `children`
     *  enclose the current node (#3695) — see `LoopChildEvent.receiverSlotIds`. */
    receivers: readonly string[]
  }
  const events: LoopChildEvent[] = []
  const initialScope: Scope = {
    nestingStack: initialNestingStack,
    lastElementSlotId: null,
    domDepth: 0,
    receivers: [],
  }
  walkIR(node, initialScope, {
    element: ({ node: el, scope, descend }) => {
      if (el.slotId) {
        for (const event of el.events) {
          events.push({
            eventName: event.name,
            childSlotId: el.slotId,
            handler: event.handler,
            nestedLoops: [...scope.nestingStack],
            domDepth: scope.domDepth,
            ...(el.slotId.startsWith('^') && scope.receivers.length > 0 && { receiverSlotIds: scope.receivers }),
          })
        }
      }
      descend({
        ...scope,
        lastElementSlotId: el.slotId ?? scope.lastElementSlotId,
        domDepth: scope.domDepth + 1,
      })
    },
    component: ({ node: c, scope, descend }) => {
      // The row's own root component is the lookup root, never a scope
      // between the element and it; a component nested below it renders the
      // forwarded element inside its own scope (#3695).
      descend(c !== node && c.slotId ? { ...scope, receivers: [...scope.receivers, c.slotId] } : scope)
    },
    loop: ({ node: l, scope, descend }) => {
      // Enter nested loop — push nesting info with container element's slotId.
      // `bindings` is required on every loop variant; populate as empty here
      // because this NestedLoop sub-record is only used as event-delegation
      // metadata (nestedLoops chain), not as a structurally-complete loop.
      // An inner row is its own lookup root, so the receivers restart.
      descend({
        ...scope,
        receivers: [],
        nestingStack: [
          ...scope.nestingStack,
          {
            kind: 'nested',
            depth: scope.nestingStack.length + 1,
            array: l.array,
            param: l.param,
            // The names a destructured `param` binds.
            paramBindings: l.paramBindings,
            // Event-delegation metadata only (see the field comment on
            // `NestedLoop.index`) — threaded for type-completeness (#2218)
            // so this record stays a structurally-valid `NestedLoop`, even
            // though delegated-handler index binding is handled separately
            // by `indexBinding` in `stringify/event-delegation.ts` (#2189).
            index: l.index,
            objectIteration: l.objectIteration,
            iterationShape: l.iterationShape,
            key: l.key,
            markerId: l.markerId,
            containerSlotId: scope.lastElementSlotId,
            bindings: emptyLoopChildBindings(),
            // #3240 follow-up: a static-index delegated event resolves each
            // nested level's item POSITIONALLY (`emitStaticIndexLookup` /
            // `emitNestedIndexParams` in `stringify/event-delegation.ts`),
            // so this level's item is wrong whenever anything precedes its
            // `.map()` within its container (a static sibling, or another
            // loop sharing the same parent) and this offset is left unset —
            // the keyed path's nested resolution (`data-key-N` + `find()`)
            // never needed it, which is why this field went unset from
            // #2189 through the original #3240 fix. Resolved the same way
            // the hydration-side `NestedLoop` does (`collectInnerLoops`
            // above, `offset: resolveLoopOffset(siblingOffsets.get(n))`).
            offset: siblingOffsets ? resolveLoopOffset(siblingOffsets.get(l)) : undefined,
          },
        ],
      })
    },
    conditional: ({ node: c, scope, descend }) => {
      // Reactive conditionals (slotId set) are managed by insert() + bindEvents.
      // Their events are collected into LoopChildConditional.whenTrue/FalseEvents
      // and emitted inside bindEvents — not via delegation (#839).
      if (!c.slotId) descend(scope)
    },
    // fragment / component / provider / async / if-statement use the default
    // auto-descent, which preserves scope (no domDepth bump, no stack push).
  })
  return events
}

/**
 * Collect child component nodes from a conditional branch for use with insert().
 * These components will be re-initialized via initChild() in the branch's bindEvents callback.
 *
 * @param node - The root IR node to traverse.
 * @param skipConditionals - When true, do not descend into nested `conditional`
 *   branches. Used when the caller collects those conditionals separately
 *   (e.g., inner-loop direct children vs. `childConditionals`), avoiding the
 *   double-initialization bug where the same component is emitted by both the
 *   outer path and the `insert()` bindEvents path (#929).
 */
export function collectConditionalBranchChildComponents(
  node: IRNode,
  skipConditionals = false,
): Array<{ name: string; slotId: string | null; props: IRProp[]; children: IRNode[] }> {
  return collectConditionalBranchComponentNodes(node, skipConditionals).map(c => ({
    name: c.name,
    slotId: c.slotId,
    props: c.props,
    children: c.children,
  }))
}

/**
 * The component nodes a conditional branch's `bindEvents` initializes —
 * THE definition of which children a branch owns. `collectConditionalBranchChildComponents`
 * (what the branch emits `initChild` for) and the main collector's static
 * child-init pass (which must skip exactly these, or the child is
 * initialized twice) both read it.
 */
export function collectConditionalBranchComponentNodes(node: IRNode, skipConditionals = false): IRComponent[] {
  const components: IRComponent[] = []
  // Loops never contain collected components via this walker; halting there
  // matches the pre-walker behaviour (no 'loop' case in the switch).
  // skipConditionals also halts at nested conditionals / if-statements.
  const stops = skipConditionals
    ? stopAt<null>('loop', 'conditional', 'ifStatement')
    : stopAt<null>('loop')
  walkIR(node, null, {
    ...stops,
    component: ({ node, descend }) => {
      components.push(node)
      // Recurse into children passed to this component.
      descend()
    },
  })
  return components
}

/**
 * Collect reactive text interpolations from loop children.
 * Includes expressions that read signals OR reference the loop parameter.
 * With per-item signals, loop param access (item().text) is reactive
 * because item is a signal accessor.
 *
 * `stopAtReactiveConditionals` (#2347): pass true only when the caller also
 * separately collects nested reactive conditionals (via
 * `collectLoopChildConditionals`) and gives each its own `insert()` /
 * bindEvents — otherwise a text inside such a conditional would bind twice.
 * Defaults to false: some callers (e.g. a plain nested `.map()`'s own
 * per-item bindings) have no sibling conditional collector, so a slotId'd
 * conditional's inlined content is only ever reachable by descending here.
 *
 * `preambleNames` (#2482 Stage 1b): the enclosing loop's `.map()` callback
 * preamble locals (#2447), when known — folded into the `expandConstantForReactivity`
 * shadow guard via `buildLoopRowScope` so a preamble local shadowing a
 * component/module const doesn't get const-folded here.
 *
 * `loopIndex` (Copilot review on #2595): the loop's index param name
 * (`.map((item, i) => ...)`'s `i`), when known — see `buildLoopRowScope`.
 */
export function collectLoopChildReactiveTexts(
  node: IRNode,
  ctx: ClientJsContext,
  loopParam?: string,
  loopParamBindings?: readonly LoopParamBinding[],
  stopAtReactiveConditionals = false,
  preambleNames?: ReadonlySet<string>,
  loopIndex?: string | null,
  /** Enclosing loop's own scope, for a NESTED loop (#2861) — see `buildLoopRowScope`. */
  parentScope?: BindingScope,
): LoopChildReactiveText[] {
  const texts: LoopChildReactiveText[] = []
  const scope = buildLoopRowScope(loopParam, loopParamBindings, preambleNames, loopIndex, parentScope)
  walkIR(node, false, {
    // Skip loop/async/if-statement subtrees — the original walker omitted
    // them; they have their own scopes (inner-loop reconciliation, async
    // boundaries, statement-level control flow).
    ...stopAt<boolean>('loop', 'async', 'ifStatement'),
    expression: ({ node: n, scope: insideConditional }) => {
      if (!n.slotId) return
      // #2389 — a preamble-patched region (see `IRLoop.preambleRegions`) has
      // its own claimed 'markup'-slot effect (`preambleRegions` in the
      // client-JS loop plan; slot unification A3, `@barefootjs/client/
      // runtime/claim-slots.ts`); it must never ALSO become a `reactiveTexts`
      // entry, which would patch it via `.textContent` and corrupt markup
      // (a `joinArrayChild` region's value is raw HTML, not text).
      if (n.preambleRegion) return
      const originFreeIds = freeIdsFromRefs(n.origin?.freeRefs)
      const expanded = expandConstantForReactivity(n.expr, ctx, originFreeIds, scope)
      // Include if expression reads signals OR references the loop parameter
      // (loop param becomes a signal accessor via per-item signals). Falls
      // back to the Solid-style AST-flag wrap decision — mirroring
      // `collectLoopChildReactiveAttrs`'s `callsReactiveGetters` /
      // `hasFunctionCalls` fallback (#1673) and the top-level text path's
      // `decideWrapFromAstFlags` gate (`collectElements`'s `expression`
      // handler) — so a loop-item text read through an opaque helper
      // (`textAt(i)` where `const textAt = (i) => rows()[i]`, which
      // `classifyReactivity` can't see through) still gets an update
      // effect instead of silently freezing at its SSR value (#2282).
      const reactive =
        classifyReactivity(expanded.expr, ctx, scope, expanded.freeIds).kind !== 'none'
        || decideWrapFromAstFlags(n).wrap
      if (!reactive) return
      texts.push({
        slotId: n.slotId,
        expression: expanded.expr,
        insideConditional: insideConditional || undefined,
        ...(expanded.freeIds !== undefined && { freeIdentifiers: expanded.freeIds }),
        ...(n.loopRowPropRead && { markup: true as const }),
      })
    },
    conditional: ({ node: c, descend }) => {
      // When stopAtReactiveConditionals is set, a reactive conditional
      // (slotId set) gets its own insert() call that rebinds its branch
      // text effects independently — descending here too would bind the
      // same expression twice, once against the enclosing scope's initial
      // node and once against insert()'s mounted node (#2347).
      if (!stopAtReactiveConditionals || !c.slotId) descend(true)
    },
  })
  return texts
}

/**
 * Collect reactive attributes from loop children.
 * These are dynamic attributes that read signals and need createEffect
 * to update the DOM when signals change.
 *
 * `stopAtReactiveConditionals` (#2347): see `collectLoopChildReactiveTexts` —
 * same semantics. Pass true only when the caller also separately collects
 * nested reactive conditionals and gives each its own `insert()`.
 *
 * `loopIndex` (Copilot review on #2595): see `collectLoopChildReactiveTexts`.
 */
/** Does any name in `names` appear in `set`? Iterates rather than
 *  spreading — this runs per attribute (Copilot review). Exported for
 *  `collectLoopChildConditionals`'s `readsPreamble` check (#2596), the
 *  condition-position twin of the attr check just below this uses it for. */
export function anyNameIn(names: Iterable<string>, set: ReadonlySet<string>): boolean {
  for (const n of names) if (set.has(n)) return true
  return false
}

export function collectLoopChildReactiveAttrs(
  node: IRNode,
  ctx: ClientJsContext,
  loopParam?: string,
  loopParamBindings?: readonly LoopParamBinding[],
  stopAtReactiveConditionals = false,
  preambleNames?: ReadonlySet<string>,
  loopIndex?: string | null,
  /** Enclosing loop's own scope, for a NESTED loop (#2861) — see `buildLoopRowScope`. */
  parentScope?: BindingScope,
): LoopChildReactiveAttr[] {
  const attrs: LoopChildReactiveAttr[] = []
  const scope = buildLoopRowScope(loopParam, loopParamBindings, preambleNames, loopIndex, parentScope)
  traverseElements(node, (el) => {
    if (el.slotId) {
      for (const attr of el.attrs) {
        if (attr.name === '...') continue
        // Literal / boolean variants are baked into the SSR template and
        // never react — skip them up front.
        if (attr.value.kind !== 'expression' && attr.value.kind !== 'template' && attr.value.kind !== 'spread') continue
        // `key` is a reconciliation-only prop: the html-template path renames
        // it to `data-key` for SSR + mapArray uses it via keyFn. Wiring it
        // again as a reactive DOM attr would (a) emit a non-standard `key=`
        // attribute on the live DOM, and (b) burn a no-op createEffect on
        // every loop item. See observation O-3 in tmp/emit-survey.
        if (attr.name === 'key') continue
        const valueStr = attrValueToString(attr.value)
        if (!valueStr) continue
        const expanded = expandConstantForReactivity(valueStr, ctx, attr.freeIdentifiers, scope)
        // `/* @client */` always defers via per-item createEffect
        // regardless of the reactivity classifier — matches the
        // top-level `collectElements.element` and the conditional
        // `collectBranchReactiveAttrs` carve-outs. Without this, the
        // SSR template strips the attribute (html-template) and no
        // hydrate-time binding is emitted, leaving the per-item
        // attribute permanently unset.
        //
        // `classifyReactivity` only proves reactivity for the loop item
        // accessor or a *directly* read signal/memo/prop. It does NOT see
        // through an opaque helper that reads an outer signal by index
        // (e.g. `widthAt(i)` where `const widthAt = (i) => items()[i].w`).
        // The top-level attribute path (`decideWrapForAttr`) wraps those
        // anyway via the Solid-style AST-flag fallback (#940); without the
        // same fallback here, the identical binding on a per-item element
        // freezes at its SSR value (#1673). Apply the same `callsReactiveGetters`
        // / `hasFunctionCalls` fallback so the loop-child path matches the
        // top-level one — a harmless over-wrap at worst (an effect that
        // subscribes to nothing runs once).
        // A `.map()` callback preamble local (#2447 follow-up). The
        // classifier cannot see it: `const cls = row.done ? …` makes `cls`
        // neither a signal read nor a loop-param read, so `class={cls}`
        // scored 'none' and the value froze at its row-construction value —
        // a same-key item update rewrote the sibling `{row.label}` text and
        // left the class stale. Its reactivity is the PREAMBLE's: whatever
        // the initializer read. Flag it and let the emitter re-run the
        // preamble ahead of the write (`stringifyReactiveEffects`), which is
        // the child-position `preambleRegions` treatment (#2389) applied to
        // the attribute position.
        const readsPreamble =
          preambleNames !== undefined &&
          preambleNames.size > 0 &&
          anyNameIn(expanded.freeIds ?? extractFreeIdentifiersFromText(expanded.expr), preambleNames)
        const reactive =
          classifyReactivity(expanded.expr, ctx, scope, expanded.freeIds).kind !== 'none'
          || readsPreamble
          || attr.callsReactiveGetters
          || attr.hasFunctionCalls
        if (!attr.clientOnly && !reactive) continue
        attrs.push({
          childSlotId: el.slotId,
          attrName: attr.name,
          expression: expanded.expr,
          ...pickAttrMetaFromIR(attr),
          ...(expanded.freeIds !== undefined && { freeIdentifiers: expanded.freeIds }),
          ...(readsPreamble && { readsPreamble: true }),
        })
      }
    }
  }, stopAtReactiveConditionals)
  return attrs
}
