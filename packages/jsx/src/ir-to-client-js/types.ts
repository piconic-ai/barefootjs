/**
 * Internal type definitions for client JS generation.
 */

import type {
  TemplatePrimitiveRegistry,
  TemplateCallAcceptor,
} from '../adapters/interface.ts'
import type {
  AttrMeta,
  IREvent,
  IRLoop,
  IRLoopChildComponent,
  SignalInfo,
  MemoInfo,
  EffectInfo,
  OnMountInfo,
  InitStatementInfo,
  DestructureDefaultWrite,
  FunctionInfo,
  ConstantInfo,
  ParamInfo,
  CompilerError,
  ImportInfo,
  TypeInfo,
  TypeDefinition,
  MapCallbackPreamble,
  PreambleRegionSource,
  JsSourceText,
  SourceFacts,
} from '../types.ts'
import type { ModuleScopeReplica } from '../module-scope.ts'
import type { CsrInlinabilityMap } from './csr-substitute.ts'
import type { SkeletonSlotPaths } from './html-template.ts'

export interface ClientJsContext {
  componentName: string
  /**
   * Stable 8-char hash for the source file (e.g., from `entryPath`).
   * Combined with a component's name, it disambiguates same-name
   * non-exported helpers across files in the global runtime registry.
   * Empty string when no file scope was supplied (single-file unit
   * tests, legacy callers).
   */
  fileScope: string
  /**
   * Names of components defined in the SAME source file that are NOT
   * exported. Their `hydrate(...)` registration and every cross-call
   * (`renderChild`, `initChild`, `createComponent`, …) inside this file
   * is rewritten to `${name}__${fileScope}` so private helpers cannot
   * collide with same-named exports from other modules.
   */
  nonExportedSiblings: Set<string>
  /**
   * Profile mode (#1690, SR3). When true, emit IR-aligned `__bfId` args at
   * reactive creation sites. Off by default → byte-identical output (SR8).
   */
  profile: boolean
  signals: SignalInfo[]
  memos: MemoInfo[]
  effects: EffectInfo[]
  onMounts: OnMountInfo[]
  /** Top-level imperative statements preserved from the component body (#930). */
  initStatements: InitStatementInfo[]
  destructureDefaultWrites?: readonly DestructureDefaultWrite[]
  /** The functions the component's scope sees (`moduleScopeView`, #3739). */
  localFunctions: FunctionInfo[]
  /**
   * The constants the component's scope sees (`moduleScopeView`, #3739): not
   * `ir.metadata.localConstants`. A module const the component hides is
   * absent, and one whose value depends on a name the component binds reads
   * `moduleScopeReplica`'s member.
   */
  localConstants: ConstantInfo[]
  /** The module-scope replica `localConstants` reads, or `null`. */
  moduleScopeReplica: ModuleScopeReplica | null
  /**
   * Component-file import list, threaded through so `buildEnvFromCtx`'s
   * reconstructed `IRMetadata`-shaped object carries REAL imports (#2069)
   * — `prepareLoweringMatchers` needs the real list to resolve a
   * `LoweringPlugin`'s local import names (e.g. `queryHrefLocalNames`);
   * an empty `imports: []` would silently disable every import-aware
   * plugin for the client-JS inline-safety gate.
   */
  imports: ImportInfo[]
  propsParams: ParamInfo[]
  propsObjectName: string | null
  restPropsName: string | null
  /** What each IR source text reads, recorded in Phase 1 (`IRMetadata.sourceFacts`). Absent in a hand-built context. */
  sourceFacts?: Record<string, SourceFacts>
  /**
   * Source spellings a generated name must avoid (`IRMetadata.generatedNameSpellings`).
   * Absent in a hand-built context, which is treated as an empty set.
   */
  generatedNameSpellings?: ReadonlySet<string>
  /**
   * Threaded through (alongside `propsParams` above) so the reactive-effect
   * emitter can bind its own `datePlugin` matcher (#2292) — see
   * `emit-reactive.ts`'s `getReactiveDateLoweringMatcher`. Mirrors the
   * `EvidenceMetadata` slice (`rich-type-evidence.ts`) the SSR adapters and
   * `jsx-to-ir.ts`'s static-template lowering both consult; nothing else in
   * this file reads a Date-typed prop's shape. Optional (rather than a hard
   * requirement alongside `propsParams`) so existing hand-built
   * `ClientJsContext` test fixtures that predate #2292 keep type-checking
   * without every call site listing these two fields.
   */
  propsType?: TypeInfo | null
  typeDefinitions?: TypeDefinition[]

  // Collected elements
  interactiveElements: InteractiveElement[]
  dynamicElements: DynamicElement[]
  conditionalElements: ConditionalElement[]
  loopElements: TopLevelLoop[]
  refElements: RefElement[]
  childInits: ChildInit[]
  /**
   * Slot ids of direct child components whose render is DEFERRED to init
   * (dropped-prop fix). For these, the CSR registration template emits a
   * `data-bf-ph` placeholder instead of `renderChild(...)`, and the init
   * body uses `upsertChild` (→ `createComponent` with full getter props)
   * instead of `initChild`. Computed in `generateInitFunction` once
   * `unsafeLocalNames` is known, then read by the child-init phase and the
   * registration-template emit so both agree on which children defer.
   */
  deferredChildSlots: Set<string>
  /**
   * Slot id of the component's own root, when the ENTIRE render is a single
   * child component call (`ir.root.type === 'component'` — the IR shape is
   * the sole source of truth; `emit-registration.ts`'s `isCommentScope`
   * derives the def's `comment: true` from the same shape). Such a child
   * never gets its own DOM node: `materializeComponent`/`renderChild` leave
   * `bf-s` unset and the child's markup becomes `__scope` itself (#2649).
   * A generic `$c(__scope, slotId)` lookup for this one slot is therefore
   * not just redundant but actively ambiguous — a genuine grandchild
   * nested inside it can derive a `bf-s` whose suffix collides with this
   * same slot id (see `component.ts`'s `_parentScopeId` push), and
   * `$cSingle` cannot tell "I already am this slot" apart from "a
   * coincidentally-matching descendant is this slot" from the DOM alone.
   * Emission sites that would otherwise query this slot via `$c`
   * (`element-refs.ts`, `provider-and-child-inits.ts`,
   * `emit-reactive.ts`) use `__scope` directly instead, sidestepping the
   * ambiguity entirely rather than trying to make the query precise
   * enough to resolve it. `null` for a component whose root is a regular
   * element/fragment (the overwhelmingly common case).
   */
  commentScopeRootSlotId: string | null
  reactiveProps: ReactiveComponentProp[]
  reactiveChildProps: ReactiveChildProp[]
  reactiveAttrs: ReactiveAttribute[]
  clientOnlyElements: ClientOnlyElement[]
  clientOnlyConditionals: ConditionalElement[]
  providerSetups: Array<{ contextName: string; valueExpr: string }>
  /** HTML elements with unresolved spread attrs (open types, need applyRestAttrs at runtime) */
  restAttrElements: RestAttrElement[]
  /** Warnings collected during client JS generation */
  warnings: CompilerError[]
  /**
   * Adapter-supplied registry of pure JS callees that can be safely
   * rendered in template scope (#1187). Threaded through to relocate's
   * `isInlinableInTemplate` so registered calls bypass the bridged-arg
   * / zero-arg shape rejections. Undefined when the adapter doesn't
   * declare any — same behaviour as pre-#1187.
   */
  templatePrimitives?: TemplatePrimitiveRegistry
  /**
   * Broad-acceptance predicate from the adapter (Hono / CSR with full
   * JS runtimes). Consulted when a callee isn't in `templatePrimitives`.
   */
  acceptsTemplateCall?: TemplateCallAcceptor
  /**
   * CSR-only: per-constant inlinability resolved by `populateCsrInlinable`
   * during Stage 2 of `compute-inlinability`. The map is keyed by the
   * constant's name; the value is `null` when the const can't be safely
   * inlined into CSR template scope (placeholder-let, arrow-literal,
   * system-construct, jsx-inline, or a substituted form that fails
   * `isInlinableInTemplate`), otherwise the `{ rewrittenValue,
   * freeIdentifiers }` pair the emitter splices in.
   *
   * Lives on the context — not on `ConstantInfo` — so the CSR-specific
   * substitution result doesn't leak into the cross-adapter IR (#1277).
   * SSR adapters (Hono, Go, Mojo) don't substitute signals at template
   * time, so they have no use for this data.
   */
  csrInlinable: CsrInlinabilityMap
}

export interface InteractiveElement {
  slotId: string
  events: IREvent[]
}

export interface ReactiveComponentProp {
  slotId: string
  propName: string
  /**
   * The JS expression whose value the mirror writes: the signal/memo call
   * (`count()`), read caller-first when a later `{...props}` spread
   * overrides the prop (#3688).
   */
  expression: string
  componentName: string
  /** Nothing the parent renders can remove or remount the child (`alwaysMountedComponents`). */
  alwaysMounted: boolean
}

/**
 * Reactive prop for a child component.
 * These are props that depend on parent's props and need
 * createEffect to update the child component's DOM attributes.
 */
export interface ReactiveChildProp extends AttrMeta {
  componentName: string
  slotId: string | null
  propName: string // The prop name (e.g., 'className')
  attrName: string // The DOM attribute name (e.g., 'class')
  expression: string // The expanded expression (with props.xxx references)
  /** Nothing the parent renders can remove or remount the child (`alwaysMountedComponents`). */
  alwaysMounted: boolean
}

export interface DynamicElement {
  slotId: string
  expression: string
  insideConditional?: boolean // true if element is inside a conditional branch
}

export interface ConditionalBranchEvent {
  slotId: string
  eventName: string
  handler: JsSourceText
}

export interface ConditionalBranchRef {
  slotId: string
  callback: string
  /** Mirrors `IRElement.ssrPortalOwnerScope` — see `emitRefCall`. */
  ssrPortalOwner?: boolean
}

export interface ConditionalBranchChildComponent {
  name: string
  slotId: string | null
  propsExpr: string
}

export interface ConditionalBranchTextEffect {
  slotId: string
  expression: string
}

/**
 * Reactive attribute binding scoped to a single conditional branch (#1071).
 * Each becomes a `createDisposableEffect` inside the branch's
 * `bindEvents(__branchScope)` so the binding re-resolves its target on
 * every DOM swap done by `insert()`. Attributes on the branch's root
 * element or any descendant of it are routed here; init-level
 * `ctx.reactiveAttrs` only carries non-branch attrs.
 */
export interface ConditionalBranchReactiveAttr extends AttrMeta {
  slotId: string
  /**
   * For a parent-owned (`^sN`) slot: the slot ids of the components whose
   * `children` enclose it, outermost first. The runtime lookup resolves the
   * element only inside one of these receivers (#3324).
   */
  receiverSlotIds?: readonly string[]
  attrName: string
  expression: string
}

/**
 * How many element children precede a loop's items in its container — the
 * offset applied to `container.children[idx]` so each item resolves to the
 * right element during hydration.
 *
 * Two contributions, kept distinct because they codegen differently:
 *   - `staticCount`: siblings of statically-known element count, folded to a
 *     compile-time integer (`+ 1`).
 *   - `dynamicTerms`: one JS expression per sibling whose element count is
 *     only known at runtime — a preceding `.map()` (`(arr).length`) or a
 *     preceding conditional (`(cond ? 1 : 0)`) — each added as `+ <term>`.
 *
 * Carried as one value object end-to-end (collect → IR loop → plan → codegen)
 * so a future offset contributor is added in one place, not threaded as a new
 * field through every layer (#1693).
 */
export interface LoopOffset {
  /** Folded element count of statically-sized preceding siblings. `0` = none. */
  staticCount: number
  /** Runtime element-count expressions of dynamic preceding siblings; `[]` = none. */
  dynamicTerms: readonly string[]
}

/**
 * Fields shared by every flavour of collected loop (top-level, branch-scoped, nested).
 * The three loop-info variants (`TopLevelLoop`, `BranchLoop`, `NestedLoop`) each extend
 * this base and add a `kind` discriminator so callers can narrow exhaustively.
 */
export interface LoopCore {
  /** Array expression — e.g. `items()`, `col.tasks`. */
  array: string
  /**
   * `array` before an empty fallback was added (`optional-loop-source.ts`).
   * What identifies a loop by its source (the prop it iterates, the
   * components Phase 1 recorded inside it) asks this.
   */
  authoredArray?: IRLoop['array']
  /** Loop parameter name — e.g. `item`, `task`. */
  param: string
  /** Key expression — e.g. `item.id`. `null` when the loop has no explicit key. */
  key: string | null
  /** See `IRLoop.keyReadsIndex`. */
  keyReadsIndex?: boolean
  /**
   * Destructured-binding accessor paths when `param` is an array/object
   * binding pattern (#951). The client-JS emitter rewrites each binding
   * name to `__bfItem().path` so fine-grained effects read the per-item
   * signal accessor instead of a once-captured local. Absent for
   * simple-name callbacks.
   */
  paramBindings?: readonly import('../types.ts').LoopParamBinding[]
  /**
   * Unique id for this loop's `<!--bf-loop:<id>--> ... <!--bf-/loop:<id>-->`
   * marker pair, threaded from `IRLoop.markerId`. Each `mapArray()` /
   * `mapArrayAnchored()` call passes this id so sibling loops under the
   * same parent reconcile their own range (#1087).
   */
  markerId: string
  /**
   * True when the loop body's top-level shape is a multi-root Fragment
   * (e.g. `<><path/><path/></>`). Drives per-item `<!--bf-loop-i-->`
   * marker emission and the multi-root template-clone code path so each
   * key tracks all of its DOM nodes (#1212).
   */
  bodyIsMultiRoot?: boolean
  /** Elements each item renders; 0 for a multi-root row that cannot be counted. */
  rowElementCount?: number
  /**
   * True when the loop body is a single whole-item conditional whose at
   * least one branch renders no element (#1665). Routes the loop through
   * the anchored emission path (`mapArrayAnchored` + per-item
   * `<!--bf-loop-i:KEY-->` anchors) so 0-or-1-element items reconcile.
   */
  bodyIsItemConditional?: boolean
  /**
   * Pre-computed free identifiers referenced by the `array` expression
   * (#1267). Populated during IR build from the originating AST node so
   * downstream callers can ask `arrayFreeIdentifiers.has(name)` instead of
   * running word-boundary regex against `array`.
   */
  arrayFreeIdentifiers?: ReadonlySet<string>
  /**
   * Per-item bindings collected from the loop body — the union of every
   * reactive / imperative concept that must re-attach on each renderItem
   * invocation (#1244 §B). Required (defaults to empty arrays) so adding
   * a new per-item concept becomes a compile-time fan-out: every
   * `LoopCore`-extending type and every consumer is forced through one
   * code path.
   *
   * Replaces the pre-#1244 parallel fields `childEvents` /
   * `childReactiveAttrs` / `childReactiveTexts` / `childConditionals`
   * that lived on TopLevelLoop, BranchLoop and NestedLoop with diverging
   * required-vs-optional shapes — the exact pattern that issue #1244 §B
   * names as a recurring source of "forgotten variant" defects.
   */
  bindings: LoopChildBindings

  /**
   * Iteration shape from `.entries()` / `.keys()` / `.values()` chain
   * (#1448 Tier B). Threaded from `IRLoop.iterationShape`.
   */
  iterationShape?: 'entries' | 'keys'

  /**
   * Object iteration shape from the STATIC `Object.entries(x)` /
   * `.keys(x)` / `.values(x)` call form (#2168 object-entries-map) —
   * distinct from {@link iterationShape} for the same reason `IRLoop`'s
   * own field is (see that field's docstring, `packages/jsx/src/types.ts`):
   * `x` is a plain object, not an array. Threaded from
   * `IRLoop.objectIteration`.
   */
  objectIteration?: 'entries' | 'keys' | 'values'

  /**
   * Client-side descriptor body for a flatMap loop carried as structured
   * segments (`IRLoop.flatMapCallback`). `body` is the callback body
   * rendered so each JSX leaf becomes a `({ k, h })` descriptor
   * (`renderFlatMapClientBody`); the plan builder wires
   * `mapArray(() => <chained>.flatMap(<params> => <body>), …)` so the
   * runtime reconciles the FLATTENED leaves — never the un-flattened
   * source items (which loses leaves at hydration and crashes on adds
   * against an empty item template). `keyed` is true when any leaf
   * declares a `key`, driving the `d.k`-based keyFn.
   */
  flatMapClient?: { params: string; body: string; keyed: boolean }

  /**
   * Loop-body expression children classified as preamble-patched regions
   * (#2389), threaded from `IRLoop.preambleRegions`. Consumed only by the
   * top-level and branch **plain** loop-plan builders (`build-loop.ts`,
   * `build-branch-loop.ts`) — the composite / component / static / anchored
   * shapes leave this unconsumed (stale — same pre-existing freeze, not a
   * new regression) pending a follow-up.
   */
  preambleRegions?: readonly PreambleRegionSource[]
}

/**
 * Per-item bindings collected from a loop body (#1244). Every loop variant
 * (top-level / branch / nested) carries one of these on `LoopCore.bindings`.
 *
 * Adding a new per-item concept means extending this struct and updating one
 * collector (`collectLoopChildBindings`) — forgetting a variant becomes a
 * compile error because the field is required.
 */
export interface LoopChildBindings {
  /** Event handlers on elements inside the loop body. */
  events: LoopChildEvent[]
  /** Reactive attribute bindings on elements inside the loop body. */
  reactiveAttrs: LoopChildReactiveAttr[]
  /** Reactive text interpolations inside the loop body. */
  reactiveTexts: LoopChildReactiveText[]
  /** Imperative ref callbacks on elements inside the loop body. */
  refs: LoopChildRef[]
  /** Reactive conditionals inside the loop body. */
  conditionals: LoopChildConditional[]
}

/**
 * Imperative ref callback on an element inside a loop body (#1244 catalog:
 * "ref callback re-invocation on remount under the same key"). Emitted
 * inside the per-item factory so every renderItem invocation — initial
 * mount, SSR hydration, and same-key remount after unmount — re-runs the
 * callback with the just-built (or just-hydrated) DOM element.
 *
 * Mirrors `ConditionalBranchRef` but keyed on `childSlotId` so it matches
 * the rest of the per-item collectors (`LoopChildEvent`,
 * `LoopChildReactiveAttr`, `LoopChildReactiveText`).
 */
export interface LoopChildRef {
  /** bf slot ID of the element bearing the ref. */
  childSlotId: string
  /** Ref callback expression. May reference the loop param. */
  callback: string
  /**
   * The callback is the recognized SSR-portal pattern
   * (`IRElement.ssrPortalOwnerScope`): it portals the element out of the
   * row, so the row adopts it (`adoptRowPortal`, #3318).
   */
  ssrPortalOwner?: boolean
}

/** Loop info extracted from a conditional branch for reactive reconciliation. */
export interface BranchLoop extends LoopCore {
  kind: 'branch'
  index: string | null // Index parameter (e.g., 'i')
  template: string     // HTML template for each item, item-only wrapped (no index — see `templateIndexed`)
  /**
   * Same render as `template`, but with `index` also wrapped as an accessor
   * (`i()`) — rendered structurally at IR time (`irToHtmlTemplate`'s
   * `loopParams`), never via a post-hoc regex pass over `template` (#2868:
   * a word-boundary regex over assembled HTML can match a bare tag name
   * colliding with the index identifier, e.g. `<i>` -> `<i()>`). Present
   * iff the loop declares an index; `build-plain-row.ts` picks this over
   * `template` once lazy eligibility rules out the lazy row plan (which
   * needs the index UNWRAPPED — `mapArrayLazy`'s `createRow` hands it a
   * plain number, never an accessor).
   */
  templateIndexed?: string
  containerSlotId: string // bf slot ID of the container element (e.g., 's1' for <ul bf="s1">)
  preamble?: MapCallbackPreamble
  // Composite loop fields (loops whose body contains child components)
  /** Set when each row is a component: rows are built by `createComponent`, as a top-level loop's are. */
  childComponent?: IRLoopChildComponent
  nestedComponents?: IRLoopChildComponent[]
  innerLoops?: NestedLoop[]
  useElementReconciliation?: boolean
  // Filter / sort chain metadata — must be carried so the mapArray call
  // emitted inside the branch keeps the `.filter()` / `.toSorted()` chain
  // and tracks signals read by the predicate / comparator (#1434).
  filterPredicate?: {
    param: string
    raw: string
  }
  sortComparator?: {
    paramA: string
    paramB: string
    raw: string
  }
  chainOrder?: 'filter-sort' | 'sort-filter'
  // Per-item bindings (events / reactiveAttrs / reactiveTexts / refs / conditionals)
  // now live on `LoopCore.bindings` — see issue #1244 §B.
}

/**
 * All reactive entities collected from one branch of a reactive conditional
 * — events, refs, child components, text effects, nested loops, and nested
 * conditionals. Replaces the six parallel `whenTrueXxx` / `whenFalseXxx`
 * field pairs that used to live directly on `ConditionalElement` and
 * `ConditionalElement` (pre-Phase 3 shape; `ClientOnlyConditional` was a
 * structurally-identical sibling type, now replaced by `ConditionalElement`).
 */
export interface BranchSummary {
  events: ConditionalBranchEvent[]
  refs: ConditionalBranchRef[]
  childComponents: ConditionalBranchChildComponent[]
  textEffects: ConditionalBranchTextEffect[]
  /**
   * Reactive attribute bindings on the branch's root element or descendants.
   * Emitted inside `insert()` bindEvents so they re-attach when `insert()`
   * swaps in a fresh element on the rising edge of the condition (#1071).
   */
  reactiveAttrs: ConditionalBranchReactiveAttr[]
  loops: BranchLoop[]
  conditionals: ConditionalElement[]
}

export interface ConditionalElement {
  slotId: string
  /**
   * `/* @client *\/` conditional: the server renders only its marker pair, so
   * no arm has a server element to adopt and each arm's template is wrapped in
   * the same marker pair (#3921).
   */
  clientOnly?: boolean
  condition: string
  whenTrueHtml: string
  whenFalseHtml: string
  whenTrue: BranchSummary
  whenFalse: BranchSummary
}

/**
 * Nested conditional info extracted from a branch.
 * Emitted as insert() inside the parent's bindEvents (not top-level)
 * so that the inner conditional is set up when the parent branch activates.
 */
export type ConditionalBranchConditional = ConditionalElement

export interface NestedLoop extends LoopCore {
  kind: 'nested'
  depth: number    // 1 for first nesting level, 2 for second, etc.
  /**
   * Index parameter of the inner `.map()` callback (e.g. `i` from
   * `.map((item, i) => ...)`), or `null` when the callback doesn't declare
   * one. Mirrors `TopLevelLoop.index` / `BranchLoop.index` — added by #2218
   * so a nested loop's `key`/reactive-text/reactive-attr/template/event/ref
   * expressions that reference the index can be bound instead of throwing
   * `ReferenceError` at runtime. The renderItem body only receives the
   * index as a synthetic `__innerIdx<uid>` positional param (to avoid
   * cross-depth name collisions), so emitters must alias it under this
   * name when referenced — see `nestedLoopReferencesIndex` in `shared.ts`.
   */
  index: string | null
  containerSlotId: string | null // Slot ID of the parent element containing the loop (for hydration)
  /** HTML template for a single inner loop item (for mapArray CSR rendering) */
  template?: string
  /**
   * Raw JS of pre-return statements in the inner `.map()` callback's block
   * body. The reactive emitter re-emits this (with loop-param references
   * rewritten to signal-accessor form) at the top of the `mapArray`
   * `renderItem` callback so locals referenced by the cloned-template IIFE
   * (and any subsequent reads) are in scope (#1052).
   */
  preamble?: MapCallbackPreamble
  /** Child components inside inner loop items (for initChild/createComponent) */
  childComponents?: import('../types.ts').IRLoopChildComponent[]
  /**
   * Slot ids of the components in this loop's own row, deeper loops'
   * excluded. Read through `isComponentOfInnerLoop`.
   */
  componentSlotIds?: ReadonlySet<string | null>
  /** True when this loop is inside a conditional branch (handled by insert() bindEvents instead) */
  insideConditional?: boolean
  /** Offset of this loop's items past its preceding container siblings (#1693). */
  offset?: LoopOffset
  /**
   * The inner `.map()`'s `.filter()` / `.toSorted()` chain (#3694), so a
   * reactive inner `mapArray` reconciles the rows the template rendered
   * rather than the base array's.
   */
  filterPredicate?: { param: string; raw: string }
  sortComparator?: { paramA: string; paramB: string; raw: string }
  chainOrder?: 'filter-sort' | 'sort-filter'
  // Per-item bindings (events / reactiveAttrs / reactiveTexts / refs / conditionals)
  // now live on `LoopCore.bindings` — see issue #1244 §B.
}

export interface LoopChildEvent {
  eventName: string // 'click', 'submit', etc.
  childSlotId: string // bf slot ID of the element with the event
  handler: JsSourceText // Handler expression (may reference loop param)
  /** Nesting info for events inside nested inner loops. Empty = direct child. */
  nestedLoops: NestedLoop[]
  /** DOM nesting depth (0 = loop body root). Deepest-first sorting for event delegation (#774). */
  domDepth: number
  /**
   * For a parent-owned (`^sN`) element forwarded as the `children` of a
   * component nested BELOW the row root (#3695): those components' slot
   * ids, outermost first. The per-row lookup crosses into their scopes only
   * (see `ConditionalBranchReactiveAttr.receiverSlotIds`, #3324). Absent
   * when no such component encloses the element.
   */
  receiverSlotIds?: readonly string[]
}

export interface LoopChildReactiveAttr extends AttrMeta {
  childSlotId: string // bf slot ID of the element with reactive attr
  attrName: string // 'className', 'disabled', etc.
  expression: string // Expression that reads signals
  /**
   * The expression reads a `.map()` callback preamble local (#2447
   * follow-up), so it is reactive by way of whatever the preamble read — the
   * classifier cannot see through the declaration, and the local is not in
   * scope in the update body until the preamble is re-run there.
   *
   * Two consequences, both handled by the emitter rather than here: the row
   * effect runs `mapPreambleWrapped` BEFORE the attr writes, and the lazy row
   * graph refuses the loop (`lazyRowEligibility`'s `readsPreamble` gate), so
   * such a row keeps the eager per-row effect.
   */
  readsPreamble?: boolean
}

export interface LoopChildReactiveText {
  slotId: string // bf comment marker slot ID (e.g., 's7' → <!--bf:s7-->)
  expression: string // Expression that reads signals
  insideConditional?: boolean // true if text node is inside a conditional branch (insert() may replace it)
  /**
   * Pre-computed free identifiers referenced by `expression` (#1267).
   * For expressions produced via `expandConstantForReactivity`, this is the
   * union of the original AST node's free identifiers and the substituted
   * constants' own `freeIdentifiers`.
   */
  freeIdentifiers?: ReadonlySet<string>
  /** A read of the component's own prop (`IRExpression.loopRowPropRead`): claimed and written as markup (`RowTextSlot`). */
  markup?: true
}

/**
 * All reactive entities collected from one branch of a `LoopChildConditional`
 * — child components, inner loops, nested conditionals, and events.
 *
 * Mirrors the top-level `BranchSummary` refactor (#1009): replaces the eight
 * parallel `whenTrueXxx` / `whenFalseXxx` fields that used to live directly
 * on `LoopChildConditional` with a single bundle per branch.
 *
 * Differs from `BranchSummary` by carrying loop-scoped types —
 * `NestedLoop` instead of `BranchLoop`, recursive `LoopChildConditional`
 * instead of `ConditionalElement`, raw component data instead of
 * pre-built `propsExpr` strings — because these structs are consumed
 * inside a loop item's `mapArray` callback, not at the top-level init.
 */
export interface LoopChildBranchSummary {
  /**
   * Raw child components inside the branch (for initChild / createComponent).
   * Unlike `BranchSummary.childComponents` (pre-built `propsExpr`), these
   * carry raw `props` + `children` — `propsExpr` is built by the emitter
   * inside the loop's mapArray callback where the loop param is in scope.
   */
  childComponents: Array<{ name: string; slotId: string | null; props: import('../types.ts').IRProp[]; children: import('../types.ts').IRNode[] }>
  /** Inner loops inside the branch that need mapArray setup. */
  innerLoops?: NestedLoop[]
  /** Nested conditionals inside the branch (recursive — Path A, #830). */
  conditionals?: LoopChildConditional[]
  /** Events on elements inside the branch — attached via insert() bindEvents (#839). */
  events?: ConditionalBranchEvent[]
  /** Refs on elements directly inside the branch — attached via insert() bindEvents, same as `events` above (#3009). Mirrors the top-level `BranchSummary.refs`. */
  refs?: ConditionalBranchRef[]
  /**
   * Reactive attrs on elements directly inside the branch — attached via
   * insert() bindEvents (#2347). Collected loop-param-aware so `u().active`
   * style loop-item accessors classify as reactive; stops at any further
   * nested reactive conditional (which gets its own insert() + arm).
   */
  reactiveAttrs?: LoopChildReactiveAttr[]
  /**
   * Reactive text interpolations on elements directly inside the branch —
   * attached via insert() bindEvents (#2347). Same loop-param-aware /
   * nested-conditional-stopping semantics as `reactiveAttrs`.
   */
  reactiveTexts?: LoopChildReactiveText[]
}

export interface LoopChildConditional {
  slotId: string       // bf-c slot ID for insert() targeting
  /** `/* @client *\/` conditional — see `ConditionalElement.clientOnly` (#3921). */
  clientOnly?: boolean
  condition: string    // Reactive condition expression
  whenTrueHtml: string // HTML template for true branch
  whenFalseHtml: string // HTML template for false branch (usually comment markers)
  whenTrue: LoopChildBranchSummary
  whenFalse: LoopChildBranchSummary
  /**
   * Pre-computed free identifiers referenced by `condition` (#1267).
   * For conditions produced via `expandConstantForReactivity`, this is the
   * union of the original AST node's free identifiers and the substituted
   * constants' own `freeIdentifiers`.
   */
  conditionFreeIdentifiers?: ReadonlySet<string>
  /**
   * `condition` references a `.map()` callback preamble-declared name
   * (#2596, twin of `LoopChildReactiveAttr.readsPreamble` #2447) — the
   * emitter must run the preamble ahead of evaluating the condition getter
   * passed to `insert()`, since the local is not otherwise in scope there.
   * Set whenever the condition mentions ANY preamble-declared name
   * (`preambleNamesOf`), regardless of why the conditional was classified
   * reactive — the scope obligation is the same either way. Whether the
   * conditional is wired reactive AT ALL is the separate, stricter Phase-1
   * question (`IRLoop.preamble.reactiveNames` via
   * `markPreambleConditionalReactivity`, plus the ordinary signal/prop
   * classifiers); `classifyReactivity` can't answer it from the token
   * alone because `expandConstantForReactivity`'s shadow guard leaves a
   * preamble-bound identifier unexpanded on purpose (#2482 Stage 1b).
   */
  readsPreamble?: boolean
  /**
   * A branch of this conditional reads a `.map()` callback preamble local
   * (#3913). The branch's `template()` closure is built when the row is
   * first rendered, so a swap into it would show the local's first-render
   * value; the emitter re-runs the preamble inside `template()` so the
   * swapped-in branch is built from the row's current item and index.
   * Independent of `readsPreamble`, which is about the condition.
   */
  branchesReadPreamble?: boolean
  /**
   * `condition` can change value after first render — it reads a signal,
   * memo, prop, or preamble-derived reactive local, as opposed to reading
   * ONLY the (for a static array, fixed-forever) loop item/index (#2897
   * follow-up). `classifyReactivity`'s `kind` can't answer this: it
   * reports `'loop-param'` for ANY expression referencing a loop-bound
   * name, even one that ALSO reads a signal (`item.x && flag()`) — that
   * precedence is deliberate for its own two `ReactivitySource`-typed
   * callers and must not change. This field is computed independently,
   * at collection time, as `n.reactive || readsPreamble ||
   * needsEffectWrapper(...)` — the same "does it need a patchable slot
   * beyond the row's own item" question, without the loop-param
   * short-circuit.
   *
   * Consumers: a static array's row/inner-loop conditional only needs
   * escalation off the compile-time-bakeable static path when THIS is
   * true — a condition that reads only the item/index never changes for
   * a static array, so the row's branch decision (bare element OR child
   * component) is correctly baked once by SSR and wired once by the
   * static `initChild` pass, exactly as it was before #2897. A dynamic
   * (signal-backed) array's `mapArray`/`insert()` path is unaffected by
   * this field — every loop-param conditional is genuinely per-row
   * reactive there, so `bindings.conditionals` itself is never filtered.
   */
  reactiveBeyondLoopScope: boolean
  /**
   * A branch holds something a row that never changes still needs wired
   * (#3911): a text, attribute, nested condition or nested loop source that
   * reads beyond the loop row, or an event handler or `ref`
   * (`branchNeedsLiveRow`, `loop-scope-reads.ts`). `reactiveBeyondLoopScope`
   * answers for the condition; this answers for the branches, which the
   * static-array path does not bind at all. Read together with it by the
   * same static-array escalation, and by nothing else.
   */
  branchesNeedLiveRow: boolean
}

export interface TopLevelLoop extends LoopCore {
  kind: 'top-level'
  slotId: string
  index: string | null
  template: string
  /**
   * Same render as `template`, but with `index` also wrapped as an accessor
   * (`i()`) — see `BranchLoop.templateIndexed` for why this exists as a
   * second structured render rather than a post-hoc regex pass (#2868).
   */
  templateIndexed?: string
  /**
   * Per-iteration HTML template for static-array loops that need to
   * self-heal on CSR mount (#1247). Unlike `template`, this variant skips
   * the `__bfItem()` / `param()` loop-param accessor wrapping so the
   * destructured `forEach((param, idx) => ...)` body can clone items
   * directly. Populated only when `isStaticArray` is true and the array
   * expression references an init-scope local (i.e. `Object.entries(props.x).filter(...)`)
   * that becomes `[]` in the CSR template substitution.
   */
  staticItemTemplate?: string
  /**
   * Shared once-per-loop skeleton template (perf), built by
   * `buildLoopSkeletonTemplate` when the loop body is a statically-analyzable
   * single-root element tree whose only dynamic parts are text/attribute
   * slots already covered by a loop-child `createEffect`. Present only for
   * dynamic (`mapArray`) top-level loops that pass the safety predicate in
   * `collect-elements.ts`'s `loop` visitor — `undefined` means "fall back to
   * the per-row interpolated `template` above" (conditionals, spread attrs,
   * multi-root bodies, nested components/loops, or any dynamic attr/text not
   * proven covered by an effect).
   */
  skeletonTemplate?: string
  /**
   * Compile-time child-index paths for `skeletonTemplate`'s dynamic slots
   * (perf, #2143), computed by `computeSkeletonSlotPaths` from the same IR
   * tree. `undefined` means "resolve every slot via `qsa`/`$t` at runtime"
   * (skeletonTemplate is still hoisted/cloned — only the runtime lookups on
   * top of the fresh clone become the fallback rather than the path chain).
   */
  skeletonPaths?: SkeletonSlotPaths
  childEventHandlers: string[] // Bare-identifier event handler names (for the reachability graph)
  childComponent?: IRLoopChildComponent // For createComponent-based rendering
  nestedComponents?: IRLoopChildComponent[] // For nested components in loop bodies
  // Per-item bindings (events / reactiveAttrs / reactiveTexts / refs / conditionals)
  // now live on `LoopCore.bindings` — see issue #1244 §B.
  // True when this loop takes the static forEach fast path — the IR's own
  // `isStaticArray` (a static, non-signal array) MINUS a fast-path refusal
  // (#2897): a conditional anywhere in the row tree (this row's own
  // `bindings.conditionals`, or any depth-1 `innerLoops[i].bindings.conditionals`)
  // forces this false even when the IR flag is true, since neither the static
  // forEach bake nor `inner-loop-nested`'s clone-and-wire architecture has any
  // conditional-handling machinery — the row falls through to the plain/
  // composite dynamic path instead, which already wires a conditional's live
  // branch-swap correctly. SSR adapters (e.g. Go template's static-loop
  // baking) read the IR-level `isStaticArray` directly and are unaffected;
  // this field is client-JS routing only.
  isStaticArray: boolean
  useElementReconciliation?: boolean // True: mapArray/mapArrayAnchored + composite rendering (native root with child components)
  /** Inner loop metadata for composite element reconciliation (array, param, key, container) */
  innerLoops?: NestedLoop[]
  /** Offset of this loop's items past its preceding container siblings (#1693). */
  offset?: LoopOffset
  filterPredicate?: {
    param: string
    raw: string  // Original filter predicate expression or block body
  }
  sortComparator?: {
    paramA: string
    paramB: string
    raw: string  // Full comparator body for client JS
  }
  chainOrder?: 'filter-sort' | 'sort-filter'
  preamble?: MapCallbackPreamble
}

/**
 * Discriminated union over every collected loop flavour. Narrow on `kind`
 * to get exhaustive handling — adding a new flavour becomes a typed,
 * compile-time fan-out instead of a silent structural match.
 */
export type CollectedLoop = TopLevelLoop | BranchLoop | NestedLoop

export interface RefElement {
  slotId: string
  callback: string
  /** Mirrors `IRElement.ssrPortalOwnerScope` — see `emitRefCall`. */
  ssrPortalOwner?: boolean
}

export interface ChildInit {
  name: string
  slotId: string | null
  propsExpr: string // e.g., "{ onAdd: handleAdd }"
}

export interface ReactiveAttribute extends AttrMeta {
  slotId: string
  attrName: string
  expression: string
}

export interface ClientOnlyElement {
  slotId: string
  expression: string
  /**
   * Slot unification Step B (`spec/slot-unification.md` §3(b), §5 Step B):
   * copied from `IRExpression.elidedPath` (`client-only-elision.ts`) when
   * the compiler proved this slot's marker pair can be elided. Absent
   * (`undefined`) is always safe — the claim plan falls back to `path: []`
   * / marker-based resolution exactly as before Step B.
   */
  elidedPath?: readonly number[]
}


export interface RestAttrElement {
  slotId: string
  /** The spread source expression (e.g., 'rest', 'props') */
  source: string
  /**
   * Prop SOURCE KEYS already consumed by the component (exclude from
   * applyRestAttrs). For the destructured `...rest` form this is the
   * destructured param names (the JS rest-exclusion set) unioned with any
   * statically-set attr names; applyRestAttrs filters `source[key]` by these
   * so it neither re-binds separately-wired events nor re-emits consumed
   * props under their raw key. See collect-elements.ts for the rationale.
   */
  excludeKeys: string[]
  /** `mayAwaitLoad` of the element: its own handlers are not among the spread keys. */
  alwaysWrite?: boolean
}
