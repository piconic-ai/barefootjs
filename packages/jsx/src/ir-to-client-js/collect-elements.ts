/**
 * IR tree traversal → collect elements into ClientJsContext.
 */

import { authoredArray } from '../optional-loop-source.ts'
import { collectNestedComponents } from '../jsx-to-ir.ts'
import { type AttrValue, type IRNode, type IRAttribute, type IRElement, type IRComponent, type IRConditional, type IRLoop, type IRProp, pickAttrMetaFromIR, mayAwaitLoad } from '../types.ts'
import type { ClientJsContext, ConditionalBranchChildComponent, ConditionalBranchReactiveAttr, BranchLoop, ConditionalBranchTextEffect, ConditionalElement, LoopChildBindings, LoopChildBranchSummary, LoopChildConditional, LoopOffset, NestedLoop } from './types.ts'
import { attrValueToString, freeIdsFromRefs, PROPS_PARAM, toHtmlAttrName, rowBoundNames, withRowAccessor, asClientRowLoop, type LoopParamSpec } from './utils.ts'
import { classifyReactivity, needsEffectWrapper, decideWrapForAttr, decideWrapForChildProp, decideWrapFromAstFlags, collectEventHandlersFromIR, collectConditionalBranchEvents, collectConditionalBranchRefs, collectConditionalBranchChildComponents, collectConditionalBranchComponentNodes, collectLoopChildEventsWithNesting, collectLoopChildReactiveAttrs, collectLoopChildReactiveTexts, collectLoopChildRefs, emptyLoopChildBindings, buildLoopRowScope, anyNameIn } from './reactivity.ts'
import { collectRawTextHost } from './raw-text-host.ts'
import { irToHtmlTemplate, irToPlaceholderTemplate, irChildrenToJsExpr, buildLoopSkeletonTemplate, computeSkeletonSlotPaths, renderFlatMapClientBody, renderFlatMapProjectionClientBody, flatMapCallbackHasKeyedLeaf, type SkeletonSlotPaths } from './html-template.ts'
import { detectRootNamespaceWrapTag } from './control-flow/stringify/template-parse.ts'
import { branchNeedsLiveRow, branchReadsPreambleLocal, reachesReactiveThroughLocalHelper, readsBeyondLoopScope } from './loop-scope-reads.ts'
import { expandDynamicPropValue, expandConstantForReactivity, resolveRestSpreadOrigin, resolveRestSpreadNames } from './prop-handling.ts'
import { extractFreeIdentifiersFromText } from './csr-substitute.ts'
import { walkIR, stopAt } from './walker.ts'
import { childPropsObjectExpr, codeSafeStringArray, isSpreadPropName, mergedExplicitPropExpr, spreadsCallerBag } from './child-props-object.ts'
import { buildLoopChainExpr } from '../loop-chain.ts'
import { classifyDOMProp } from '@barefootjs/shared'
import type { BindingScope } from '../scope/binding-scope.ts'
import { isEventHandlerName } from '../event-handler-name.ts'
import { codeSafeStringLiteral } from '../js-string-literal.ts'

/** Expressions that render nothing (0 DOM nodes) — `&&` / `?:` empty branches. */
const EMPTY_RENDER_EXPRS = new Set(['null', 'undefined', 'false', "''", '""', '``'])

/**
 * Number of *element* children a node contributes to its parent's `.children`
 * run — the collection that `container.children[idx]` indexes and that event
 * delegation's `Array.from(container.children).indexOf(...)` walks. `.children`
 * is element-only, so text / comment nodes never count.
 *
 * Returns a folded integer when the count is statically known, a JS expression
 * string when it depends on runtime state, or `null` when the element count is
 * statically undecidable (the caller then falls back to the legacy count):
 *   - element / component / provider / async → `1` (one root element)
 *   - text / empty-render expression (`null`/`false`/…) → `0`
 *   - plain loop → `(arr).length`; per-item-conditional / flatMap loop → `null`
 *     (renders a runtime-variable count, not `array.length`) (#1693)
 *   - conditional → fold to a number when both branches match, else
 *     `(cond ? t : f)`; `null` when a branch is undecidable (e.g. the `??`/`||`
 *     left operand, a bare expression that may render an element OR text)
 *   - fragment → sum of its children (transparent wrapper)
 *   - bare expression / slot / everything else → `null` (undecidable)
 */
function domElementCount(node: IRNode, countRowRoots: boolean): number | string | null {
  switch (node.type) {
    case 'element':
    case 'component':
    case 'provider':
    case 'async':
      return 1
    case 'text':
      return 0
    case 'expression':
      // `&&` / `?:` empty branches (`null`, `false`, …) render nothing; any
      // other expression may resolve to an element or to text — undecidable.
      return EMPTY_RENDER_EXPRS.has(node.expr.trim()) ? 0 : null
    case 'loop':
      // A per-item-conditional body (#1665) or flatMap renders a
      // runtime-variable element count per item, not `array.length`.
      if (node.bodyIsItemConditional || node.method === 'flatMap') return null
      const items = `(${buildLoopChainExpr({
        base: node.array,
        sortComparator: node.sortComparator,
        filterPredicate: node.filterPredicate,
        chainOrder: node.chainOrder,
      })}).length`
      const perItem = loopRowElementCount(node)
      return countRowRoots && perItem > 1 ? `${items} * ${perItem}` : items
    case 'conditional': {
      const t = domElementCount(node.whenTrue, countRowRoots)
      const f = domElementCount(node.whenFalse, countRowRoots)
      if (t === null || f === null) return null
      if (typeof t === 'number' && typeof f === 'number' && t === f) return t
      // Active branch chosen at runtime — reuse the raw `condition`, the exact
      // form `insert()` evaluates in the same init scope.
      return `(${node.condition} ? ${t} : ${f})`
    }
    case 'fragment':
      return sumElementCounts(node.children, countRowRoots)
    default:
      // slot / if-statement: element count not statically known.
      return null
  }
}

/**
 * Sum `domElementCount` over a run of nodes, folding the static part. Returns
 * `null` if any child's count is undecidable — the whole run is then unknown.
 */
function sumElementCounts(nodes: readonly IRNode[], countRowRoots: boolean): number | string | null {
  let staticCount = 0
  const dynamic: string[] = []
  for (const n of nodes) {
    const c = domElementCount(n, countRowRoots)
    if (c === null) return null
    if (typeof c === 'number') staticCount += c
    else dynamic.push(c)
  }
  if (dynamic.length === 0) return staticCount
  const parts = staticCount > 0 ? [String(staticCount), ...dynamic] : dynamic
  return parts.length === 1 ? parts[0] : `(${parts.join(' + ')})`
}

/**
 * Elements each item of `loop` renders: 1 for a single-root row, the number of
 * roots for a multi-root row made of intrinsic elements only, and 0 for any
 * other multi-root row. A component, conditional, expression or loop as a root
 * can render any number of elements, so such a row cannot be counted.
 */
function loopRowElementCount(loop: IRLoop): number {
  if (!loop.bodyIsMultiRoot) return 1
  return intrinsicRootCount(loop.children) ?? 0
}

/** The number of elements in `roots`, or `null` unless each one is intrinsic. */
function intrinsicRootCount(roots: readonly IRNode[]): number | null {
  let count = 0
  for (const root of roots) {
    if (root.type === 'element') count++
    else if (root.type === 'fragment') {
      const inner = intrinsicRootCount(root.children)
      if (inner === null) return null
      count += inner
    } else if (root.type !== 'text' || root.value.trim()) return null
  }
  return count
}

/**
 * Pre-#1693 element-count heuristic, used as the fallback for nodes whose count
 * `domElementCount` cannot decide. Mirrors the old `producesDomChild` exactly,
 * so an undecidable sibling contributes precisely what it did before this fix —
 * guaranteeing no regression on shapes the new counting can't improve (a bare
 * expression, a `??`/`||` fallback, a per-item-conditional loop).
 */
function legacyElementCount(node: IRNode): number {
  return node.type === 'element' || node.type === 'component' || node.type === 'provider'
    || node.type === 'async'
    || node.type === 'text' || (node.type === 'expression' && !node.reactive)
    || node.type === 'conditional'
    ? 1
    : 0
}

/**
 * Pre-pass: for every loop node in the IR tree, record the sibling nodes that
 * appear before it in its parent container. Read when constructing
 * TopLevelLoop and NestedLoop so the client JS can offset children[idx]
 * access past everything rendered ahead of the loop's items.
 *
 * Counting must happen for every container whose children render as a
 * contiguous run of DOM siblings into the same parent — not just `element`.
 * A loop nested directly inside a component (`<Wrapper><span/>{xs.map(...)}`
 * </Wrapper>`), fragment, provider, or async boundary has its preceding
 * siblings rendered as siblings of the loop's items too, so `children[idx]`
 * access is shifted exactly as it is under an element parent (#1688).
 *
 * Transparent containers (fragment / provider / async) render no DOM element
 * wrapper, so their children are siblings in the nearest ancestor element —
 * not in a container of their own. `recordRun` therefore threads ONE
 * preceding-sibling accumulator through them, so a loop inside a fragment sees
 * the parent element's earlier siblings too, not just the fragment's own
 * children (#1699). `<Box><hr/><hr/><>{xs.map(...)}</></Box>` must offset the
 * items past both `<hr/>`s.
 *
 * The siblings are stored raw; `resolveLoopOffset` turns each into its element
 * count via `domElementCount`. That generalisation closes the #1688 follow-up
 * (#1693): a preceding `.map()` contributes `array.length` and a preceding
 * conditional contributes a `(cond ? … : …)` term, both resolved at runtime —
 * a static-only count resolved later groups' nested children against the wrong
 * `children[idx]`, leaving them inert after hydration.
 *
 * Computed once up front (instead of during collection) so the offset data
 * lives in an explicit value rather than a module-level WeakMap mutated by
 * two separate traversals.
 */
export function computeLoopSiblingOffsets(root: IRNode): Map<IRLoop, IRNode[]> {
  const offsets = new Map<IRLoop, IRNode[]>()
  // Walk a flat DOM run, flattening transparent containers inline so their
  // children join the same preceding-sibling accumulator.
  const recordRun = (children: IRNode[], preceding: IRNode[]): void => {
    for (const child of children) {
      if (child.type === 'loop') {
        // Record the preceding run only when something precedes this loop (a
        // leading loop keeps bare `children[idx]`). `!offsets.has`: the
        // enclosing run records the loop first, in pre-order, with the full
        // preceding context; a later standalone visit of the transparent
        // wrapper (still descended for loops that sit *directly* in a root /
        // loop-body / branch fragment) must not overwrite it with a shorter
        // run.
        if (preceding.length > 0 && !offsets.has(child)) {
          offsets.set(child, [...preceding])
        }
        preceding.push(child)
      } else if (child.type === 'fragment' || child.type === 'provider' || child.type === 'async') {
        // Transparent: no element wrapper — its children render into this run.
        recordRun(child.children, preceding)
      } else {
        preceding.push(child)
      }
    }
  }
  const containerVisit = ({ node, descend }: { node: { children: IRNode[] }; descend: () => void }): void => {
    recordRun(node.children, [])
    descend()
  }
  walkIR(root, null, {
    element: containerVisit,
    component: containerVisit,
    fragment: containerVisit,
    provider: containerVisit,
    async: containerVisit,
    // `loop` / `conditional` / `if-statement` are not flat sibling
    // containers (their children are item bodies / branches), and leaves
    // (text / expression / slot) have no children — all rely on walkIR's
    // default descent with the same scope.
  })
  return offsets
}

/**
 * Resolve a loop's preceding-sibling run into the `LoopOffset` value object
 * stored on `TopLevelLoop` / `NestedLoop`: the folded static element count
 * plus one dynamic term (`(arr).length`, `(cond ? … : …)`) per sibling whose
 * count is only known at runtime. Siblings whose count is statically
 * undecidable fall back to `legacyElementCount` (the pre-#1693 behaviour).
 * Returns `undefined` when nothing precedes the loop (or only non-element
 * nodes do), so the loop keeps bare `children[idx]`.
 *
 * Exported for `collectLoopChildEventsWithNesting` (`reactivity.ts`), which
 * builds its own `NestedLoop` chain for delegated-event metadata and needs
 * the same static-sibling-count resolution the hydration side
 * (`collectInnerLoops`, below) already applies — see that call site's
 * comment (#3240 follow-up).
 */
export function resolveLoopOffset(
  preceding: IRNode[] | undefined,
  // False for a loop whose own rows cannot be counted: its offset stays what
  // it was before preceding rows' roots were counted.
  rowElementCount?: number,
): LoopOffset | undefined {
  if (!preceding || preceding.length === 0) return undefined
  let staticCount = 0
  const dynamicTerms: string[] = []
  for (const node of preceding) {
    const c = domElementCount(node, rowElementCount !== 0)
    if (c === null) staticCount += legacyElementCount(node)
    else if (typeof c === 'number') staticCount += c
    else dynamicTerms.push(c)
  }
  if (staticCount === 0 && dynamicTerms.length === 0) return undefined
  return { staticCount, dynamicTerms }
}

/**
 * Options controlling `collectInnerLoops` traversal and payload collection.
 *
 * The "general" traversal (default) descends into every subtree finding
 * every inner loop, tracking depth; the "branch" traversal (all three
 * options set, produced by `branchInnerLoopOptions()`) is used by
 * `collectLoopChildConditionals` to gather 1-level inner loops within a
 * conditional branch, where deeper loops and nested conditionals are
 * handled by the caller's separate collection paths (avoiding the
 * double-initialization bug fixed in #929).
 */
export interface CollectInnerLoopsOptions {
  /**
   * Collect per-item `childComponents` / `childEvents` / `childConditionals`
   * on each emitted NestedLoop. Used by branch callers whose `insert()`
   * bindEvents must wire each inner-loop item's event handlers, components,
   * and nested conditionals at runtime.
   */
  collectItemBindings?: boolean
  /**
   * Fixed template placeholder depth. When set, `irToPlaceholderTemplate`
   * uses this value instead of the tracked depth counter. Branch callers
   * always operate at depth 1 (loops inside a conditional inside a loop
   * item), independent of the general counter.
   */
  templateDepth?: number
  /**
   * Flat traversal: do NOT recurse into loop-body children or into
   * conditional branches. Branch callers need this because nested loops
   * have their own mapArray reconciliation and nested conditionals are
   * collected via `childConditionals` in the enclosing
   * `collectLoopChildConditionals` walk — descending here would
   * double-emit their metadata.
   */
  flatBranchMode?: boolean
}

/** Options preset for the "branch inner loops" use case. */
export const branchInnerLoopOptions: CollectInnerLoopsOptions = {
  collectItemBindings: true,
  templateDepth: 1,
  flatBranchMode: true,
}

/**
 * Collect inner-loop metadata from an IR subtree. Returns one `NestedLoop`
 * per `IRLoop` node found in the tree, using the nearest ancestor element's
 * slot id as the mapArray container.
 *
 * This is the unified collector shared by:
 *   - `collectElements` case 'loop' (via `decideLoopRendering`)
 *   - `collectBranchLoops` (via `decideLoopRendering`, branch-of-conditional loops)
 *   - `collectLoopChildConditionals` (with `branchInnerLoopOptions`, inner loops
 *     inside a conditional branch of a loop item — #830 Path A)
 *
 * Before Phase 2 (#1001), the third call site lived in `reactivity.ts` as
 * `collectBranchInnerLoops`; see that history for why the option preset
 * hard-codes `templateDepth: 1` and `flatBranchMode: true`.
 */
export function collectInnerLoops(
  nodes: IRNode[],
  siblingOffsets: Map<IRLoop, IRNode[]>,
  outerLoopParam?: string | LoopParamSpec,
  ctx?: ClientJsContext,
  options?: CollectInnerLoopsOptions,
): NestedLoop[] {
  type Scope = {
    parentSlotId: string | null
    depth: number
    insideCond: boolean
    /**
     * Every ancestor loop's own item/index binding, innermost-first
     * (#2861) — `undefined` above the outermost loop. Threaded (not just
     * captured once from `outerLoopParam`) so a THIRD-level-deep loop's row
     * sees BOTH its grandparent's and its immediate parent's bindings, not
     * only the outermost one: each `loop:` visit below pushes its own
     * frame via `buildLoopRowScope(..., scope.bindingScope)` before
     * descending into that loop's own children.
     */
    bindingScope: BindingScope | undefined
  }
  const result: NestedLoop[] = []
  const flat = options?.flatBranchMode === true
  const fixedDepth = options?.templateDepth
  const collectBindings = options?.collectItemBindings === true
  // Normalize to a spec regardless of which shape the caller passed (#2868
  // callers always pass a full spec; a bare string carries no bindings/index
  // of its own) — one shape feeds both the reactivity scope below and
  // `loopParamsForTemplate` inside the `loop:` visitor.
  const outerSpec: LoopParamSpec | undefined =
    typeof outerLoopParam === 'string' ? { param: outerLoopParam } : outerLoopParam
  const outerScope = buildLoopRowScope(outerSpec?.param, outerSpec?.bindings, undefined, outerSpec?.index)
  const initialScope: Scope = { parentSlotId: null, depth: 0, insideCond: false, bindingScope: outerScope }

  for (const root of nodes) {
    walkIR<Scope>(root, initialScope, {
      element: ({ node: el, scope, descend }) => {
        descend({ ...scope, parentSlotId: el.slotId ?? scope.parentSlotId })
      },
      component: ({ node: c, scope, descend }) => {
        // Use the component's own slotId as the container for inner loops,
        // so loops inside child components (e.g., SelectContent) use that
        // component's element as the mapArray container instead of __branchScope.
        descend({ ...scope, parentSlotId: c.slotId ?? scope.parentSlotId })
      },
      conditional: ({ scope, descend }) => {
        if (flat) return
        descend({ ...scope, insideCond: true })
      },
      loop: ({ node: n, scope, descend }) => {
        const emitDepth = fixedDepth ?? scope.depth + 1
        // This nested row reads its destructure bindings through its own
        // accessor, not the enclosing row's `__bfItem` (#3397).
        const rowBindings = withRowAccessor(n.paramBindings, n.markerId)
        // Generate item template for CSR rendering in mapArray.
        // Pass loopParams so expressions are wrapped at generation time (not post-hoc regex).
        // Forward destructured bindings (#951) so inner-loop template
        // references to the destructured locals are rewritten.
        // The outer spec skips the names this row rebinds (#3394).
        const loopParamsForTemplate = outerSpec
          ? [{ ...outerSpec, shadowed: rowBoundNames(n) }, { param: n.param, bindings: rowBindings, index: n.index }]
          : undefined
        const template = n.children.map(c => irToPlaceholderTemplate(c, undefined, emitDepth, loopParamsForTemplate)).join('')
        // Per-item bindings for inner loop body, collected uniformly when
        // ctx is available: reactiveTexts / reactiveAttrs / refs are each
        // classified against the loop's OWN param via `classifyReactivity`,
        // which already filters out non-reactive reads — a `refsOuter` gate
        // on texts alone (removed, #2264) wrongly used the FIXED top-level
        // loop param at every nesting depth, so an innermost loop whose
        // array only referenced its immediate parent (not the outermost
        // param) silently dropped its text-child update effect while the
        // sibling attribute effect (ungated) still fired. Refs need to fire
        // on every renderItem invocation (#1244).
        //   - events: only in `collectBindings` (branch) mode; the
        //     legacy non-branch path didn't wire them on `NestedLoop`
        //     because event delegation handles them through the parent's
        //     bindings instead.
        //   - conditionals: collected for EVERY inner loop, branch or not
        //     (#2706) — see the `stopAtReactiveConditionals: true` note
        //     below for why this must not be gated the same way events are.
        const bindings: LoopChildBindings = emptyLoopChildBindings()
        // Hoisted: one Set per loop, not one per child (Copilot review).
        const innerPreambleNames = preambleNamesOf(n)
        if (ctx) {
          for (const child of n.children) {
            // `stopAtReactiveConditionals: true` (#2347's parameter, #2706's
            // fix here) — a per-item conditional inside THIS loop's own row
            // now always gets its own `bindings.conditionals` entry (below)
            // and its own `insert()`, regardless of branch/general mode.
            // Descending past it here too (the pre-#2706 default) would
            // double-bind: once via insert()'s bindEvents, once via this
            // flat `insideConditional`-flagged reclaim-on-every-run effect
            // — the latter is also unsound on its own, since nothing
            // guarantees the branch's marker is mounted the moment this
            // effect first runs (issue-2706-nested-loop-conditional-slot
            // .test.ts's original repro).
            bindings.reactiveTexts.push(...collectLoopChildReactiveTexts(child, ctx, n.param, rowBindings, true, innerPreambleNames, n.index, scope.bindingScope))
            bindings.reactiveAttrs.push(...collectLoopChildReactiveAttrs(child, ctx, n.param, rowBindings, true, innerPreambleNames, n.index, scope.bindingScope))
            bindings.refs.push(...collectLoopChildRefs(child))
          }
          bindings.conditionals.push(...collectLoopChildConditionals(
            { type: 'fragment', children: n.children, loc: n.loc } as unknown as IRNode,
            ctx,
            siblingOffsets,
            n.param,
            rowBindings,
            innerPreambleNames,
            n.index,
            // Render a branch's HTML against the FULL ancestor chain (outer
            // loop(s) + this loop's own param), not just this loop's own
            // param — an inner-loop conditional arm can read an outer
            // loop's item/index too (#2868).
            loopParamsForTemplate,
            scope.bindingScope,
          ))
        }

        // Per-item bindings for branch-mode callers (child components,
        // events) — matches the pre-Phase 2 `collectBranchInnerLoops`
        // behaviour. Conditionals are collected above, uniformly.
        let childComponents: import('../types.ts').IRLoopChildComponent[] | undefined
        if (collectBindings) {
          // skipConditionals=true: components inside conditional branches
          // are collected separately via `childConditionals[i].whenTrue.childComponents`
          // (below). Including them here would double-init event handlers.
          const rawComps: Array<{ name: string; slotId: string | null; props: import('../types.ts').IRProp[]; children: IRNode[] }> = []
          for (const child of n.children) {
            rawComps.push(...collectConditionalBranchChildComponents(child, true))
          }
          if (rawComps.length > 0) {
            childComponents = rawComps.map(c => ({
              name: c.name,
              slotId: c.slotId,
              props: c.props.map(p => ({
                name: p.name,
                value: p.value,
                isEventHandler: isEventHandlerName(p.name),
              })),
              children: c.children,
              loopDepth: emitDepth,
            }))
          }

          for (const child of n.children) {
            bindings.events.push(...collectLoopChildEventsWithNesting(child, [], siblingOffsets))
          }
        }

        result.push({
          kind: 'nested',
          depth: emitDepth,
          array: n.array,
          authoredArray: authoredArray(n),
          arrayFreeIdentifiers: n.arrayFreeIdentifiers,
          param: n.param,
          paramBindings: rowBindings,
          index: n.index,
          key: n.key,
          keyReadsIndex: n.keyReadsIndex,
          markerId: n.markerId,
          bodyIsMultiRoot: n.bodyIsMultiRoot,
          rowElementCount: loopRowElementCount(n),
          bodyIsItemConditional: n.bodyIsItemConditional,
          iterationShape: n.iterationShape,
          objectIteration: n.objectIteration,
          containerSlotId: scope.parentSlotId,
          template,
          preamble: n.preamble,
          childComponents,
          componentSlotIds: new Set(
            collectNestedComponents(n.children).filter(c => !c.loopDepth).map(c => c.slotId),
          ),
          insideConditional: !flat && scope.insideCond ? true : undefined,
          offset: flat ? undefined : resolveLoopOffset(siblingOffsets.get(n), loopRowElementCount(n)),
          filterPredicate: n.filterPredicate ? { param: n.filterPredicate.param, raw: n.filterPredicate.raw } : undefined,
          sortComparator: n.sortComparator
            ? { paramA: n.sortComparator.paramA, paramB: n.sortComparator.paramB, raw: n.sortComparator.raw }
            : undefined,
          chainOrder: n.chainOrder,
          bindings,
        })
        // Branch-mode callers handle deeper nesting via their own collection paths.
        if (!flat) {
          // #2861: push THIS loop's own item/index frame onto the scope
          // stack before descending, so a loop found deeper still (depth 2+)
          // sees every ancestor's bindings, not just the outermost one.
          descend({
            ...scope,
            depth: scope.depth + 1,
            bindingScope: buildLoopRowScope(n.param, rowBindings, innerPreambleNames, n.index, scope.bindingScope),
          })
        }
      },
      // fragment / provider / async auto-descend with the same scope.
    })
  }
  return result
}


/**
 * Decide whether a loop's runtime rendering needs element reconciliation
 * (mapArray/mapArrayAnchored + composite item rendering) rather than the
 * simple template-per-item path, and collect inner-loop metadata for its body.
 *
 * Used by both the top-level `case 'loop'` in `collectElements` and the
 * branch-loop collector in `collectBranchLoops`. Each call site applies
 * its own final-emission rule over `innerLoops`. Static top-level loops
 * hydrate existing rows; branch-scoped loops materialize rows via mapArray
 * and therefore use composite rendering for static nested loops too.
 */
function decideLoopRendering(
  loop: IRLoop,
  siblingOffsets: Map<IRLoop, IRNode[]>,
  ctx: ClientJsContext | undefined,
  branchScope = false,
): { useElementReconciliation: boolean; innerLoops: NestedLoop[] | undefined } {
  const hasNestedComps = (loop.nestedComponents?.length ?? 0) > 0
  // Collect inner loops even when the outer item is a child component
  // (#1725): a `.map()` of components living inside the child component's
  // JSX children (e.g. `<SelectGroup>{items.map(...)}</SelectGroup>`) needs
  // its own `initChild` pass. `loop.children` is the single child-component
  // node; `collectInnerLoops` descends into its children to find the nested
  // loop. These only surface for static arrays (gated at the call site via
  // `isStaticArray && innerLoops.length`) so dynamic child-component loops —
  // which render through `createComponent` — are unaffected.
  const innerLoops = collectInnerLoops(
    loop.children,
    siblingOffsets,
    { param: loop.param, bindings: loop.paramBindings, index: loop.index },
    ctx,
  )
  const hasInnerLoops = (innerLoops?.length ?? 0) > 0
  const useElementReconciliation =
    !loop.childComponent && (!loop.isStaticArray || (branchScope && hasInnerLoops)) && (hasNestedComps || hasInnerLoops)
  return { useElementReconciliation, innerLoops }
}

/**
 * Whether a top-level loop carries its collected inner loops to the client
 * JS plans: a reconciled (composite) row, a static array's row, and a
 * component-root row (#3694), whose forwarded children's inner loops get
 * their event handlers wired per row (`buildForwardedInnerLoopsPlan`).
 */
function keepsInnerLoops(loop: IRLoop, useElementReconciliation: boolean, innerLoops: NestedLoop[] | undefined): boolean {
  if (useElementReconciliation) return true
  if (!innerLoops || innerLoops.length === 0) return false
  return loop.isStaticArray || !!loop.childComponent
}

/** Check whether an array of IR nodes contains any component nodes (recursively). */
function jsxChildrenContainComponent(nodes: IRNode[]): boolean {
  for (const node of nodes) {
    if (node.type === 'component') return true
    if (node.type === 'element' && jsxChildrenContainComponent(node.children)) return true
    if (node.type === 'fragment' && jsxChildrenContainComponent(node.children)) return true
    if (node.type === 'conditional') {
      if (jsxChildrenContainComponent([node.whenTrue, node.whenFalse])) return true
    }
  }
  return false
}

/**
 * One explicit prop's `initChild` props-object entry: its value expression,
 * and whether it is read through a getter (deferred, so reactive) or is a
 * plain data property.
 */
function componentInitPropValue(prop: Pick<IRProp, 'name' | 'value'>, ctx: ClientJsContext): { expr: string; getter: boolean } {
  if (isEventHandlerName(prop.name)) {
    // Event handlers reach here only as `expression` variants.
    return { expr: attrValueToString(prop.value) ?? prop.name, getter: false }
  }
  switch (prop.value.kind) {
    case 'jsx-children':
      if (jsxChildrenContainComponent(prop.value.children)) {
        return { expr: `__slot(() => ${irChildrenToJsExpr(prop.value.children)})`, getter: true }
      }
      return { expr: irChildrenToJsExpr(prop.value.children), getter: true }
    case 'expression':
    case 'template':
    case 'spread':
      return { expr: expandDynamicPropValue(attrValueToString(prop.value)!, ctx), getter: true }
    case 'literal':
      return { expr: codeSafeStringLiteral(prop.value.value), getter: false }
    case 'boolean-shorthand':
    case 'boolean-attr':
      // `boolean-attr` should not reach here for component props
      // (processComponentProps promotes it to boolean-shorthand), but handle
      // it defensively.
      return { expr: 'true', getter: false }
  }
}

/**
 * Which caller bag an element's spread attribute forwards, for
 * `applyRestAttrs`: its text resolved through any `const x__alias = x` hop
 * onto the rest/props binding (#2723, `resolveRestSpreadOrigin`). Null
 * when Phase 1 did not resolve the spread to the bag
 * (`SpreadAttr.callerBag`): a loop row or callback parameter spelled like
 * the rest binding is that binding (#3851).
 */
function callerBagSpreadOrigin(value: AttrValue, ctx: ClientJsContext): 'rest' | 'props' | null {
  if (value.kind !== 'spread' || value.callerBag === undefined) return null
  const spreadVal = attrValueToString(value) ?? ''
  return spreadVal ? resolveRestSpreadOrigin(ctx, spreadVal) : null
}

/**
 * The live `_p.<key>` read a closed-rest-expanded attribute binds to
 * (`IRAttribute.restExpandedKey`, #3057), with the value an earlier
 * attribute gave the key when the caller omits it, as SSR rendered it
 * (`IRAttribute.restFallback`, #3851).
 */
function restKeyLiveRead(attr: IRElement['attrs'][number]): string {
  const read = `${PROPS_PARAM}.${attr.name}`
  return attr.restFallback === undefined ? read : `${read} ?? (${attr.restFallback})`
}

/** Build propsExpr for a child component from its IR props. */
function buildComponentPropsExpr(comp: Pick<IRComponent, 'props' | 'children'>, ctx: ClientJsContext): string {
  return childPropsObjectExpr(comp.props, prop => componentInitPropValue(prop, ctx), {
    trailing: callerBagCallChildrenEntry(comp, ctx),
  })
}

/**
 * The `children` entry of a call that spreads one of the component's own
 * prop bags (`<Child {...rest}>…</Child>`, `<Child {...props}>…</Child>`)
 * and has JSX children: the children, spelled as a `children={…}` prop is
 * (`componentInitPropValue`), written last. JSX children are the call's
 * last `children`, so they win over a `children` key the bag carries, and a
 * bag that leaves `children` out (the component destructured it) still
 * hands the child what the call wrote: `{children}`, `{children ?? 'x'}`,
 * text or an element (#3714). Empty for a call without such a spread,
 * which has no caller `children` to tell apart from its own.
 */
function callerBagCallChildrenEntry(comp: Pick<IRComponent, 'props' | 'children'>, ctx: ClientJsContext): string[] {
  if (comp.children.length === 0 || !spreadsCallerBag(comp.props)) return []
  if (comp.props.some(prop => prop.name === 'children')) return []
  const value = componentInitPropValue({ name: 'children', value: { kind: 'jsx-children', children: comp.children } }, ctx)
  return value.expr === "''" ? [] : [`get children() { return ${value.expr} }`]
}

/**
 * Push reactive child-prop entries for a component node into `ctx.reactiveChildProps`.
 * Mirrors the wrap-decision pass done during propsExpr construction; kept as a dedicated
 * side-effect helper so `buildComponentPropsExpr` stays a pure function.
 */
function collectReactiveChildProps(node: IRComponent, ctx: ClientJsContext, alwaysMounted: boolean): void {
  for (const [index, prop] of node.props.entries()) {
    if (prop.name === '...' || prop.name.startsWith('...')) continue
    if (prop.value.kind === 'jsx-children') continue
    // `classifyDOMProp` is the single source of truth for "how does this prop
    // reach the DOM?" (`packages/shared/src/dom-prop.ts`). `applyRestAttrs`
    // reads it to build its own attribute set — everything whose kind is NOT
    // `ref` / `event` / `skip`. This mirror is the compile-time twin of that
    // loop, so it takes the same three exclusions from the same classifier
    // rather than re-deciding them by hand (#2749: the hand-rolled `on[A-Z]`
    // check covered events but not `ref`, so a `ref` on a child-component
    // call site was mirrored as `setAttribute('ref', String(<fn source>))` —
    // an attribute SSR never emits, failing the SSR-vs-hydrated snapshot and
    // shadowing the real binding `initChild` was already passing correctly).
    //
    // Two small widenings come with reading the shared classifier, both
    // intended. `skip` also covers a `children` prop reaching here as an
    // expression rather than as the `jsx-children` variant handled above —
    // `setAttribute('children', …)` was never a sensible mirror. And the
    // classifier's event test requires an actual A-Z at index 2, where the
    // old `name[2] === name[2].toUpperCase()` also matched non-letters
    // (`on-foo`, `on1x`), which are not DOM events and now mirror normally.
    //
    // Why not also exclude `innerHTML` here: `dangerouslySetInnerHTML` as a
    // reactive CHILD-COMPONENT prop is a separate, unmeasured shape — the
    // element-level path is what the `dangerous-inner-html*` fixtures cover.
    // Narrowing this mirror to the three kinds `applyRestAttrs` excludes keeps
    // the change to the classification `ref` was already missing.
    const domKind = classifyDOMProp(prop.name).kind
    if (domKind === 'ref' || domKind === 'event' || domKind === 'skip') continue
    // Only `expression` / `template` variants drive reactive prop forwarding.
    if (prop.value.kind !== 'expression' && prop.value.kind !== 'template') continue
    const valueExpr = attrValueToString(prop.value)!
    const expandedValue = expandDynamicPropValue(valueExpr, ctx)
    if (!decideWrapForChildProp(expandedValue, ctx, prop).wrap) continue
    const attrName = prop.name === 'className' ? 'class' : prop.name
    ctx.reactiveChildProps.push({
      componentName: node.name,
      slotId: node.slotId,
      propName: prop.name,
      attrName,
      alwaysMounted,
      expression: mergedExplicitPropExpr(node.props, index, expandedValue, spread => expandDynamicPropValue(attrValueToString(spread.value)!, ctx)),
      ...pickAttrMetaFromIR(prop),
    })
  }
}

/**
 * The components under `root` that nothing this component renders can remove or
 * remount: every ancestor is an element, a fragment or a provider. A branch, a
 * loop, an async boundary or another component's children are not certain.
 */
function alwaysMountedComponents(root: IRNode): Set<IRComponent> {
  const found = new Set<IRComponent>()
  const skip = (): void => {}
  walkIR(root, null, {
    conditional: skip,
    ifStatement: skip,
    loop: skip,
    async: skip,
    component: ({ node }) => { found.add(node) },
  })
  return found
}

/** Convert raw component info from IR traversal to ConditionalBranchChildComponent with built propsExpr. */
function buildBranchChildComponents(
  rawComponents: Array<{ name: string; slotId: string | null; props: IRProp[]; children: IRNode[] }>,
  ctx: ClientJsContext,
): ConditionalBranchChildComponent[] {
  return rawComponents.map(comp => ({
    name: comp.name,
    slotId: comp.slotId,
    propsExpr: buildComponentPropsExpr(comp, ctx),
  }))
}

/**
 * Walk the IR tree and populate `ctx` with every interactive / dynamic /
 * loop / conditional element that needs client-side wiring. Implemented
 * on top of `walkIR` — the per-kind visitor directly encodes this pass's
 * stop rules (loops are terminal because their body uses loop-scoped
 * variables; conditional branches flip the `insideConditional` scope flag
 * so text effects and conditional pushes gate correctly).
 */
export function collectElements(
  node: IRNode,
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
  insideConditional = false,
): void {
  // Child components an emitted conditional's branch initializes itself
  // (its `bindEvents` → `initChild`). The static child-init pass below
  // must skip exactly these: a second, parent-owned init of the same child
  // doubles every effect / listener and survives the branch's removal —
  // and once `insert()` re-renders the branch it even targets a detached
  // node, so `initChild`'s re-entry guard can't catch it.
  const branchOwnedComponents = new Set<IRComponent>()
  const mounted = insideConditional ? new Set<IRComponent>() : alwaysMountedComponents(node)
  const claimBranchComponents = (c: IRConditional): void => {
    for (const branch of [c.whenTrue, c.whenFalse]) {
      for (const comp of collectConditionalBranchComponentNodes(branch)) branchOwnedComponents.add(comp)
    }
  }
  walkIR<boolean>(node, insideConditional, {
    element: ({ node: el, scope: inCond, descend }) => {
      collectFromElement(el, ctx, inCond)
      // Raw-text host content (#3910). Inside a conditional branch the branch
      // template is re-evaluated on every change, which rewrites the content.
      if (!inCond) collectRawTextHost(el, ctx)
      descend()
    },
    expression: ({ node: ex, scope: inCond }) => {
      if (ex.clientOnly && ex.slotId) {
        ctx.clientOnlyElements.push({
          slotId: ex.slotId,
          expression: ex.expr,
          elidedPath: ex.markerless ? ex.elidedPath : undefined,
        })
        return
      }
      if (!ex.slotId || inCond) return
      // Solid-style wrap-by-default fallback (#937): wrap in createEffect not
      // only for statically-proven-reactive expressions, but also for any
      // expression the analyzer can't prove non-reactive — i.e. anything
      // that contains a function call or a signal-getter call. Pure static
      // literals and bare identifiers (no calls) stay un-wrapped because
      // their SSR value is already in the DOM.
      //
      // False positive (extra createEffect that subscribes to nothing) is
      // harmless; false negative (silent drop of a reactive read) is the
      // bug class this gate closes — see #931, #932.
      //
      // Only collect as a top-level dynamic element when NOT inside a
      // conditional. Conditional text effects are collected per-branch and
      // emitted inside bindEvents.
      if (decideWrapFromAstFlags(ex).wrap) {
        ctx.dynamicElements.push({
          slotId: ex.slotId,
          expression: ex.expr,
          insideConditional: false,
        })
      }
    },
    conditional: ({ node: c, scope: inCond, descend }) => {
      if (c.clientOnly && c.slotId) {
        ctx.clientOnlyConditionals.push(buildConditionalMetadata(c, ctx, siblingOffsets))
        claimBranchComponents(c)
      } else if (c.slotId) {
        // Solid-style wrap-by-default fallback (#941, follow-up to #937/#939).
        // Wrap not only statically-proven-reactive conditions, but also any
        // condition containing a function call — otherwise the silent-drop
        // failure class freezes the branch at its SSR-time value.
        if (decideWrapFromAstFlags(c).wrap && !inCond) {
          // Top-level reactive conditional. Nested conditionals (inCond=true)
          // are collected by the enclosing conditional via `collectBranchConditionals`
          // and emitted inside that conditional's bindEvents.
          ctx.conditionalElements.push(buildConditionalMetadata(c, ctx, siblingOffsets))
          claimBranchComponents(c)
        }
      }
      // Recurse into both branches with insideConditional = true so
      // nested conditionals / events / refs / child components / reactive
      // attrs get collected under the parent's bindEvents path.
      descend(true)
    },
    loop: ({ node: irLoop, scope: inCond }) => {
      const l = asClientRowLoop(irLoop)
      // Loops inside conditionals are handled by the conditional template's inline
      // .map() expression. Don't collect them separately — insert() re-renders the
      // branch when template output changes (tracked via signal reads in the template
      // function). Loop body is also never descended into from this pass: loop-scoped
      // variables are only available inside the iteration. Event handler identifiers
      // are extracted explicitly below for the closure capture set.
      if (!l.slotId || inCond) return

      // flatMap PROJECTION loop: the only child is a nested IRLoop lowered
      // from `flatMap(it => it.tags.map(...))`. The children exist for SSR
      // templatization (nested {{range}} on DSL adapters); the CLIENT
      // reconciles the flattened leaves through the descriptor mapArray
      // path synthesized from the same inner loop, so none of the
      // children-derived client machinery (bindings, inner-loop plans,
      // per-row template) applies — leaf wiring was refused at IR build.
      const projectionInner =
        l.method === 'flatMap' && l.children.length === 1 && l.children[0].type === 'loop'
          ? l.children[0]
          : undefined

      const childHandlers: string[] = []
      const bindings = projectionInner
        ? emptyLoopChildBindings()
        : collectLoopChildBindings(l.children, ctx, siblingOffsets, l.param, l.paramBindings, preambleNamesOf(l), l.index)
      if (!projectionInner) {
        for (const child of l.children) {
          childHandlers.push(...collectEventHandlersFromIR(child))
        }
      }

      if (l.childComponent) {
        for (const prop of l.childComponent.props) {
          if (prop.isEventHandler) {
            const handler = attrValueToString(prop.value)
            if (handler) childHandlers.push(handler)
          }
        }
      }

      // Determine rendering strategy for dynamic arrays:
      // Use element reconciliation when the loop body has nested components,
      // or when inner loops need their own mapArray for events/reactive text.
      const { useElementReconciliation: reconciliationBase, innerLoops } = projectionInner
        ? { useElementReconciliation: false, innerLoops: undefined }
        : decideLoopRendering(l, siblingOffsets, ctx)

      // #2897: a static (non-signal) array's forEach bake and the
      // `inner-loop-nested` clone-and-wire architecture (#2798) have NO
      // conditional-handling machinery at all — a `{cond ? A : B}` inside
      // either the outer row or a depth-1 inner loop's row bakes to its
      // initial branch at compile time and never updates, since neither
      // path ever re-evaluates the condition. `elem.bodyIsItemConditional`
      // (below) already carves out the WHOLE-row, one-empty-branch shape;
      // this widens the same idea to any conditional anywhere in the row
      // tree. `bindings.conditionals` is the outer row's own conditionals
      // (never recurses into `loop` nodes, see `collectLoopChildConditionals`'s
      // `stopAt(..., 'loop', ...)`); `innerLoops[i].bindings.conditionals` is
      // collected separately per inner loop (#2706) — together they cover
      // the whole tree with no overlap. Excludes a child-component-rooted
      // outer item (`l.childComponent`) — out of scope, matching #2798's own
      // plain-element-only scoping for the identical reason (#1725's
      // document-order-zip shape doesn't address plain-element bindings).
      //
      // Gated on `reactiveBeyondLoopScope`, not mere presence: EVERY
      // loop-param-referencing conditional lands in `bindings.conditionals`
      // (`classifyReactivity` reports `'loop-param'` for `item.key === 'x'`
      // exactly like it does for `flag()` — array static-ness plays no part
      // in that classification, by design). For a static array the row
      // item never changes after first render, so a condition that reads
      // ONLY the item/index (`item.key === 'messages'`) is exactly as
      // compile-time-bakeable as the #2798 static path already assumes —
      // regardless of whether its branches are a bare element or a child
      // component (`SocialShell`'s `NAV_ITEMS.map()` row: `{item.key ===
      // 'messages' ? <SocialUnreadBadge /> : null}` inside a static
      // function-local array — the static `outer-nested`/`inner-loop-nested`
      // init already tolerates an absent-this-row child component). Only a
      // condition that can ITSELF change value later (`flag()`, or a mixed
      // `item.x && flag()`) needs the escalation #2897 actually fixed.
      //
      // #3911: the same holds for what the branches contain. A condition
      // fixed for the row still leaves a branch that reads a signal, or
      // carries an event handler or a ref, with nothing to wire it on the
      // static path (`branchesNeedLiveRow`).
      const staticRowHasConditional = !projectionInner && l.isStaticArray && !l.childComponent
        && bindings.conditionals.some(rowConditionalIsLive)
      const staticInnerLoopHasConditional = !projectionInner && l.isStaticArray && !l.childComponent
        && (innerLoops ?? []).some(il => il.bindings.conditionals.some(rowConditionalIsLive))
      const hasInnerStructure = (l.nestedComponents?.length ?? 0) > 0 || (innerLoops?.length ?? 0) > 0
      // An own-row conditional alone needs no inner structure to reconcile —
      // it falls through (via `clientIsStaticArray` below) straight to the
      // plain dynamic-array path, which already wires a bare conditional's
      // live branch-swap correctly (`buildLoopReactiveEffectsPlan`, proven
      // by the identical shape on a signal-backed array). But when the row
      // ALSO has a sibling inner loop (`hasInnerStructure`), that plain path
      // (`buildPlainLoopPlan`) never reads `TopLevelLoop.innerLoops` at all —
      // only the composite and static-array-child-init plans do — so an
      // inner loop's own ref/reactive-attr/reactive-text bindings would be
      // silently dropped (pullfrog review on #2899: confirmed by compiling
      // a static row with a signal-driven sibling conditional next to an
      // inner loop with a `ref` — the ref callback never appeared in the
      // emitted JS). Escalating to the composite path here, exactly as an
      // inner-loop conditional already does, keeps those bindings wired.
      // An inner-loop conditional always DOES need reconciliation on its
      // own (no `hasInnerStructure` gate needed there — `innerLoops` being
      // non-empty is exactly what `hasInnerStructure` already asks), since
      // #2798's static machinery it would otherwise take has no conditional
      // support to add to — `buildTopLevelCompositePlan` already handles
      // nested loops of arbitrary depth, including the conditional case,
      // unconditionally.
      const useElementReconciliation =
        reconciliationBase || staticInnerLoopHasConditional || (staticRowHasConditional && hasInnerStructure)
      // The client-side `isStaticArray` field (NOT the IR-level `l.isStaticArray`,
      // which SSR adapters like Go template's static-loop baking still read
      // directly and are unaffected by — #2897 is client-JS-only): false
      // whenever a conditional forces this loop off the static fast path,
      // so `buildLoopPlan`'s dispatcher and `buildStaticArrayChildInitsPlan`
      // both skip the static machinery for it automatically.
      const clientIsStaticArray = l.isStaticArray && !staticRowHasConditional && !staticInnerLoopHasConditional

      let template = ''
      let templateIndexed: string | undefined
      let staticItemTemplate: string | undefined
      let skeletonTemplate: string | undefined
      let skeletonPaths: SkeletonSlotPaths | undefined
      if (l.childComponent) {
        template = '' // childComponent path uses createComponent directly
        // CSR materialize fallback (#1268): when the loop array references an
        // init-scope local the CSR template substitutes `[]`, so the
        // container is empty on a `createComponent` mount. The materialize
        // forEach in `stringifyStaticLoop` evaluates this per-iteration
        // template (a single `${renderChild('Name', ...)}` expression) so the
        // rendered child HTML lands inside the container; the
        // `static-array-child-inits` phase then wires it via `initChild`.
        // Loop-param refs use the raw destructured binding (no loopParams
        // passed), matching the plain-element path's `staticItemTemplate`.
        if (l.isStaticArray && l.children[0]) {
          // `l.children[0]` is the loop's row-root component — already
          // tagged `loopItemRoot` in the IR, so `renderChildScopeArgs`
          // passes its slotId with the `loopItemRoot` flag (#2833) instead
          // of deriving its own scope from the parent slot. Each iteration
          // still owns a distinct scope identified by `data-key`, mirroring
          // the SSR template's renderChild emit.
          staticItemTemplate = irToHtmlTemplate(l.children[0], resolveRestSpreadNames(ctx), 0, undefined, undefined)
        }
      } else if (l.children[0] && !projectionInner) {
        // Pass loopParams so expressions are wrapped at generation time,
        // avoiding post-hoc regex wrapping that corrupts literal attribute values.
        // Forward destructured bindings (#951) so references like `cfg.color`
        // in the emitted template literal are rewritten to `__bfItem()[1].color`.
        // NOT `index: l.index` here (#2859 follow-up): this exact template
        // string is reused verbatim by the LAZY row plan when this loop is
        // lazy-eligible (`LazyRowPlanData`'s clone source, and — via
        // `mapPreambleWrapped` — its `preambleStatements`) — `mapArrayLazy`'s
        // `createRow(entry, index)` still hands the row a plain NUMBER
        // (map-array-lazy.ts is untouched by #2859), so baking `i()` in here
        // would call a number. Lazy-row eligibility only refuses a REACTIVE
        // binding that references the index — a non-reactive use like a
        // `data-key` built from the index is not gated the same way, so this
        // can't assume "lazy-eligible ⇒ no index in the template" either.
        // `buildPlainLoopPlan`/`buildBranchLoopPlan` apply the index wrap
        // themselves, AFTER lazy eligibility is decided, only when it's `null`.
        const loopParamSpec = [{ param: l.param, bindings: l.paramBindings }]
        template = useElementReconciliation
          ? irToPlaceholderTemplate(l.children[0], resolveRestSpreadNames(ctx), 0, loopParamSpec)
          : irToHtmlTemplate(l.children[0], resolveRestSpreadNames(ctx), 0, loopParamSpec)
        // Second structured render, WITH the index wrapped too — used by
        // `build-plain-row.ts` once lazy eligibility rules out the lazy row
        // plan (which needs `template` above, index-unwrapped, verbatim).
        // Rendered here (IR level) rather than via a post-hoc regex pass
        // over `template`, which can corrupt a tag name colliding with the
        // index identifier (`<i>` -> `<i()>`, #2868).
        if (l.index) {
          const loopParamSpecIndexed = [{ param: l.param, bindings: l.paramBindings, index: l.index }]
          templateIndexed = useElementReconciliation
            ? irToPlaceholderTemplate(l.children[0], resolveRestSpreadNames(ctx), 0, loopParamSpecIndexed)
            : irToHtmlTemplate(l.children[0], resolveRestSpreadNames(ctx), 0, loopParamSpecIndexed)
        }
        // Static-array loops emit a `forEach((param, idx) => ...)` whose body
        // references the destructured param directly — `__bfItem()` is not in
        // scope there. Build a second template that skips the loop-param
        // accessor wrap so the CSR materialize fallback (#1247) can clone
        // items inside the forEach body without rewriting the template.
        if (l.isStaticArray) {
          // Plain-element body: nested component nodes are never tagged
          // `loopItemRoot`, so they keep their parent-slot context in the
          // per-iteration renderChild call. Per #1249, the
          // `outer-nested` static-array-child-init plan addresses
          // children by the (bf-h, bf-m) pair against the enclosing
          // parent's __scopeId — both SSR and CSR mounts stamp these
          // markers, so SSR's parent-anchored shape and CSR's random-id
          // shape both resolve through the same lookup.
          staticItemTemplate = useElementReconciliation
            ? irToPlaceholderTemplate(l.children[0], resolveRestSpreadNames(ctx), 0)
            : irToHtmlTemplate(l.children[0], resolveRestSpreadNames(ctx), 0)
        } else if (!useElementReconciliation && !l.bodyIsMultiRoot && !l.bodyIsItemConditional) {
          // Hoisted shared-template fast path (perf): only for the plain
          // `mapArray` shape — single-root, dynamic array, no element
          // reconciliation. `buildLoopSkeletonTemplate` re-derives safety
          // from the raw IR (spread attrs, conditionals, unslotted dynamic
          // expressions, …) and returns `null` for anything it can't prove
          // safe; the plan builder (`build-loop.ts`) falls back to the
          // per-row `template` above whenever this stays `undefined`.
          const skeletonSafeSlots = {
            reactiveAttrKeys: new Set(bindings.reactiveAttrs.map(a => `${a.childSlotId}::${a.attrName}`)),
            reactiveTextSlotIds: new Set(bindings.reactiveTexts.map(t => t.slotId)),
          }
          skeletonTemplate = buildLoopSkeletonTemplate(l.children[0], skeletonSafeSlots) ?? undefined
          // Direct child-index paths (perf, #2143): only attempted when the
          // skeleton itself hoisted, and skipped for SVG/MathML roots for
          // now (the `<svg>`/`<math>`-wrap namespace fix-up is orthogonal
          // and untested against this path model — safe fallback to
          // qsa/$t for those loops).
          if (skeletonTemplate && !detectRootNamespaceWrapTag(skeletonTemplate)) {
            skeletonPaths = computeSkeletonSlotPaths(l.children[0], skeletonSafeSlots) ?? undefined
          }
        }
      }

      ctx.loopElements.push({
        kind: 'top-level',
        slotId: l.slotId,
        array: l.array,
        authoredArray: authoredArray(irLoop),
        arrayFreeIdentifiers: l.arrayFreeIdentifiers,
        param: l.param,
        paramBindings: l.paramBindings,
        index: l.index,
        key: l.key,
        keyReadsIndex: l.keyReadsIndex,
        markerId: l.markerId,
        bodyIsMultiRoot: l.bodyIsMultiRoot,
        rowElementCount: loopRowElementCount(l),
        bodyIsItemConditional: l.bodyIsItemConditional,
        iterationShape: l.iterationShape,
        objectIteration: l.objectIteration,
        template,
        templateIndexed,
        staticItemTemplate,
        skeletonTemplate,
        skeletonPaths,
        childEventHandlers: childHandlers,
        bindings,
        childComponent: l.childComponent,
        nestedComponents: l.nestedComponents,
        isStaticArray: clientIsStaticArray,
        useElementReconciliation,
        innerLoops: keepsInnerLoops(l, useElementReconciliation, innerLoops) ? innerLoops : undefined,
        offset: resolveLoopOffset(siblingOffsets.get(irLoop), loopRowElementCount(l)),
        filterPredicate: l.filterPredicate ? {
          param: l.filterPredicate.param,
          raw: l.filterPredicate.raw,
        } : undefined,
        sortComparator: l.sortComparator ? {
          paramA: l.sortComparator.paramA,
          paramB: l.sortComparator.paramB,
          raw: l.sortComparator.raw,
        } : undefined,
        chainOrder: l.chainOrder,
        preamble: l.preamble,
        preambleRegions: l.preambleRegions,
        flatMapClient: projectionInner
          ? {
              params: l.index ? `(${l.param}, ${l.index})` : `(${l.param})`,
              body: renderFlatMapProjectionClientBody(projectionInner, resolveRestSpreadNames(ctx)),
              keyed: projectionInner.key !== null,
            }
          : l.flatMapCallback
            ? {
                params: l.flatMapCallback.params,
                body: renderFlatMapClientBody(l.flatMapCallback, resolveRestSpreadNames(ctx)),
                keyed: flatMapCallbackHasKeyedLeaf(l.flatMapCallback),
              }
            : undefined,
      })
      // Don't descend — loop-scoped variables are only available inside the iteration.
    },
    component: ({ node: c, descend, descendJsxChildren }) => {
      if (c.slotId) {
        // Reactive props need effects to update the element when values change.
        for (const [index, prop] of c.props.entries()) {
          if (prop.value.kind === 'jsx-children') continue
          if (isEventHandlerName(prop.name)) continue
          // Only `expression` variants reach the signal/memo getter heuristic
          // — literal / template / spread / boolean forms don't have a single
          // bare-identifier shape to lookup.
          if (prop.value.kind !== 'expression') continue
          const value = prop.value.expr
          if (value.endsWith('()')) {
            const fnName = value.slice(0, -2)
            const isMemo = ctx.memos.some((m) => m.name === fnName)
            const isSignalGetter = ctx.signals.some((s) => s.getter === fnName)
            if (isMemo || isSignalGetter) {
              ctx.reactiveProps.push({
                slotId: c.slotId,
                propName: prop.name,
                expression: mergedExplicitPropExpr(c.props, index, value, spread => expandDynamicPropValue(attrValueToString(spread.value)!, ctx)),
                componentName: c.name,
                alwaysMounted: mounted.has(c),
              })
            }
          }
        }
      }

      collectReactiveChildProps(c, ctx, mounted.has(c))

      if (!branchOwnedComponents.has(c)) {
        ctx.childInits.push({
          name: c.name,
          slotId: c.slotId,
          propsExpr: buildComponentPropsExpr(c, ctx),
        })
      }

      descend()
      // Traverse JSX prop children so events, reactive expressions, and nested
      // components inside JSX props are collected.
      descendJsxChildren()
    },
    provider: ({ node: p, descend }) => {
      // Literal `<Ctx.Provider value="dark">` must emit `"dark"` (a
      // quoted JS string) at the `provideContext(...)` call site, not
      // the bare identifier `dark` that `attrValueToString` returns for
      // the literal kind. The other AttrValue kinds already serialise to
      // valid JS expressions (`expr` for expression / spread, the
      // template parts for `template`), so they pass through unchanged.
      // Mirrors the Hono adapter's `emitProvider` (`hono-adapter.ts`)
      // which JSON-stringifies the literal value for the same reason.
      const v = p.valueProp.value
      const valueExpr = v.kind === 'literal'
        ? codeSafeStringLiteral(v.value)
        : (attrValueToString(v) ?? '')
      ctx.providerSetups.push({
        contextName: p.contextName,
        valueExpr,
      })
      descend()
    },
    // fragment / if-statement / async use the walker's default auto-descent
    // with the same scope (insideConditional flag unchanged).
  })
}

/** `RestAttrElement.alwaysWrite` for `element`: its handlers are wired apart from the spread. */
function restLoadFlag(element: IRElement): { alwaysWrite?: true } {
  return mayAwaitLoad(element.events, element.ref) ? { alwaysWrite: true } : {}
}

/**
 * `{...s()}`, a direct call of a signal or memo getter: the template renders
 * the bag once, so the element needs an effect to follow it. Only that shape,
 * whose re-read is free of side effects. Anything else (a local, a factory
 * result, another call) would be re-run or snapshotted, and is left to the
 * template. So is an element with a second spread: the two would have to be
 * merged in source order. Explicit attributes keep their own bindings, so
 * their names are excluded.
 */
function collectGetterSpread(element: IRElement, attr: IRAttribute, ctx: ClientJsContext): void {
  if (!element.slotId || element.attrs.filter(a => a.value.kind === 'spread').length !== 1) return
  const expr = attrValueToString(attr.value)
  const getters = [...ctx.signals.map(s => s.getter), ...ctx.memos.map(m => m.name)]
  if (!getters.some(name => expr === `${name}()`)) return
  ctx.restAttrElements.push({
    slotId: element.slotId,
    source: `() => ${expr}`,
    excludeKeys: element.attrs.filter(a => a !== attr).map(a => a.name),
    ...restLoadFlag(element),
  })
}

/** The binding an element's spread attribute needs, if any: a caller bag's, or a getter call's. */
function collectSpreadAttr(element: IRElement, attr: IRAttribute, ctx: ClientJsContext, insideConditional: boolean): void {
  if (!element.slotId) return
  if (callerBagSpreadOrigin(attr.value, ctx) === null) {
    if (!insideConditional) collectGetterSpread(element, attr, ctx)
    return
  }
  // `applyRestAttrs(_el, _p, exclude)` is handed the FULL props
  // object (`PROPS_PARAM`), not a computed JS rest binding, and the
  // runtime filters by SOURCE KEY (`source[key]`). So `exclude` must
  // list every prop the component already consumed, keyed the way it
  // arrives on `_p`. For the destructured `...rest` form that set is
  // exactly the destructured param names (the JS rest-exclusion set):
  // it covers every statically/reactively bound attr AND the
  // separately-wired event/ref handlers. Without it, applyRestAttrs
  // re-binds those events (double-fire) and re-emits consumed-but-
  // unbound props under their raw key (e.g. `error` → `error="…"`,
  // `describedBy` → `describedBy="…"`). The element-attr-name list
  // alone was wrong on both counts — it keys on HTML attr names
  // (`aria-invalid` ≠ source key `error`) and omits event handlers.
  // (#1467)
  // `applyRestAttrs` filters `Object.keys(_p)` — which is always
  // caller-keyed (#2524 CSR half) — so the exclude list must use
  // the caller-facing key too, not the local binding name.
  // Phase 1 lists them on the spread (`SpreadAttr.restOmittedKeys`).
  const consumedKeys = (attr.value.kind === 'spread' && attr.value.restOmittedKeys) || []
  const staticAttrKeys = element.attrs
    .filter(a => a.name !== '...')
    .map(a => a.name)
  // An attribute written AFTER this spread also takes the bag keys it
  // shadows (`htmlFor` beside a later `for`,
  // `IRAttribute.spreadAliasShadows`), so hydration keeps the later
  // write the server rendered. One written before it does not: this
  // spread's key is the later write there.
  const shadowedKeys = element.attrs
    .slice(element.attrs.indexOf(attr) + 1)
    .flatMap(a => (a.name === '...' ? [] : a.spreadAliasShadows ?? []))
  const excludeKeys = [...new Set([...consumedKeys, ...staticAttrKeys, ...shadowedKeys])]
  ctx.restAttrElements.push({
    slotId: element.slotId,
    source: PROPS_PARAM,
    excludeKeys,
    ...restLoadFlag(element),
  })
}

/**
 * Extract events, refs, and reactive attributes from a single IR element into ctx.
 *
 * `insideConditional` gates the push to `ctx.reactiveAttrs`: when the element
 * lives inside a conditional branch, the binding is collected separately by
 * `collectBranchReactiveAttrs` and emitted inside the branch's `bindEvents`
 * so it re-attaches on every DOM swap (#1071). Events, refs and rest-attr
 * elements are unaffected — they have their own per-branch collection paths.
 */
function collectFromElement(element: IRElement, ctx: ClientJsContext, insideConditional = false): void {
  if (element.events.length > 0 && element.slotId) {
    ctx.interactiveElements.push({
      slotId: element.slotId,
      events: element.events,
    })
  }

  if (element.ref && element.slotId) {
    ctx.refElements.push({
      slotId: element.slotId,
      callback: element.ref,
      ...(element.ssrPortalOwnerScope && { ssrPortalOwner: true }),
    })
  }

  if (element.slotId) {
    for (const attr of element.attrs) {
      // Track unresolved spread attrs for runtime application.
      // Only handle spreads whose source matches the component's rest/props parameter name.
      // Other identifiers or complex expressions may not exist in the compiled init scope.
      // Always use PROPS_PARAM as the source since the init function parameter is PROPS_PARAM.
      if (attr.name === '...' && attr.value) {
        collectSpreadAttr(element, attr, ctx, insideConditional)
        continue
      }

      // Literal / boolean variants need no reactive binding — they're
      // already in the SSR DOM and never change. Only `expression` /
      // `template` / `spread` reach the wrap decision.
      if (attr.value.kind === 'expression' || attr.value.kind === 'template' || attr.value.kind === 'spread') {
        const valueStr = attrValueToString(attr.value)
        if (!valueStr) continue

        // #3057: a statically expanded rest-key attribute (`{...rest}` onto
        // this element, unrolled per-key by `expandSpreadAttribute` because
        // the rest type is closed) reads the destructured rest OBJECT
        // (`rest.tag`) — a snapshot taken once when the component
        // initializes, never a live prop read. The string-level heuristics
        // below (`needsEffectWrapper`/`decideWrapForAttr`) don't recognize
        // `rest`/the expanded key as a tracked prop name, so this would
        // otherwise be classified static and never get a `createEffect` —
        // exactly the bug this issue reports. Bind it straight to a live
        // `_p.<key>` read instead, unconditionally: forwarding a prop via
        // `{...rest}` means it tracks the caller's current value by
        // definition, so it can never be "static" the way an ordinary
        // attribute expression can. `insideConditional` below just skips
        // this element the same way the generic path does (#1071) — unlike
        // the generic path, `collectBranchReactiveAttrs` does not read
        // `restExpandedKey`, so a rest key inside a conditional branch gets
        // no binding at all; that gap is intentionally out of scope for
        // #3057 (see the PR description). Two cases
        // fall back to the pre-#3057 classification below instead of this
        // fast path (both found by review on #3252):
        //   - `attr.name` is an explicit JSX attribute's HTML name too
        //     (e.g. a closed `id` rest key alongside a literal `id="fixed"`
        //     on the same element). An unconditional `_p.id` write would
        //     `removeAttribute` the SSR value whenever the caller doesn't
        //     pass `id`, clobbering the explicit attribute.
        //   - `classifyDOMProp` says this key doesn't reach the DOM as a
        //     plain attribute at all (`ref` / `event` / `skip`, e.g.
        //     `onPing` or `children`). `applyRestAttrs` already excludes
        //     these from its own attribute set for the same reason; an
        //     unconditional `setAttribute` here would stringify a function
        //     or children value onto the element, which the pre-#3057
        //     path never did.
        const restKeyHtmlName = toHtmlAttrName(attr.name)
        const collidesWithExplicitAttr = element.attrs.some(
          other => other !== attr && other.name !== '...' && toHtmlAttrName(other.name) === restKeyHtmlName,
        )
        const restKeyDomKind = classifyDOMProp(attr.name).kind
        if (
          attr.restExpandedKey &&
          !collidesWithExplicitAttr &&
          restKeyDomKind !== 'ref' &&
          restKeyDomKind !== 'event' &&
          restKeyDomKind !== 'skip'
        ) {
          if (insideConditional) continue
          ctx.reactiveAttrs.push({
            slotId: element.slotId,
            attrName: attr.name,
            expression: restKeyLiveRead(attr),
            ...pickAttrMetaFromIR(attr),
          })
          continue
        }

        // Expand local constant references to detect transitive prop dependencies.
        // e.g., `classes` → `` `${baseClasses} ${variantClasses[variant]} ${className}` ``
        const expandedResult = expandConstantForReactivity(valueStr, ctx, attr.freeIdentifiers)
        const expandedValueStr = expandedResult.expr

        // Solid-style wrap-by-default fallback (#940, DRY-consolidated
        // with #939/#941/#942/#943 via IRAttribute AST flags). Wrap
        // attribute bindings in createEffect not only for
        // statically-proven reactive expressions, but also for any
        // expression the analyzer can't prove non-reactive — AST flags
        // carry that signal from Phase 1. Pure literals and bare
        // identifiers (no calls) stay un-wrapped because their SSR value
        // is already in the DOM.
        //
        // `needsEffectWrapper(expandedValueStr, ctx)` stays as a
        // string-level check because it recognises known signal getters,
        // memos, and prop names inside expanded local-const references
        // (e.g. `const classes = \`btn \${count()}\`; <div class={classes}>`).
        // `attr.callsReactiveGetters` / `attr.hasFunctionCalls` are
        // computed structurally from the AST of the source expression, so
        // they can't false-match call-like substrings inside string
        // literals (e.g. `style={{ color: 'hsl(221 83% 53%)' }}`) and
        // don't depend on the expansion order of local constants.
        // `/* @client */` forces the attribute through the
        // `reactiveAttrs` path regardless of the wrap heuristic —
        // the SSR template won't emit the attribute (see
        // html-template.ts), so init's `createEffect` is the only
        // authority that ever sets it. Without this push the
        // attribute would be silently dropped.
        if (attr.clientOnly || decideWrapForAttr(expandedValueStr, ctx, attr).wrap) {
          // Slots inside a conditional branch are collected per-branch by
          // `collectBranchReactiveAttrs` and emitted inside `insert()`
          // bindEvents — keeping them out of init-level `ctx.reactiveAttrs`
          // avoids binding to a stale node reference after a branch swap (#1071).
          if (insideConditional) continue
          ctx.reactiveAttrs.push({
            slotId: element.slotId,
            attrName: attr.name,
            expression: expandedValueStr,
            ...pickAttrMetaFromIR(attr),
            ...(expandedResult.freeIds !== undefined && { freeIdentifiers: expandedResult.freeIds }),
          })
        }
      }
    }
  }
}

/**
 * Collect reactive attribute bindings from a conditional branch IR subtree (#1071).
 * Walks the branch tree to find dynamic attributes that need a `createEffect`
 * update on the live element — emitted inside `insert()` bindEvents so the
 * binding re-resolves its target on every DOM swap.
 *
 * Does NOT recurse into nested conditionals (they get their own insert() call)
 * or loops (whose body uses loop-scoped variables and is handled by the
 * loop's own reconciliation path).
 */
function collectBranchReactiveAttrs(node: IRNode, ctx: ClientJsContext): ConditionalBranchReactiveAttr[] {
  const attrs: ConditionalBranchReactiveAttr[] = []
  // Scope: the slot ids of the components whose `children` enclose the
  // current node — a parent-owned (`^sN`) element renders inside one of
  // them, which is how the runtime tells it from another component's
  // same-numbered forwarded element (#3324).
  walkIR<readonly string[]>(node, [], {
    ...stopAt<readonly string[]>('conditional', 'ifStatement', 'loop'),
    component: ({ node: c, scope, descend }) => {
      descend(c.slotId ? [...scope, c.slotId] : scope)
    },
    element: ({ node: el, scope, descend }) => {
      if (!el.slotId) {
        descend()
        return
      }
      for (const attr of el.attrs) {
        if (attr.name === '...') continue
        // Only `expression` / `template` / `spread` carry a reactive expression.
        if (attr.value.kind !== 'expression' && attr.value.kind !== 'template' && attr.value.kind !== 'spread') continue
        const valueStr = attrValueToString(attr.value)
        if (!valueStr) continue
        const expanded = expandConstantForReactivity(valueStr, ctx, attr.freeIdentifiers)
        // Mirror the main-path gate (collectElements.element handler):
        // `/* @client */` always defers via createEffect regardless of
        // the wrap heuristic — without this carve-out, a clientOnly
        // attr inside a conditional branch would be skipped at SSR
        // (html-template strips it) AND never get a hydrate-time
        // binding emitted, leaving the attribute permanently unset.
        if (!attr.clientOnly && !decideWrapForAttr(expanded.expr, ctx, attr).wrap) continue
        attrs.push({
          slotId: el.slotId,
          ...(el.slotId.startsWith('^') && { receiverSlotIds: scope }),
          attrName: attr.name,
          expression: expanded.expr,
          ...pickAttrMetaFromIR(attr),
          ...(expanded.freeIds !== undefined && { freeIdentifiers: expanded.freeIds }),
        })
      }
      descend()
    },
  })
  return attrs
}

/**
 * Collect reactive text expressions from a conditional branch IR subtree.
 * Walks the branch tree to find expression nodes that need createEffect updates.
 * Does NOT recurse into nested conditionals (they get their own insert() call).
 *
 * Uses the same wrap decision as top-level text (`decideWrapFromAstFlags`,
 * #937): a call the analyzer can't prove non-reactive (`{v().text}`, `v`
 * reading an untyped or class-held store) wraps too. Gating on
 * `n.reactive` alone left such text frozen at its first value inside a
 * branch while the same expression outside it updated (#3266).
 */
function collectBranchTextEffects(node: IRNode): ConditionalBranchTextEffect[] {
  const effects: ConditionalBranchTextEffect[] = []
  walkIR(node, null, {
    // Do NOT recurse into nested conditionals / if-statements — they have
    // their own insert(). Loops are not inspected either; the legacy
    // walker's switch omitted the 'loop' case entirely.
    // element / fragment / component / provider / async use default descent.
    ...stopAt<null>('conditional', 'ifStatement', 'loop'),
    expression: ({ node: n }) => {
      if (decideWrapFromAstFlags(n).wrap && n.slotId && !n.clientOnly) {
        effects.push({ slotId: n.slotId, expression: n.expr })
      }
    },
  })
  return effects
}

/** The components a branch loop's plan initializes inside each row. */
function branchRowComponents(loop: IRLoop, reconciled: boolean): IRLoop['nestedComponents'] {
  return reconciled || loop.childComponent ? loop.nestedComponents : undefined
}

/**
 * Collect loop info from a conditional branch for reactive reconciliation.
 * Finds IRLoop nodes in the branch and extracts their metadata.
 * Only collects top-level loops (not nested loops inside other loops).
 * Detects composite loops (with child components) and collects extra metadata.
 */
function collectBranchLoops(
  node: IRNode,
  ctx: ClientJsContext | undefined,
  siblingOffsets: Map<IRLoop, IRNode[]>,
): BranchLoop[] {
  const loops: BranchLoop[] = []
  const restNames = ctx ? resolveRestSpreadNames(ctx) : undefined

  walkIR<string | null>(node, null, {
    // Don't recurse into nested conditionals / if-statements.
    // fragment / component / provider / async auto-descend carrying parentSlotId.
    ...stopAt<string | null>('conditional', 'ifStatement'),
    element: ({ node: el, scope: parentSlotId, descend }) => {
      descend(el.slotId ?? parentSlotId)
    },
    loop: ({ node: irLoop, scope: parentSlotId }) => {
      const n = asClientRowLoop(irLoop)
      // parentSlotId comes from an enclosing element inside this branch;
      // fall back to the loop's own slotId, which jsx-to-ir propagates from
      // the nearest ancestor element when the branch itself is a fragment.
      const containerSlot = parentSlotId ?? n.slotId
      if (!containerSlot) return

      // Detect composite: native element root + nested components, OR a loop
      // with inner loops that need their own mapArray reconciliation. Mirrors
      // the top-level `useElementReconciliation` rule so a `.map()` directly
      // inside an outer `.map()` gets its own reactive mapArray even when
      // the outer loop lives inside a conditional branch.
      // Branch rows are materialized by mapArray even for static arrays.
      // Collect each inner row's bindings and reconcile nested rows there too.
      // flatMap PROJECTION loop — see the top-level handler's note: children
      // are SSR-only; the client rides the descriptor mapArray path.
      const projectionInner =
        n.method === 'flatMap' && n.children.length === 1 && n.children[0].type === 'loop'
          ? n.children[0]
          : undefined

      const { useElementReconciliation, innerLoops: innerLoopsCollected } = projectionInner
        ? { useElementReconciliation: false, innerLoops: undefined }
        : decideLoopRendering(n, siblingOffsets, ctx, true)

      // Build the item template from loop children.
      // Use loopDepth=0: this loop gets its own mapArray/mapArrayAnchored call (independent
      // from the conditional's template), so items use data-key (not data-key-1).
      // Pass loopParams so expressions reference the per-item signal accessor,
      // keeping the template consistent with reactive effect expressions that
      // use `param()` to read the current item value.
      let childTemplate: string
      let childTemplateIndexed: string | undefined
      // NOT `index: n.index` here — see the identical note on `loopParamSpec`
      // above; `BranchLoop.template` is reused verbatim by the lazy row plan
      // too (`callSite: 'branch-plain'`), and `buildBranchLoopPlan` applies
      // the index wrap itself once lazy eligibility is known (#2859 follow-up).
      const branchLoopParamSpec = [{ param: n.param, bindings: n.paramBindings }]
      if (projectionInner) {
        childTemplate = '' // descriptor renderItem builds from d.h, not a row template
      } else if (useElementReconciliation && n.children[0]) {
        childTemplate = irToPlaceholderTemplate(n.children[0], restNames, 0, branchLoopParamSpec)
      } else {
        childTemplate = n.children.map(c => irToHtmlTemplate(c, undefined, 0, branchLoopParamSpec)).join('')
      }
      // Second structured render, WITH the index wrapped too — see the
      // identical `templateIndexed` note on the top-level loop path above
      // (#2868).
      if (n.index && !projectionInner) {
        const branchLoopParamSpecIndexed = [{ param: n.param, bindings: n.paramBindings, index: n.index }]
        childTemplateIndexed = useElementReconciliation && n.children[0]
          ? irToPlaceholderTemplate(n.children[0], restNames, 0, branchLoopParamSpecIndexed)
          : n.children.map(c => irToHtmlTemplate(c, undefined, 0, branchLoopParamSpecIndexed)).join('')
      }

      // Collect per-item bindings (events, reactive attrs/texts, refs,
      // conditionals) for ALL branch loops — simple loops also need
      // reactive wiring when their item body reads non-item signals (e.g.,
      // memos). Previously these were only collected for composite loops,
      // which caused reactive reads inside simple loop bodies to silently
      // no-op for existing items.
      const branchBindings = ctx && !projectionInner
        ? collectLoopChildBindings(n.children, ctx, siblingOffsets, n.param, n.paramBindings, preambleNamesOf(n), n.index)
        : emptyLoopChildBindings()

      loops.push({
        kind: 'branch',
        array: n.array,
        arrayFreeIdentifiers: n.arrayFreeIdentifiers,
        param: n.param,
        paramBindings: n.paramBindings,
        index: n.index,
        key: n.key,
        keyReadsIndex: n.keyReadsIndex,
        markerId: n.markerId,
        bodyIsMultiRoot: n.bodyIsMultiRoot,
        rowElementCount: loopRowElementCount(n),
        bodyIsItemConditional: n.bodyIsItemConditional,
        iterationShape: n.iterationShape,
        objectIteration: n.objectIteration,
        template: childTemplate,
        templateIndexed: childTemplateIndexed,
        containerSlotId: containerSlot,
        preamble: n.preamble,
        preambleRegions: n.preambleRegions,
        childComponent: n.childComponent,
        nestedComponents: branchRowComponents(n, useElementReconciliation),
        bindings: branchBindings,
        innerLoops: keepsInnerLoops(n, useElementReconciliation, innerLoopsCollected) ? innerLoopsCollected : undefined,
        useElementReconciliation: useElementReconciliation || undefined,
        filterPredicate: n.filterPredicate ? {
          param: n.filterPredicate.param,
          raw: n.filterPredicate.raw,
        } : undefined,
        sortComparator: n.sortComparator ? {
          paramA: n.sortComparator.paramA,
          paramB: n.sortComparator.paramB,
          raw: n.sortComparator.raw,
        } : undefined,
        chainOrder: n.chainOrder,
        flatMapClient: projectionInner
          ? {
              params: n.index ? `(${n.param}, ${n.index})` : `(${n.param})`,
              body: renderFlatMapProjectionClientBody(projectionInner, restNames),
              keyed: projectionInner.key !== null,
            }
          : n.flatMapCallback
            ? {
                params: n.flatMapCallback.params,
                body: renderFlatMapClientBody(n.flatMapCallback, restNames),
                keyed: flatMapCallbackHasKeyedLeaf(n.flatMapCallback),
              }
            : undefined,
      })
      // Don't recurse into the loop — nested loops are handled by the loop's own reconciliation.
    },
  })

  return loops
}

/**
 * Build full conditional metadata for a reactive conditional node.
 * Shared by top-level conditionals and nested branch conditionals.
 */
function buildConditionalMetadata(
  node: IRNode & { type: 'conditional' },
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
): ConditionalElement {
  const restNames = resolveRestSpreadNames(ctx)
  // Use loopDepth=-1 so the first loop encountered inside the branch emits
  // data-key (depth 0) for its items, matching the mapArray item template
  // and event dispatcher convention. Matches irToComponentTemplate/generateCsrTemplate.
  // `__slots` is the closure-scoped accumulator emitted by
  // `stringifyInsert` for each branch's `template()` body (#1213).
  // Forwarding it here makes Child-position expression interpolations
  // route Element/Node returns through `__bfSlot` instead of being
  // stringified by the surrounding template literal.
  return {
    slotId: node.slotId!,
    ...(node.clientOnly && { clientOnly: true }),
    condition: node.condition,
    whenTrueHtml: irToHtmlTemplate(node.whenTrue, restNames, -1, undefined, '__slots'),
    whenFalseHtml: irToHtmlTemplate(node.whenFalse, restNames, -1, undefined, '__slots'),
    whenTrue: summarizeBranch(node.whenTrue, ctx, siblingOffsets),
    whenFalse: summarizeBranch(node.whenFalse, ctx, siblingOffsets),
  }
}

/**
 * Bundle every reactive entity collected from a single conditional branch
 * subtree into a `BranchSummary`. One call replaces the six parallel
 * `collectBranch*` calls that used to populate the flat `whenTrueXxx` /
 * `whenFalseXxx` fields on `ConditionalElement`.
 */
function summarizeBranch(
  node: IRNode,
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
): import('./types.ts').BranchSummary {
  return {
    events: collectConditionalBranchEvents(node),
    refs: collectConditionalBranchRefs(node),
    childComponents: buildBranchChildComponents(collectConditionalBranchChildComponents(node), ctx),
    textEffects: collectBranchTextEffects(node),
    reactiveAttrs: collectBranchReactiveAttrs(node, ctx),
    loops: collectBranchLoops(node, ctx, siblingOffsets),
    conditionals: collectBranchConditionals(node, ctx, siblingOffsets),
  }
}

/**
 * Collect nested reactive conditionals from a branch for emission inside bindEvents.
 * Finds reactive conditional nodes within a branch subtree (not recursing into loops).
 */
function collectBranchConditionals(
  node: IRNode,
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
): ConditionalElement[] {
  const result: ConditionalElement[] = []
  walkIR(node, null, {
    // Don't recurse into loops / if-statements — they have their own reconciliation paths.
    ...stopAt<null>('loop', 'ifStatement'),
    conditional: ({ node: n }) => {
      // Wrap-by-default fallback (#941) — mirror the top-level gate in
      // `case 'conditional'` at collectElements().
      if (n.slotId && decideWrapFromAstFlags(n).wrap) {
        result.push(buildConditionalMetadata(n, ctx, siblingOffsets))
      }
      // Don't recurse further — the nested conditional handles its own branches.
    },
  })
  return result
}

/**
 * Collect reactive conditionals from loop children.
 * These are conditional nodes with a slotId that have reactive conditions,
 * needing insert() calls for fine-grained conditional switching.
 *
 * Lives in collect-elements.ts (not reactivity.ts) because it composes
 * `collectInnerLoops` and `irToHtmlTemplate` to build per-branch metadata
 * — a branch-summary concern rather than a reactivity-classification one.
 * Placement here eliminates the former lazy-`require()` cycle between
 * reactivity.ts and collect-elements.ts.
 */

/**
 * Unified per-item bindings collector for a loop body (#1244 §B).
 *
 * Replaces the four pre-#1244 site-local collectors
 * (`collectLoopChildEventsWithNesting` + `collectLoopChildReactiveAttrs`
 * + `collectLoopChildReactiveTexts` + `collectLoopChildConditionals`)
 * with one function that returns the full `LoopChildBindings` struct
 * including refs. Every loop variant (`TopLevelLoop`, `BranchLoop`,
 * `NestedLoop`) goes through this entry point so a new per-item concept
 * is added in one place instead of replicated across three.
 *
 * Sibling offsets are required for `collectLoopChildConditionals` to
 * resolve child slot ids inside nested loops; the rest of the per-item
 * collectors don't read them but pass them through for symmetry.
 */
/**
 * The names a loop's `.map()` callback preamble declares, or `undefined` when
 * there are none to consider — the input to the attribute classifier's
 * preamble-local check (#2447 follow-up). `undefined` rather than an empty set
 * so the classifier's fast path stays a single `!== undefined` for the
 * overwhelmingly common preamble-free loop.
 *
 * A STATIC-ARRAY loop returns `undefined` even when it has a preamble, and
 * this is load-bearing rather than an optimisation. Its items are emitted
 * through `static-array-child-init` — a `forEach` over the SSR-rendered
 * children, with no per-row body and therefore no preamble in scope. Wiring an
 * attribute there would emit `setAttribute('class', active ? … : …)` against a
 * free variable: a ReferenceError at init that takes the whole component's
 * hydration with it, including any nested child. (Caught exactly that way —
 * the gallery nav shells are static arrays whose rows read
 * `const active = item.key === currentRoute`, and the badge components mounted
 * inside them stopped appearing.)
 *
 * Nothing is lost by declining: a static array's items are rendered once at
 * SSR and never recreated from a signal, so there is no same-key update for a
 * patch to be missing from. The same reasoning gates `markPreambleAttrSlots`
 * and `preambleRegions` in Phase 1, and the two gates must agree — a slot
 * granted without wiring, or wiring without a slot, is a silent hole either
 * way.
 */
function preambleNamesOf(loop: IRLoop): ReadonlySet<string> | undefined {
  if (loop.isStaticArray) return undefined
  const declared = loop.preamble?.declaredNames
  return declared && declared.length > 0 ? new Set(declared) : undefined
}

export function collectLoopChildBindings(
  children: readonly IRNode[],
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
  loopParam: string,
  loopParamBindings: readonly import('../types.ts').LoopParamBinding[] | undefined,
  /**
   * Names the loop's `.map()` callback preamble declares, so an attribute
   * reading one is classified reactive (#2447 follow-up) — see
   * `collectLoopChildReactiveAttrs`. Omitted for a loop with no preamble.
   */
  preambleNames?: ReadonlySet<string>,
  /**
   * The loop's index param name (`.map((item, i) => ...)`'s `i`), when
   * present — folded into the shadow guard (Copilot review on #2595) so
   * an index-shadowing const doesn't get const-folded either.
   */
  loopIndex?: string | null,
): LoopChildBindings {
  const bindings = emptyLoopChildBindings()
  for (const child of children) {
    bindings.events.push(...collectLoopChildEventsWithNesting(child, [], siblingOffsets))
    // stopAtReactiveConditionals=true (#2347): this function always also
    // collects nested reactive conditionals below via
    // `collectLoopChildConditionals`, which gives each its own insert() +
    // arm-scoped attrs/texts (`LoopChildBranchSummary.reactiveAttrs` /
    // `.reactiveTexts`) — descending into them here too would double-bind.
    bindings.reactiveAttrs.push(...collectLoopChildReactiveAttrs(child, ctx, loopParam, loopParamBindings, true, preambleNames, loopIndex))
    bindings.reactiveTexts.push(...collectLoopChildReactiveTexts(child, ctx, loopParam, loopParamBindings, true, preambleNames, loopIndex))
    bindings.refs.push(...collectLoopChildRefs(child))
    bindings.conditionals.push(...collectLoopChildConditionals(child, ctx, siblingOffsets, loopParam, loopParamBindings, preambleNames, loopIndex))
  }
  return bindings
}

/**
 * Whether a row conditional keeps a static array's row from being baked
 * once: its condition can change after first render, or a branch holds
 * something only the conditional's own live binding wires.
 */
function rowConditionalIsLive(c: LoopChildConditional): boolean {
  // A `/* @client */` conditional has nothing on the server to adopt: only its
  // own live binding mounts an arm, so the row cannot be baked (#3921).
  return c.clientOnly === true || c.reactiveBeyondLoopScope || c.branchesNeedLiveRow
}

export function collectLoopChildConditionals(
  node: IRNode,
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
  loopParam?: string,
  loopParamBindings?: readonly import('../types.ts').LoopParamBinding[],
  /**
   * The enclosing loop's `.map()` callback preamble locals (#2447), when
   * known — folded into the `expandConstantForReactivity` shadow guard
   * (#2482 Stage 1b) so a preamble local shadowing a component/module
   * const doesn't get const-folded into the condition, which would
   * corrupt `classifyReactivity`'s verdict below (a substituted literal
   * reads as "not reactive," silently freezing the branch at its initial
   * value instead of wiring an `insert()`).
   */
  preambleNames?: ReadonlySet<string>,
  /**
   * The loop's index param name, when present — see
   * `collectLoopChildBindings`'s doc comment (Copilot review on #2595).
   */
  loopIndex?: string | null,
  /**
   * The full ancestor loop-param chain to render branch HTML against
   * (outermost first), when known — e.g. `[outerSpec, innerSpec]` for a
   * conditional inside an inner `.map()`. Defaults to just
   * `[{ param: loopParam, bindings: loopParamBindings, index: loopIndex }]`
   * (this function's own single-loop scope) when omitted, which is correct
   * for every caller except `collectInnerLoops`'s inner-loop handler, which
   * passes the full chain so an inner loop's conditional arm can also
   * reference an OUTER loop's item/index (#2868). Rendering the branch's
   * HTML against the full chain at IR time — rather than re-wrapping the
   * assembled HTML string with a word-boundary regex afterward — is also
   * what makes it safe for a branch root tag name to collide with a
   * param/index identifier (`<i>`, `<b>`, …): `irToHtmlTemplate` only wraps
   * JS expression positions, never tag names.
   */
  loopParams?: ReadonlyArray<string | LoopParamSpec>,
  /** Enclosing loop's own scope, for a NESTED loop (#2861) — see `buildLoopRowScope`. */
  parentScope?: BindingScope,
): LoopChildConditional[] {
  const conditionals: LoopChildConditional[] = []
  const scope = buildLoopRowScope(loopParam, loopParamBindings, preambleNames, loopIndex, parentScope)

  // Widen the source-level "references loop param" check so destructured
  // callbacks fire too — the pattern text `[, cfg]` never word-matches on
  // bare `cfg` but individual binding names do (#951). Consumes a
  // pre-computed `Set<string>` of free identifiers (#1267) rather than
  // running word-boundary regex on the expression text.
  //
  // #2861: also checks the loop's INDEX binding, not just item/destructure
  // — `scope.valueBoundNames()` already unions all three (the same query
  // Phase 1's `referencesLoopParam` reads to grant a slot at all), so a
  // condition referencing only the index (e.g. `{i % 2 === 0 ? … : null}`)
  // no longer dies at this pre-gate before `classifyReactivity` even runs.
  const refsAnyBindingViaFreeIds = (freeIds: ReadonlySet<string>): boolean =>
    scope !== undefined && anyNameIn(scope.valueBoundNames(), freeIds)

  walkIR(node, null, {
    // element / fragment / component / provider auto-descend with same scope.
    // loop / async / if-statement skipped — nested loops have their own
    // mapArray, async + if-statement don't appear in loop-body conditionals.
    ...stopAt<null>('loop', 'async', 'ifStatement'),
    conditional: ({ node: n }) => {
      // Don't recurse into conditional branches — nested conditionals
      // inside branches will be handled by insert()'s own bindEvents.
      // Non-reactive, non-loop-param conditionals are ignored entirely.
      if (!n.slotId) return
      const sourceFreeIds = freeIdsFromRefs(n.origin?.freeRefs)
      const refsLoopParamInSource = refsAnyBindingViaFreeIds(sourceFreeIds)
      // Pre-gate using AST `reactive` flag on the source condition before
      // paying for constant expansion — matches the legacy short-circuit.
      //
      // A condition that names neither a row binding nor a reactive source
      // itself may still reach one through a component-local helper
      // (`isOn()` with `function isOn() { return n() > 0 }`, #3912). That
      // reach keeps it past this gate and the classifier gate below, which
      // would both drop it before the helper is ever followed.
      const reachesThroughHelper = reachesReactiveThroughLocalHelper(sourceFreeIds, scope, ctx)
      if (!n.clientOnly && !n.reactive && !refsLoopParamInSource && !reachesThroughHelper) return
      const expanded = expandConstantForReactivity(n.condition, ctx, sourceFreeIds, scope)
      // A `.map()` callback preamble local (#2596, twin of
      // `collectLoopChildReactiveAttrs`'s `readsPreamble` #2447). Phase 1
      // already proved this condition reactive when it's set (`n.reactive`
      // came from `markPreambleConditionalReactivity`, gated on the local's
      // OWN initializer reading a signal) — `classifyReactivity` below
      // cannot independently confirm that: `expandConstantForReactivity`
      // leaves a preamble-bound identifier like `label` unexpanded on
      // purpose (the #2482 Stage 1b shadow guard, `scope.isBound`), so the
      // raw token never string-matches a signal/memo/prop pattern.
      const readsPreamble =
        preambleNames !== undefined &&
        preambleNames.size > 0 &&
        anyNameIn(expanded.freeIds ?? extractFreeIdentifiersFromText(expanded.expr), preambleNames)
      // Loop-param/loop-index conditionals are reactive via per-item signal
      // accessors; classifyReactivity sees all three paths (signal/memo/prop
      // + loop-param + loop-index, #2861).
      if (!n.clientOnly && !readsPreamble && !reachesThroughHelper && classifyReactivity(expanded.expr, ctx, scope, expanded.freeIds).kind === 'none') return
      // #2897 follow-up: does the condition read anything beyond the loop
      // item/index? `classifyReactivity`'s `kind` can't answer this — it
      // reports `'loop-param'` first whenever a loop-bound name appears,
      // even alongside a signal read (`item.x && flag()`), which is the
      // right precedence for its own two typed callers but the wrong
      // question here. Computed independently so a static array's
      // escalation decision (`collect-elements.ts`'s `loop:` visitor) can
      // ask "can this branch decision change after first render" instead
      // of "does this touch the loop param at all" — see
      // `LoopChildConditional.reactiveBeyondLoopScope`'s doc comment.
      //
      // #3912: a read reached through a component-local helper counts too.
      // `isSel(item.id)` with `function isSel(id) { return sel() === id }`
      // names only the helper, which `needsEffectWrapper` does not follow
      // (a `function` declaration is not a constant, and a function-valued
      // constant is skipped), so `readsBeyondLoopScope` walks the helper's
      // own free identifiers.
      const reactiveBeyondLoopScope = n.reactive || readsPreamble
        || needsEffectWrapper(expanded.expr, ctx, expanded.freeIds)
        || reachesThroughHelper
        || readsBeyondLoopScope(expanded.freeIds, scope, ctx)
      // #3911: the condition may be fixed for the row while a branch is not.
      const branchesNeedLiveRow = branchNeedsLiveRow(n.whenTrue, scope, ctx) || branchNeedsLiveRow(n.whenFalse, scope, ctx)

      const loopParamsForCond =
        loopParams ?? (loopParam ? [{ param: loopParam, bindings: loopParamBindings, index: loopIndex }] : undefined)
      // `__slots` matches the closure variable emitted by
      // `stringifyLoopChildConditional` — Child-position interpolations
      // get wrapped in `__bfSlot(EXPR, __slots)` so live `Node` returns
      // survive the splice (#1213).
      const whenTrueHtml = irToHtmlTemplate(n.whenTrue, undefined, 0, loopParamsForCond, '__slots')
      const whenFalseHtml = irToHtmlTemplate(n.whenFalse, undefined, 0, loopParamsForCond, '__slots')
      conditionals.push({
        slotId: n.slotId,
        ...(n.clientOnly && { clientOnly: true }),
        condition: expanded.expr,
        whenTrueHtml,
        whenFalseHtml,
        whenTrue: summarizeLoopChildBranch(n.whenTrue, ctx, siblingOffsets, loopParam, loopParamBindings, preambleNames, loopIndex),
        whenFalse: summarizeLoopChildBranch(n.whenFalse, ctx, siblingOffsets, loopParam, loopParamBindings, preambleNames, loopIndex),
        ...(expanded.freeIds !== undefined && { conditionFreeIdentifiers: expanded.freeIds }),
        ...(readsPreamble && { readsPreamble: true }),
        ...((branchReadsPreambleLocal(n.whenTrue, preambleNames) || branchReadsPreambleLocal(n.whenFalse, preambleNames)) && { branchesReadPreamble: true }),
        reactiveBeyondLoopScope,
        branchesNeedLiveRow,
      })
    },
  })

  return conditionals
}

/**
 * Bundle every reactive entity collected from one branch of a
 * `LoopChildConditional` into a `LoopChildBranchSummary`. Mirrors the
 * top-level `summarizeBranch` helper (#1009): one call replaces the four
 * parallel `whenTrueXxx` / `whenFalseXxx` collection calls that used to
 * sit inline in `collectLoopChildConditionals`.
 */
function summarizeLoopChildBranch(
  node: IRNode,
  ctx: ClientJsContext,
  siblingOffsets: Map<IRLoop, IRNode[]>,
  loopParam?: string,
  loopParamBindings?: readonly import('../types.ts').LoopParamBinding[],
  /** Enclosing loop's preamble locals (#2447) — see `collectLoopChildConditionals`. */
  preambleNames?: ReadonlySet<string>,
  /** Enclosing loop's index param name — see `collectLoopChildConditionals` (Copilot review on #2595). */
  loopIndex?: string | null,
): LoopChildBranchSummary {
  const inner = collectInnerLoops(
    [node],
    siblingOffsets,
    loopParam ? { param: loopParam, bindings: loopParamBindings, index: loopIndex } : undefined,
    ctx,
    branchInnerLoopOptions,
  )
  return {
    childComponents: collectConditionalBranchChildComponents(node),
    innerLoops: inner.length > 0 ? inner : undefined,
    conditionals: collectLoopChildConditionals(node, ctx, siblingOffsets, loopParam, loopParamBindings, preambleNames, loopIndex),
    events: collectConditionalBranchEvents(node),
    // Mirrors the top-level `summarizeBranch`'s `refs` field (#3009).
    refs: collectConditionalBranchRefs(node),
    // Loop-param-aware — reuses the flat loop-item collectors scoped to just
    // this branch's subtree. Both already stop descending into any further
    // nested reactive conditional (own insert()/arm), so calling them here
    // on the branch root yields exactly this branch's direct bindings
    // without re-collecting what a nested arm already owns (#2347).
    reactiveAttrs: collectLoopChildReactiveAttrs(node, ctx, loopParam, loopParamBindings, true, preambleNames, loopIndex),
    // The branch's own text slots, decided by the collector every other row
    // text goes through (`collectLoopChildReactiveTexts`): a slot whose
    // expression reads the row or a reactive source, or contains a call
    // (`decideWrapFromAstFlags`), gets an update effect inside this arm.
    // `insert()` (runtime/insert.ts) leaves a branch alone while its
    // condition is unchanged, so this effect is the only thing that
    // rewrites the branch when a keyed row is reused with a new item.
    //
    // That includes a branch that is one bare expression with a call in it
    // (`cond ? fmt(row.wait) : '0s'`, #3894). Such a branch used to get no
    // effect whatever it called, so the slot kept the value the row was
    // built with, while the same call directly in the row, or in a
    // conditional outside a loop, was re-evaluated.
    //
    // The one branch left without an effect is the one Phase 1 marks
    // `readsCallerValue`: it has a call and reads something the caller
    // supplied that may be or build a live element, such as a callback prop
    // (`props.renderNode ? props.renderNode(n) : <span/>`, #1211/#1213).
    // That element owns its state, and evaluating the branch again on every
    // change of the row's item would replace it each time, so the row keeps
    // the element `insert()` mounted with the branch.
    //
    // `n.slotId` must be set for the collector to take a slot. See
    // `transformConditionalBranch`'s `refsLoopParam` check (jsx-to-ir.ts),
    // which gives a bare branch reading the loop item its slot and so the
    // `<!--bf:sN-->` marker in both the SSR and the client template.
    reactiveTexts: node.type === 'expression' && node.readsCallerValue
      ? []
      : collectLoopChildReactiveTexts(node, ctx, loopParam, loopParamBindings, true, preambleNames, loopIndex),
  }
}
