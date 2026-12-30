/**
 * Builders for the per-arm Plan types in `loop-child-arm.ts`.
 *
 * Each builder takes the relevant slice of a `LoopChildBranchSummary` plus
 * the loop-param wrap parameters, and produces a fully-resolved Plan whose
 * stringifier never touches `wrapLoopParamAsAccessor`.
 */

import type {
  ConditionalBranchEvent,
  ConditionalBranchRef,
  LoopChildBranchSummary,
  LoopChildConditional,
  LoopChildEvent,
  LoopChildReactiveAttr,
  LoopChildReactiveText,
  NestedLoop,
} from '../../types.ts'
import type {
  AttrValue,
  IRLoopChildComponent,
  IRNode,
  IRProp,
  LoopParamBinding,
} from '../../../types.ts'
import { AttrValueOf, pickAttrMeta } from '../../../types.ts'
import { wrapLoopParamAsAccessor, attrValueToString, rowBoundNames, unionNames, applyObjectIterationWrap, type ShadowableWrap } from '../../utils.ts'
import { addCondAttrToTemplate, insertedChildrenExpr, irChildrenToJsExpr } from '../../html-template.ts'
import type { ReactiveAttrSlot } from './reactive-effects.ts'

/**
 * Apply a string-level expression rewriter (loop-param-accessor wrap, prop
 * rebase, etc.) to every runtime-evaluated part of an `AttrValue`. Static
 * variants (`literal`, `boolean-attr`, `boolean-shorthand`) and JSX children
 * pass through unchanged.
 *
 * Currently used by the inner-loop / branch plan builders that need to
 * rewrite `param.foo` → `param().foo` everywhere a loop iteration's prop
 * value would be evaluated.
 */
function wrapAttrValueExpression(value: AttrValue, wrap: (s: string) => string): AttrValue {
  switch (value.kind) {
    case 'literal':
    case 'boolean-attr':
    case 'boolean-shorthand':
    case 'jsx-children':
      return value
    case 'expression':
      return AttrValueOf.expression(wrap(value.expr), {
        ...(value.templateExpr !== undefined && { templateExpr: wrap(value.templateExpr) }),
        ...(value.presenceOrUndefined !== undefined && { presenceOrUndefined: value.presenceOrUndefined }),
      })
    case 'template': {
      // Collapse to an `expression` after the wrap. Template structure is
      // an SSR-adapter optimization; the inner-loop path emits client JS
      // directly so a flat string suffices.
      const flat = attrValueToString(value)
      return AttrValueOf.expression(wrap(flat ?? 'undefined'))
    }
    case 'spread':
      // Keep the Phase-1 caller-bag markers: the props object merges this
      // spread in source order (#3713), and any other spread of an object
      // merges its own keys (#3861).
      return {
        ...AttrValueOf.spread(wrap(value.expr), value.templateExpr ? wrap(value.templateExpr) : undefined),
        ...(value.propsObject && { propsObject: true as const }),
        ...(value.callerBag !== undefined && { callerBag: value.callerBag }),
        ...(value.restOmittedKeys !== undefined && { restOmittedKeys: value.restOmittedKeys }),
      }
  }
}
import { destructureLoopParam, loopKeyFn, buildCompSelector, nestedLoopIndexAlias } from '../shared.ts'
import { BF_HOST, BF_AT } from '@barefootjs/shared'
import { isEventHandlerName } from '../../../event-handler-name.ts'
import { childPropsObjectExpr, type ChildPropValue } from '../../child-props-object.ts'
import type {
  BranchChildComponentInit,
  BranchChildComponentInitsPlan,
  BranchEventBindingsPlan,
  BranchEventListener,
  BranchEventSlot,
  BranchInnerLoop,
  BranchInnerLoopText,
  BranchInnerLoopsPlan,
  BranchRef,
  BranchRefBindingsPlan,
  LoopChildArmPlan,
  LoopChildConditionalPlan,
} from './loop-child-arm.ts'
import { codeSafeStringLiteral } from '../../../js-string-literal.ts'

export interface BuildBranchEventBindingsArgs {
  events: readonly ConditionalBranchEvent[] | undefined
  /** Loop-param wrap closure. Identity (`x => x`) when no loop param applies. */
  wrap: (expr: string) => string
  /** Owning component name in profile mode (#1690, SR3) — else undefined. */
  profileComponentName?: string
}

/**
 * Group `ConditionalBranchEvent`s by slot id (preserving declaration order)
 * and pre-wrap each handler with the supplied loop-param wrap closure. The
 * slot order matches the legacy emitter's Map-iteration shape so output
 * stays byte-identical.
 */
export function buildBranchEventBindingsPlan(
  args: BuildBranchEventBindingsArgs,
): BranchEventBindingsPlan {
  const { events, wrap, profileComponentName: pc } = args
  if (!events || events.length === 0) return []

  const eventsBySlot = new Map<string, BranchEventListener[]>()
  for (const ev of events) {
    let bucket = eventsBySlot.get(ev.slotId)
    if (!bucket) {
      bucket = []
      eventsBySlot.set(ev.slotId, bucket)
    }
    bucket.push({
      eventName: ev.eventName,
      wrappedHandler: wrap(ev.handler),
      // Profile mode (#1690, SR3): turn id so the arm listener is wrapped with
      // beginTurn/endTurn, matching every other handler path.
      turnId: pc ? `${pc}#handler:${ev.slotId}:${ev.eventName}` : undefined,
    })
  }

  const slots: BranchEventSlot[] = []
  for (const [slotId, listeners] of eventsBySlot) {
    slots.push({ slotId, listeners })
  }
  return slots
}

export interface BuildBranchRefBindingsArgs {
  refs: readonly ConditionalBranchRef[] | undefined
  /** Loop-param wrap closure. Identity (`x => x`) when no loop param applies. */
  wrap: (expr: string) => string
}

/**
 * Pre-wrap each branch ref's `callback` via the supplied loop-param wrap
 * closure (#3009). Mirrors `buildBranchEventBindingsPlan`, minus the
 * per-slot grouping — a slot carries at most one ref.
 */
export function buildBranchRefBindingsPlan(
  args: BuildBranchRefBindingsArgs,
): BranchRefBindingsPlan {
  const { refs, wrap } = args
  if (!refs || refs.length === 0) return []
  return refs.map((ref): BranchRef => ({
    slotId: ref.slotId,
    wrappedCallback: wrap(ref.callback),
  }))
}

/** A loose shape for one child component inside a conditional branch IR. */
export interface BranchComponentLike {
  name: string
  slotId: string | null
  props: IRProp[]
  children?: IRNode[]
}

export interface BuildBranchChildComponentInitsArgs {
  components: readonly BranchComponentLike[]
  /** Loop-param wrap closure. Identity (`x => x`) when no loop param applies. */
  wrap: (expr: string) => string
}

/**
 * Pre-build the per-component data needed to emit `initChild` / placeholder
 * replacement lines inside a conditional branch's `bindEvents`. The selector,
 * placeholder id, and props expression are all resolved here so the
 * stringifier emits one line per entry.
 */
export function buildBranchChildComponentInitsPlan(
  args: BuildBranchChildComponentInitsArgs,
): BranchChildComponentInitsPlan {
  const { components, wrap } = args
  const inits: BranchChildComponentInit[] = []
  for (const comp of components) {
    const selector = buildCompSelector(comp)

    // Children are needed for CSR createComponent; SSR initChild ignores them
    // (text already lives in the rendered HTML).
    const childrenExpr = comp.children?.length ? irChildrenToJsExpr(comp.children) : null
    const trailing = childrenExpr ? [`get children() { return ${wrap(childrenExpr)} }`] : []
    const marked = childrenExpr ? insertedChildrenExpr(comp.children!) : null
    // A props-object spread merges in source order through the shared door
    // (#3713) instead of becoming a getter named `...`.
    const propsExpr = childPropsObjectExpr(comp.props, (p): ChildPropValue | null => {
      if (p.name === 'key') return null
      if (isEventHandlerName(p.name)) {
        return { expr: wrap(attrValueToString(p.value) ?? 'undefined'), getter: false }
      }
      switch (p.value.kind) {
        case 'literal':
          return { expr: codeSafeStringLiteral(p.value.value), getter: true }
        case 'boolean-shorthand':
        case 'boolean-attr':
          return { expr: 'true', getter: true }
        case 'jsx-children':
        case 'expression':
        case 'template':
        case 'spread':
          return { expr: wrap(attrValueToString(p.value) ?? 'undefined'), getter: true }
      }
    }, { trailing, inserted: marked && wrap(marked) })

    inits.push({
      name: comp.name,
      selector,
      placeholderId: comp.slotId || comp.name,
      propsExpr,
    })
  }
  return inits
}

export interface BuildBranchInnerLoopsArgs {
  innerLoops: readonly NestedLoop[] | undefined
  /** The variable expression naming the parent scope element (e.g. `__branchScope`). */
  scopeVar: string
  /**
   * The enclosing conditional's own slot id — every call site of this
   * builder originates from a conditional branch's arm, so this is always
   * a real id. Used as the `containerExpr` fallback (`findCondContainer`,
   * #2705) for an inner loop whose IR never got a `containerSlotId` of its
   * own (its wrapper element sits outside the branch's IR subtree).
   */
  condSlotId: string
  /** Outer loop param identifier (the conditional's enclosing loop). */
  outerLoopParam: string
  /** Outer loop param destructuring metadata. */
  outerLoopParamBindings?: readonly LoopParamBinding[]
  /** Outer loop's index param name, when present (#2861). */
  outerLoopIndex?: string | null
  /**
   * Outer-wrap closure — defaults to wrapping with `outerLoopParam`. Overridden
   * by `emitNestedLoopChildConditionals` recursion (which threads its own wrap).
   */
  wrapOuter: ShadowableWrap
}

/**
 * Resolve the per-inner-loop data needed to emit a `mapArray` inside a
 * conditional branch. Inner-wraps every reactive expression at build time;
 * the renderItem body components / events / nested conditionals are kept as
 * inner-wrapped IR for the legacy `emitComponentAndEventSetup` /
 * `emitNestedLoopChildConditionals` until Items 2d / 2e replace them.
 */
export function buildBranchInnerLoopsPlan(
  args: BuildBranchInnerLoopsArgs,
): BranchInnerLoopsPlan {
  const {
    innerLoops,
    scopeVar,
    condSlotId,
    outerLoopParam,
    outerLoopParamBindings,
    outerLoopIndex,
    wrapOuter,
  } = args
  if (!innerLoops || innerLoops.length === 0) return []

  const plan: BranchInnerLoop[] = []
  for (let i = 0; i < innerLoops.length; i++) {
    const inner = innerLoops[i]
    // #2865: an inner loop inside a conditional arm used to be dropped
    // entirely (no `mapArray`, no hydration wiring at all) whenever its
    // array didn't reference the outer loop's item — the same unsound
    // gate `build-inner-loop.ts` used, just answered by skipping instead
    // of falling back to a weaker static emission. Always build the plan.
    if (!inner.template) continue

    const wrapInner = (expr: string) => wrapLoopParamAsAccessor(expr, inner.param, inner.paramBindings, inner.index)
    // Inside the inner row, a name it rebinds is not the outer row's
    // binding (#3394).
    // `wrapOuter` already composes every enclosing loop's rewrite; pass the
    // shadowed names through it so each of them skips them.
    const innerShadowed = rowBoundNames(inner)
    const wrapOuterRow: ShadowableWrap = (expr, shadowed) => wrapOuter(expr, unionNames(innerShadowed, shadowed))
    const wrapBoth: ShadowableWrap = (expr, shadowed) =>
      wrapLoopParamAsAccessor(wrapOuterRow(expr, shadowed), inner.param, inner.paramBindings, inner.index, shadowed)

    const csl = inner.containerSlotId
    // Inner loop's container: host-side `bf="<slot>"` slot marker first,
    // then (bf-h, bf-m) when the container is itself a child scope. When
    // neither exists — the loop's own IR never got a `containerSlotId`
    // because its wrapper element sits outside the branch's IR subtree
    // (#2705) — resolve via the conditional's OWN comment marker instead
    // of falling back to the whole branch scope, which may be several
    // elements wider than the loop's actual container.
    const containerExpr = csl
      ? `(${scopeVar}.querySelector('[bf="${csl}"]') ?? ${scopeVar}.querySelector(\`[${BF_HOST}="\${__scopeId}"][${BF_AT}="${csl}"]\`) ?? ${scopeVar})`
      : `findCondContainer(${scopeVar}, '${condSlotId}')`

    const { head: paramHead, unwrap: paramUnwrap } = destructureLoopParam(inner.param, inner.paramBindings)
    const wrappedKey = inner.key
      ? wrapLoopParamAsAccessor(inner.key, inner.param, inner.paramBindings, inner.index)
      : null

    // Inner-wrap children IR recursively so nested component props (e.g.
    // `<Select><SelectContent>{items.map(item => ...)}` deep) all see the
    // inner accessor form.
    const wrapIRNode = (node: IRNode): IRNode => {
      if (node.type === 'component') {
        return {
          ...node,
          props: node.props.map(p => ({ ...p, value: wrapAttrValueExpression(p.value, wrapInner) })),
          children: node.children?.map(wrapIRNode),
        }
      }
      if (node.type === 'expression' && node.expr) {
        return { ...node, expr: wrapInner(node.expr) }
      }
      if ('children' in node && Array.isArray((node as { children?: IRNode[] }).children)) {
        return {
          ...node,
          children: (node as { children: IRNode[] }).children.map(wrapIRNode),
        } as IRNode
      }
      return node
    }
    const legacyComponents: IRLoopChildComponent[] = (inner.childComponents ?? []).map(comp => ({
      ...comp,
      props: comp.props.map(p => ({ ...p, value: wrapAttrValueExpression(p.value, wrapInner) })),
      children: comp.children?.map(wrapIRNode),
    }))
    const legacyEvents: LoopChildEvent[] = inner.bindings.events.map(ev => ({
      ...ev,
      handler: wrapInner(ev.handler),
    }))

    // Index-param gating runs against the RAW (pre-wrap) component/event
    // data — wrapping only rewrites loop-param references, never the
    // index name, so it doesn't affect whether the index is referenced.
    const indexAlias = nestedLoopIndexAlias(
      inner,
      `__bidxbr_${i}`,
      paramHead,
      inner.childComponents ?? [],
      inner.bindings.events,
    )

    const reactiveTexts: BranchInnerLoopText[] = inner.bindings.reactiveTexts.map(text => ({
      slotId: text.slotId,
      wrappedExpression: wrapBoth(text.expression),
      insideConditional: !!text.insideConditional,
      ...(text.markup && { markup: true as const }),
    }))

    plan.push({
      uidSuffix: `br_${i}`,
      markerId: inner.markerId,
      // The loop node shares its container element's slot, so `containerSlotId`
      // is the IR slot the analyzer's `loop` domBinding uses (#1795 Phase 3).
      slotId: csl ?? '?',
      containerExpr,
      arrayExpr: applyObjectIterationWrap(inner, wrapOuter(inner.array)),
      keyFn: loopKeyFn(inner),
      paramHead,
      paramUnwrap,
      indexAlias,
      wrappedTemplate: inner.template!,
      wrappedKey,
      keyDepth: 1,
      legacyComponents,
      legacyEvents,
      reactiveTexts,
      nestedConditionals: buildLoopChildConditionalsPlan({
        conditionals: inner.bindings.conditionals,
        scopeVar: `__belbr_${i}`,
        wrap: wrapBoth,
        loopParam: inner.param,
        loopParamBindings: inner.paramBindings,
        loopIndex: inner.index,
      }),
      innerLoopParam: inner.param,
      innerLoopParamBindings: inner.paramBindings,
      outerLoopParam,
      outerLoopParamBindings,
      outerLoopIndex,
    })
  }
  return plan
}

export interface BuildLoopChildConditionalsArgs {
  conditionals: readonly LoopChildConditional[] | undefined
  /** Element variable used as `insert(scopeVar, ...)` first arg. */
  scopeVar: string
  /** Wrap closure for condition / HTML / handlers. */
  wrap: ShadowableWrap
  /**
   * Loop param identifier — the wrap that wires the recursion's nested
   * inner loops uses this. Typically equals the inner loop's param when
   * recursion is rooted in `buildBranchInnerLoopsPlan`, or the outer loop
   * param at the top level.
   */
  loopParam: string
  /** Loop param destructuring metadata. */
  loopParamBindings?: readonly LoopParamBinding[]
  /** Loop's index param name, when it declares one (#2861) — same role as `loopParam` above. */
  loopIndex?: string | null
}

/**
 * Build a list of `LoopChildConditionalPlan`s — the recursive Plan-tree
 * that replaces the legacy `emitNestedLoopChildConditionals` mutual
 * recursion. Each conditional pre-builds:
 *
 *   - the wrapped condition expression
 *   - the addCondAttr'd whenTrue / whenFalse template HTML (already
 *     loop-param-wrapped at IR render time, #2868)
 *   - per-arm `LoopChildArmPlan`: events / child components / inner
 *     loops / nested conditionals (recursion)
 *
 * `texts` always comes back empty — only the *outer* conditional in
 * `buildReactiveEffectsPlan` carries branch-scoped text effects.
 */
export function buildLoopChildConditionalsPlan(
  args: BuildLoopChildConditionalsArgs,
): LoopChildConditionalPlan[] {
  const { conditionals, scopeVar, wrap, loopParam, loopParamBindings, loopIndex } = args
  if (!conditionals || conditionals.length === 0) return []

  const plans: LoopChildConditionalPlan[] = []
  for (const cond of conditionals) {
    plans.push({
      slotId: cond.slotId,
      scopeVar,
      wrappedCondition: wrap(cond.condition),
      // whenTrueHtml/whenFalseHtml are already loop-param-wrapped for the
      // full ancestor chain at IR render time (`irToHtmlTemplate`'s
      // `loopParams`, collect-elements.ts) — do NOT re-wrap the rendered
      // HTML string here (#2868: a word-boundary regex over assembled
      // markup can match a bare tag name colliding with the param/index
      // identifier, e.g. `<i>` -> `<i()>`).
      whenTrueTemplateHtml: addCondAttrToTemplate(cond.whenTrueHtml, cond.slotId, cond.clientOnly),
      whenFalseTemplateHtml: addCondAttrToTemplate(cond.whenFalseHtml, cond.slotId, cond.clientOnly),
      whenTrueArm: buildLoopChildArmPlan({
        branch: cond.whenTrue,
        wrap,
        loopParam,
        loopParamBindings,
        loopIndex,
        condId: cond.slotId,
      }),
      whenFalseArm: buildLoopChildArmPlan({
        branch: cond.whenFalse,
        wrap,
        loopParam,
        loopParamBindings,
        loopIndex,
        condId: cond.slotId,
      }),
      ...(cond.readsPreamble && { readsPreamble: true }),
      ...(cond.branchesReadPreamble && { branchesReadPreamble: true }),
    })
  }
  return plans
}

/**
 * Group a branch's reactive attrs by child slot (one qsa per slot),
 * pre-wrapping each expression via the supplied loop-param wrap closure.
 * Shared by every arm builder — outer conditional arms and recursively
 * nested ones alike — so an attr binds inside whichever arm directly owns
 * its element, never a stale outer scope (#2347).
 */
export function buildArmAttrsPlan(
  attrs: readonly LoopChildReactiveAttr[] | undefined,
  wrap: (expr: string) => string,
): readonly ReactiveAttrSlot[] {
  if (!attrs || attrs.length === 0) return []
  const bySlot = new Map<string, LoopChildReactiveAttr[]>()
  for (const attr of attrs) {
    let bucket = bySlot.get(attr.childSlotId)
    if (!bucket) {
      bucket = []
      bySlot.set(attr.childSlotId, bucket)
    }
    bucket.push(attr)
  }
  const slots: ReactiveAttrSlot[] = []
  for (const [slotId, slotAttrs] of bySlot) {
    slots.push({
      slotId,
      attrs: slotAttrs.map(attr => ({
        attrName: attr.attrName,
        wrappedExpression: wrap(attr.expression),
        meta: pickAttrMeta(attr),
        ...(attr.readsPreamble && { readsPreamble: true }),
      })),
    })
  }
  return slots
}

/**
 * Pre-wrap a branch's reactive text interpolations via the supplied
 * loop-param wrap closure. Shared by every arm builder (#2347).
 */
export function buildArmTextsPlan(
  texts: readonly LoopChildReactiveText[] | undefined,
  wrap: (expr: string) => string,
): readonly import('./loop-child-arm.ts').LoopChildArmText[] {
  if (!texts || texts.length === 0) return []
  return texts.map(text => ({
    slotId: text.slotId,
    wrappedExpression: wrap(text.expression),
  }))
}

interface BuildLoopChildArmArgs {
  branch: LoopChildBranchSummary
  wrap: ShadowableWrap
  loopParam: string
  loopParamBindings?: readonly LoopParamBinding[]
  /** Loop's index param name, when it declares one (#2861). */
  loopIndex?: string | null
  /** The enclosing conditional's own slot id — threaded to `buildBranchInnerLoopsPlan`'s `condSlotId` (#2705). */
  condId: string
}

function buildLoopChildArmPlan(args: BuildLoopChildArmArgs): LoopChildArmPlan {
  const { branch, wrap, loopParam, loopParamBindings, loopIndex, condId } = args
  return {
    events: buildBranchEventBindingsPlan({
      events: branch.events,
      wrap,
    }),
    refs: buildBranchRefBindingsPlan({
      refs: branch.refs,
      wrap,
    }),
    childComponents: buildBranchChildComponentInitsPlan({
      components: branch.childComponents,
      wrap,
    }),
    innerLoops: buildBranchInnerLoopsPlan({
      innerLoops: branch.innerLoops,
      scopeVar: '__branchScope',
      condSlotId: condId,
      outerLoopParam: loopParam,
      outerLoopParamBindings: loopParamBindings,
      outerLoopIndex: loopIndex,
      wrapOuter: wrap,
    }),
    nestedConditionals: buildLoopChildConditionalsPlan({
      conditionals: branch.conditionals,
      scopeVar: '__branchScope',
      wrap,
      loopParam,
      loopParamBindings,
      loopIndex,
    }),
    attrs: buildArmAttrsPlan(branch.reactiveAttrs, wrap),
    texts: buildArmTextsPlan(branch.reactiveTexts, wrap),
  }
}
