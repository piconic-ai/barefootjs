/**
 * BarefootJS - Reactive Primitives
 *
 * Minimal reactive system for DOM manipulation.
 * Inspired by SolidJS signals.
 */

import { BF_SEAM_NAV_SEARCH, BF_SEAM_PUSH_SEARCH } from '@barefootjs/shared'

/**
 * Phantom brand for compile-time reactivity detection.
 * The compiler checks for the '__reactive' property via TypeChecker
 * to identify reactive expressions.
 *
 * @since 0.1.0
 * @stability beta
 */
export type Reactive<T> = T & { readonly __reactive: true }

/**
 * The `[getter, setter]` tuple `createSignal` returns.
 *
 * @since 0.1.0
 * @stability beta
 */
export type Signal<T> = [
  /** Get current value (registers dependency when called inside effect) */
  Reactive<() => T>,
  /** Update value (accepts value or updater function) */
  (valueOrFn: T | ((prev: T) => T)) => void
]

/**
 * A cleanup callback, as registered with `onCleanup` or returned from an effect.
 *
 * @since 0.1.0
 * @stability beta
 */
export type CleanupFn = () => void
/**
 * An effect body; may return a `CleanupFn`.
 *
 * @since 0.1.0
 * @stability beta
 */
export type EffectFn = () => void | CleanupFn
/**
 * The cached getter `createMemo` returns.
 *
 * @since 0.1.0
 * @stability beta
 */
export type Memo<T> = Reactive<() => T>

// -- Dev-only instrumentation (SR1 / SR8, #1690) ------------------------------
//
// A single, gated sink the reactive choke points call when profiling is on.
// When `profilerSink` is null (the production default) every choke point is a
// single null-check branch with no allocation, and the sink + id params
// dead-code-eliminate from prod builds since they are never set (#1690).
// The sink, its state, and the identity bookkeeping all live in this module
// because `reactive.ts` is published as one physical entry
// (`@barefootjs/client/reactive`); splitting the sink into a sibling file
// would bundle a second copy into this entry and break the live binding.

/**
 * Which kind of subscriber a profiler event is attributed to.
 *
 * Not an authoring API: profiler plumbing, named only by compiler-emitted
 * profile-mode code and `bf debug profile`.
 *
 * @internal
 */
export type SubscriberKind = 'effect' | 'memo' | 'root'

/**
 * Reactive measurement hooks. Every method is a measurement-only notification —
 * implementations MUST NOT mutate reactive state or throw (a throw would change
 * `set()`'s synchronous semantics). Ids are stable handles; `''` means the
 * node was created while profiling was off. The compiler will later emit
 * IR-aligned ids (SR3); until then ids are runtime-assigned counters.
 *
 * Not an authoring API: profiler plumbing, implemented only by
 * `createRecordingSink` and handed to `setProfilerSink` by compiler-emitted
 * profile-mode code and `bf debug profile`.
 *
 * @internal
 */
export interface ProfilerEventSink {
  /** A signal's value changed (post `Object.is` bail). `batched` = inside `batch()`. */
  signalSet(signalId: string, batched: boolean): void
  /** A subscriber began reading a signal (dependency edge added). */
  subscribeAdd(signalId: string, subscriberId: string): void
  /** A subscriber stopped reading a signal (edge removed on re-run / dispose). */
  subscribeRemove(signalId: string, subscriberId: string): void
  /** An effect / memo / root scope was created. */
  effectCreate(subscriberId: string, kind: SubscriberKind): void
  /** An effect/memo body is about to run. */
  effectEnter(subscriberId: string): void
  /** An effect/memo body finished. `durationMs` is wall time. */
  effectExit(subscriberId: string, durationMs: number): void
  /**
   * An effect/memo run produced an output fingerprint (#1690, §4.2.2).
   * `changed` is `true` when the run produced new output (a memo value that
   * differs by `Object.is`, or a DOM write that changed the node) and `false`
   * when it recomputed but produced output identical to its previous run — a
   * *wasted* re-run. Emitted at most once per run, only for runs whose output
   * is fingerprintable (memo recompute / instrumented DOM write); a run that
   * reports no output emits no event and isn't counted as wasted.
   *
   * Optional: it was added after the initial sink contract, so a pre-existing
   * custom sink that omits it stays valid (the call site guards with `?.`). A
   * sink without it simply opts out of the wasted-re-runs analysis.
   */
  effectOutput?(subscriberId: string, changed: boolean): void
  /** An effect / memo / root scope was disposed. */
  effectDispose(subscriberId: string): void
  /** A `batch()` block opened at the given (post-increment) depth. */
  batchBegin(depth: number): void
  /** A batch flush ran `flushed` effects. */
  batchFlush(flushed: number): void
  /**
   * A user interaction (one event handler invocation) began. Compiler-emitted
   * `beginTurn(...)` wraps the handler body so subsequent events in this turn
   * are attributed to `handlerId`. `loc` is the optional source location.
   */
  turnBegin(handlerId: string, loc?: string): void
  /** The current turn ended (handler returned). */
  turnEnd(): void
}

/**
 * A signal's subscriber set, tagged with the signal's id for edge-removal
 * events. `__bfSnapshot` is an iteration cache for `notify()` (perf): a
 * stable subscriber graph (the common case — see `runEffect`'s dependency
 * sweep) never mutates this Set between writes, so the same array can be
 * reused instead of walking the Set's iterator on every write.
 * `undefined`/`null` means "no valid cache, rebuild on next write"; every
 * call site that adds or removes a member sets it back to `null`.
 *
 * `__bfMemo` is set only on a memo's private value signal and points back at
 * the memo node that writes it. It is how the propagation walk crosses a memo
 * (a write marks the memo, the memo's observers are marked CHECK through this
 * set) and how `updateIfNecessary` finds which of a node's sources are memos
 * that may need recomputing first.
 */
type SubscriberSet = Set<EffectContext> & {
  __bfSignalId?: string
  __bfSnapshot?: EffectContext[] | null
  __bfMemo?: EffectContext
}

let profilerSink: ProfilerEventSink | null = null
let signalSeq = 0
let subscriberSeq = 0

/**
 * Install (or clear) the dev-only reactive measurement sink. Pass `null` to
 * disable. Calling this before a scenario runs lets `bf debug profile` collect
 * the event stream; production code never calls it, so the sink stays null and
 * the choke points stay free (dev-only instrumentation, #1690).
 *
 * Not an authoring API: profiler plumbing, called only by compiler-emitted
 * profile-mode code and `bf debug profile`.
 *
 * @internal
 */
export function setProfilerSink(sink: ProfilerEventSink | null): void {
  profilerSink = sink
}

/**
 * Mark the start of a user-interaction turn (#1690, SR3). Compiler-emitted in
 * profile mode at every event-handler boundary as
 * `beginTurn(handlerId, loc); try { … } finally { endTurn() }`. Measurement
 * only — it does not change `set()`'s synchronous semantics; it just stamps a
 * turn onto the events emitted between begin and end. No-op when profiling is
 * off.
 *
 * Not an authoring API: emitted by the compiler at every event-handler
 * boundary in profile mode.
 *
 * @internal
 */
export function beginTurn(handlerId: string, loc?: string): void {
  if (profilerSink) profilerSink.turnBegin(handlerId, loc)
}

/**
 * Mark the end of the current interaction turn (#1690, SR3).
 *
 * Not an authoring API: emitted by the compiler at every event-handler
 * boundary in profile mode.
 *
 * @internal
 */
export function endTurn(): void {
  if (profilerSink) profilerSink.turnEnd()
}

/**
 * Report the current run's output fingerprint (#1690, §4.2.2). Called from the
 * places that produce an effect's observable output — a memo recompute (the
 * written value's `Object.is` identity) and instrumented DOM writes (whether the
 * node actually changed). Accumulated onto the running effect (`Owner`) and
 * flushed as one `effectOutput` event at run exit, so several writes in one run
 * collapse to a single "did this run change anything" verdict.
 *
 * No-op when profiling is off or called outside a run — the wasted-re-runs
 * analysis is the only consumer and it lives behind the dev-only sink (SR8).
 *
 * @since 0.11.0
 * @internal
 */
export function __bfReportOutput(changed: boolean): void {
  if (!profilerSink || !Owner) return
  Owner.outputReported = true
  if (changed) Owner.outputChanged = true
}

type EffectContext = {
  fn: EffectFn
  cleanup: CleanupFn | null
  // Signals read by the most recently completed run, mapped to the `gen`
  // stamp they were (re)confirmed at. A re-run that reads the SAME signal
  // again just refreshes its stamp in `get()` (no Set.delete/add on the
  // signal's subscriber Set); one that stops reading a signal leaves that
  // entry stamped with a stale `gen`, which the end-of-run sweep in
  // `runEffect` detects and removes (perf: this is what makes a stable
  // dependency graph — the overwhelmingly common case — free of the
  // unsubscribe/resubscribe churn a naive clear-and-rebuild pays on every
  // single run, while keeping dynamic dependency tracking exact).
  dependencies: Map<SubscriberSet, number>
  // Monotonic per-effect run counter, bumped once per run. Stamped onto
  // `dependencies` entries in `get()`; compared against by the end-of-run
  // sweep to find entries the run didn't touch, and by `notify()` to tell
  // whether a RUNNING node has already read a source in its current run.
  // Never compared across effects.
  gen: number
  owner: EffectContext | null   // Parent scope for hierarchical disposal
  // Owned child effects/roots. A `Set` (not an array) so a single child's
  // detach in `disposeEffect` is O(1) — `mapArray` disposes large sibling
  // groups one scope at a time (list clear/replace), and an array would need
  // an `indexOf` scan per removal, making that O(n²) in the sibling count
  // (bulk-disposal perf). Insertion order is preserved (Set iterates in
  // insertion order), so cascade disposal in `disposeSubtree` still walks
  // children in the same order they were created. Lazily allocated — most
  // effects never gain a child (leaf effects/memos), so `null` until the
  // first `owner.children.add(...)` avoids a per-effect Set allocation on
  // the common path (perf).
  children: Set<EffectContext> | null
  disposed: boolean
  // Propagation colour (see "Propagation" below): CLEAN = up to date,
  // CHECK = some memo it reads may have changed, DIRTY = a source it read
  // definitely changed. Every non-CLEAN node sits in `Queue`.
  state: NodeState
  running: boolean              // True while this node's body (or cleanup) is executing
  // Circular-dependency guard: runs of this node from the flush queue in the
  // flush numbered `epoch`. Reset lazily when a new flush first runs the node.
  runCount: number
  epoch: number
  // Set on a memo node only: the subscriber set of the private signal it
  // writes, i.e. the memo's observers (the inverse of `SubscriberSet.__bfMemo`).
  memoSubs: SubscriberSet | null
  id: string                    // Dev instrumentation id ('' when profiling is off)
  kind: SubscriberKind          // effect | memo | root
  // Per-run output fingerprint accumulator (SR1, §4.2.2). Reset at the start of
  // every run; set by `__bfReportOutput` (memo recompute / DOM write) during the
  // body; flushed as one `effectOutput` event at exit. Dev-only — untouched when
  // profiling is off.
  outputReported: boolean
  outputChanged: boolean
}

let Owner: EffectContext | null = null
let Listener: EffectContext | null = null
const MAX_EFFECT_RUNS = 100

/**
 * Register `child` under `owner`, lazily allocating `owner.children` on the
 * first registration (perf: most effects never gain a child, so this keeps
 * the common leaf-effect path allocation-free).
 */
function registerChild(owner: EffectContext, child: EffectContext): void {
  if (!owner.children) owner.children = new Set()
  owner.children.add(child)
}

// -- Propagation ----------------------------------------------------------------
//
// A write is propagated in two phases (push-then-pull colouring, the scheme
// Reactively and Solid 1.x use):
//
//   1. Push (`notify` / `mark`): the written signal's subscribers are marked
//      DIRTY; for every marked memo, its observers are marked CHECK,
//      transitively. Marking runs no user code — it only colours nodes and
//      appends each newly non-CLEAN node to `Queue`.
//   2. Pull (`flush` → `updateIfNecessary`): queued nodes are processed in
//      order. A CHECK node first brings its memo sources up to date; if none
//      of them produced a new value it is still CHECK and is marked CLEAN
//      without running. A DIRTY node runs. A memo read (`createMemo`'s getter)
//      that finds its memo not CLEAN pulls it the same way before returning.
//
// So an effect behind a diamond (`a` → memos `b`, `c` → effect) runs once per
// write, and whichever memo it reads first, the other is recomputed before it
// is returned — no run ever observes a half-updated memo pair.
//
// Memos stay eager: they are queued like effects, so a memo recomputes on
// every change of its inputs even when nothing reads it.
//
// A flush starts when a write happens outside `batch()` and outside any
// flush, when the outermost `batch()` ends, or around the first run of an
// effect created outside both. Writes made while a flush is running (from an
// effect body, a cleanup, or a `batch()` nested inside an effect) join that
// flush: the nodes they mark run after the current node returns, never
// re-entrantly inside it.

type NodeState = 0 | 1 | 2
const CLEAN = 0
const CHECK = 1
const DIRTY = 2

let BatchDepth = 0
let Flushing = false
// Bumped once per flush; compared with `EffectContext.epoch` to reset the
// per-node run counter the first time a flush runs a node.
let Epoch = 0
// Every node that left CLEAN since the current flush (or batch) began, in
// marking order. A node is appended once per CLEAN → non-CLEAN transition,
// so it can appear twice (it was pulled early by a memo read, went CLEAN,
// then got marked again); the second visit sees it CLEAN and skips it.
const Queue: EffectContext[] = []
// The subscriber set of the most recently created signal — read by
// `createMemo` immediately after it creates its private value signal.
let LastSignalSubs: SubscriberSet | null = null

/**
 * Mark every subscriber of `subs` with at least `state`. Skips a subscriber
 * that is RUNNING and has not read `subs` yet in its current run: it will
 * read the new value when it gets there, so re-running it would be wasted
 * work (the case of an effect writing a signal before reading it).
 */
function notify(subs: SubscriberSet, state: NodeState): void {
  let snapshot = subs.__bfSnapshot
  if (!snapshot) snapshot = subs.__bfSnapshot = [...subs]
  for (let i = 0; i < snapshot.length; i++) {
    const sub = snapshot[i]!
    if (sub.running && sub.dependencies.get(subs) !== sub.gen) continue
    if (sub.state < state) mark(sub, state)
  }
}

function mark(node: EffectContext, state: NodeState): void {
  const wasClean = node.state === CLEAN
  node.state = state
  if (wasClean) {
    Queue.push(node)
    // A memo that may change makes its observers possibly stale too.
    if (node.memoSubs) notify(node.memoSubs, CHECK)
  }
}

/**
 * Bring `node` up to date: pull its memo sources first, then run it only if
 * one of them (or a plain signal it read) actually changed.
 *
 * `queued` is set only by `flush` for a node it takes off `Queue`: those runs
 * are what a cycle repeats, so only they count against `MAX_EFFECT_RUNS`. A
 * pull from a memo read is bounded by the reads of the run that made it — an
 * effect that writes a signal and reads a memo of it in a loop pulls that memo
 * once per iteration without being a cycle.
 */
function updateIfNecessary(node: EffectContext, queued = false): void {
  if (node.state === CHECK) {
    for (const dep of node.dependencies.keys()) {
      const source = dep.__bfMemo
      if (source && source.state !== CLEAN && !source.running) {
        updateIfNecessary(source)
        // The source produced a new value, and its write marked us DIRTY
        // (the cast undoes TS's narrowing: `updateIfNecessary` mutated it).
        if ((node.state as NodeState) === DIRTY) break
      }
    }
  }
  if (node.state !== DIRTY) {
    node.state = CLEAN
    return
  }
  if (queued) {
    if (node.epoch !== Epoch) {
      node.epoch = Epoch
      node.runCount = 0
    }
    if (++node.runCount > MAX_EFFECT_RUNS) {
      node.state = CLEAN
      throw new Error(
        `Circular dependency detected: effect ran more than ${MAX_EFFECT_RUNS} times in one update.`,
      )
    }
  }
  runEffect(node)
}

/**
 * Distinct nodes still pending in `Queue`. A node pulled clean by a read and
 * re-marked appears twice, and a pulled one that stayed clean not at all.
 */
function pendingCount(): number {
  const pending = new Set<EffectContext>()
  for (const node of Queue) if (node.state !== CLEAN) pending.add(node)
  return pending.size
}

/**
 * Process `Queue` until it is empty, including nodes appended while it runs.
 * A node that throws does not stop the others — every queued node is still
 * brought up to date, so the graph stays consistent — and the first error is
 * rethrown once the queue is drained, to whoever wrote; later ones are logged.
 *
 * A throw from a memo pulled during a CHECK leaves the observer non-CLEAN, and
 * `mark` only enqueues a CLEAN node, so it would never run again. Every
 * non-CLEAN node is in `Queue`, so resetting the whole queue before clearing it
 * keeps each one reachable by the next write.
 */
function flush(): void {
  Flushing = true
  Epoch++
  let failed = false
  let error: unknown
  for (let i = 0; i < Queue.length; i++) {
    try {
      updateIfNecessary(Queue[i]!, true)
    } catch (err) {
      if (failed) console.error('[BarefootJS] additional error during update:', err)
      else {
        failed = true
        error = err
      }
    }
  }
  for (let i = 0; i < Queue.length; i++) Queue[i]!.state = CLEAN
  Queue.length = 0
  Flushing = false
  if (failed) throw error
}

/**
 * Run a freshly created node for the first time. Outside any flush or batch
 * the run gets its own flush, so writes it makes propagate once it returns;
 * inside one it runs inline and its writes join the enclosing flush/batch.
 */
function runInitial(node: EffectContext): void {
  if (Flushing || BatchDepth > 0) {
    runEffect(node)
  } else {
    mark(node, DIRTY)
    flush()
  }
}

function newNode(fn: EffectFn, id: string, kind: SubscriberKind): EffectContext {
  const node: EffectContext = {
    fn,
    cleanup: null,
    dependencies: new Map(),
    gen: 0,
    owner: Owner,
    children: null,
    disposed: false,
    state: CLEAN,
    running: false,
    runCount: 0,
    epoch: 0,
    memoSubs: null,
    id,
    kind,
    outputReported: false,
    outputChanged: false,
  }
  if (profilerSink) profilerSink.effectCreate(id, kind)
  // Register with parent owner for hierarchical disposal
  if (Owner) registerChild(Owner, node)
  return node
}

/**
 * Create a reactive value
 *
 * @param initialValue - Initial value. When omitted, the signal starts as
 *   `undefined` and its type is widened to `T | undefined`.
 * @returns [getter, setter] tuple
 *
 * @example
 * const [count, setCount] = createSignal(0)
 * count()              // 0
 * setCount(5)          // Update to 5
 * setCount(n => n + 1) // Update with function (becomes 6)
 *
 * const [user, setUser] = createSignal<User>()
 * user()               // undefined — typed `User | undefined`
 *
 * @since 0.1.0
 * @stability beta
 */
export function createSignal<T>(): Signal<T | undefined>
export function createSignal<T>(initialValue: T, __bfId?: string): Signal<T>
export function createSignal<T>(initialValue?: T, __bfId?: string): Signal<T> {
  // Omitted, `initialValue` is `undefined`, which the zero-arg overload's
  // `T | undefined` already accounts for.
  let value = initialValue as T
  const subscribers: SubscriberSet = new Set<EffectContext>()
  // Tag the subscriber set so edge-removal events (which only see the set) can
  // name the signal. Resolved once per creation; '' when profiling is off.
  const id = __bfId ?? (profilerSink ? `s${++signalSeq}` : '')
  subscribers.__bfSignalId = id
  // Handed to `createMemo`, which links its private value signal's set to
  // the memo node right after creating it (see `SubscriberSet.__bfMemo`).
  LastSignalSubs = subscribers

  const get = () => {
    if (Listener) {
      if (profilerSink) {
        // Exact historical event contract: unconditionally (re)add and fire
        // `subscribeAdd` for every read call, even a signal read twice
        // within the same run body — profiler consumers must see the same
        // stream regardless of the perf path below (dev-only instrumentation,
        // its cost doesn't matter). See profiler-instrumentation.test.ts.
        // Always invalidates `__bfSnapshot`, even on a redundant re-add of an
        // already-present member — cheap here (profiling is already off the
        // fast path) and correctness-critical: a real new member (e.g. this
        // signal previously had zero subscribers, cached an empty snapshot,
        // and gains its first one here) must not leave a stale empty cache
        // behind for `set()` to reuse.
        subscribers.add(Listener)
        subscribers.__bfSnapshot = null
        Listener.dependencies.set(subscribers, Listener.gen)
        profilerSink.subscribeAdd(id, Listener.id)
      } else if (!Listener.dependencies.has(subscribers)) {
        // New dependency for this effect (first time it's read this signal,
        // or it stopped and started again) — the only case that needs to
        // touch the signal's subscriber Set. An already-tracked dependency
        // (the common case) just gets its stamp refreshed below.
        subscribers.add(Listener)
        subscribers.__bfSnapshot = null
        Listener.dependencies.set(subscribers, Listener.gen)
      } else {
        Listener.dependencies.set(subscribers, Listener.gen)
      }
    }
    return value
  }

  const set = (valueOrFn: T | ((prev: T) => T)) => {
    const newValue = typeof valueOrFn === 'function'
      ? (valueOrFn as (prev: T) => T)(value)
      : valueOrFn

    if (Object.is(value, newValue)) {
      return
    }

    value = newValue

    if (profilerSink) profilerSink.signalSet(id, BatchDepth > 0)

    if (subscribers.size === 0) return

    // Marking runs no user code, so the set of nodes THIS write affects is
    // fixed before any of them runs: a subscriber added or disposed while
    // the flush below is running cannot change it (pinned in
    // dispatch-snapshot.test.ts).
    notify(subscribers, DIRTY)
    if (BatchDepth === 0 && !Flushing && Queue.length > 0) flush()
  }

  return [get, set] as Signal<T>
}

/**
 * Side effect that runs automatically when signals change
 *
 * @param fn - Effect function (can return a cleanup function)
 *
 * @example
 * const [count, setCount] = createSignal(0)
 * createEffect(() => {
 *   console.log("count changed:", count())
 * })
 * setCount(1)  // Logs "count changed: 1"
 *
 * @since 0.1.0
 * @stability beta
 */
export function createEffect(fn: EffectFn, __bfId?: string, __bfKind: SubscriberKind = 'effect'): void {
  // Nested effects are allowed: `runEffect` saves/restores Owner/Listener, so a
  // nested effect tracks its own dependencies. This enables synchronous
  // component initialization inside loop reconcilers (mapArray/
  // mapArrayAnchored) — a nested effect's FIRST run is always inline.
  runInitial(newNode(fn, __bfId ?? (profilerSink ? `e${++subscriberSeq}` : ''), __bfKind))
}

function runEffect(effect: EffectContext): void {
  // CLEAN from the start of the run: a write made during it that this node
  // has already read marks it again, so it runs once more afterwards.
  effect.state = CLEAN
  if (effect.disposed) return

  // `effectEnter` is emitted *before* cleanup so the whole run — cleanup
  // included — is bracketed by enter/exit. A `set()` performed inside a cleanup
  // is then recorded at effect-stack depth > 0 (a cascade write) rather than
  // depth 0 (a direct handler write), which keeps the batch advisor's write
  // gate sound (#1865). Dev-only: in production `profilerSink` is null and this
  // is a no-op, so the run is byte-identical to the un-instrumented path.
  if (profilerSink) profilerSink.effectEnter(effect.id)

  const prevOwner = Owner
  const prevListener = Listener
  // Bumped before the cleanup: every stamp is now stale, so a write made by
  // the cleanup does not mark this node again (`notify`'s running check) —
  // the body is about to run and will read the new value anyway.
  effect.gen++
  effect.running = true
  let start = 0
  let bodyRan = false

  try {
    if (effect.cleanup) {
      effect.cleanup()
      effect.cleanup = null
    }

    if (profilerSink) {
      // Dev-instrumented path only: reproduce the exact pre-optimization event
      // contract by dropping every dependency up front, so `get()` re-adds (and
      // re-fires `subscribeAdd` for) everything the run reads — including a
      // signal read twice in one body. Profiling is dev-only and its cost
      // doesn't matter; what matters is that turning it on never changes the
      // event stream a consumer sees. The perf path below (no profiler) uses
      // the cheaper end-of-run sweep instead.
      for (const dep of effect.dependencies.keys()) {
        dep.delete(effect)
        // Membership changed — a dep this run doesn't re-read would otherwise
        // leave a stale cached dispatch snapshot that still contains this
        // effect (re-reads re-add via `get()`, which re-invalidates anyway).
        dep.__bfSnapshot = null
        profilerSink.subscribeRemove(dep.__bfSignalId ?? '', effect.id)
      }
      effect.dependencies.clear()
    }

    Owner = effect
    Listener = effect

    // Fresh output fingerprint for this run (§4.2.2); `__bfReportOutput` fills it.
    effect.outputReported = false
    effect.outputChanged = false

    // `start` is taken here (after cleanup) so the reported duration measures
    // the effect body only, unchanged by moving `effectEnter` above.
    if (profilerSink) start = performance.now()

    bodyRan = true
    const result = effect.fn()
    if (typeof result === 'function') {
      effect.cleanup = result
    }
  } finally {
    Owner = prevOwner
    Listener = prevListener
    effect.running = false

    // Only after the body ran: a cleanup that threw left every stamp stale,
    // and sweeping then would unsubscribe the node from everything.
    if (!profilerSink && bodyRan) {
      // Sweep: a dependency whose stamp isn't the current `effect.gen`
      // wasn't (re)read by this run of the effect's body, so it must be
      // dropped — this is what keeps dynamic dependency tracking exact (an
      // effect that stops reading a signal stops depending on it). A
      // dependency that IS still read every run (the overwhelmingly common
      // case: most effects' read set never changes) never reaches this
      // branch at all — `get()` above just refreshed its stamp, no
      // Set.delete/add round trip on the signal's subscriber Set.
      for (const [dep, gen] of effect.dependencies) {
        if (gen !== effect.gen) {
          effect.dependencies.delete(dep)
          dep.delete(effect)
          dep.__bfSnapshot = null
        }
      }
    }

    if (profilerSink) {
      // A cleanup that threw: no body ran, so there is no body time.
      profilerSink.effectExit(effect.id, bodyRan ? performance.now() - start : 0)
      if (effect.outputReported) profilerSink.effectOutput?.(effect.id, effect.outputChanged)
    }
  }
}

/**
 * Dispose an effect and its entire owned subtree, without touching the
 * parent's `children` list. Internal to `disposeEffect` — every recursive
 * step uses this path so cascade disposal can never mutate a list it's
 * currently iterating over.
 */
function disposeSubtree(effect: EffectContext): void {
  if (effect.disposed) return
  effect.disposed = true

  if (effect.children) {
    for (const child of effect.children) {
      disposeSubtree(child)
    }
    effect.children.clear()
  }

  if (effect.cleanup) {
    effect.cleanup()
    effect.cleanup = null
  }

  for (const dep of effect.dependencies.keys()) {
    dep.delete(effect)
    dep.__bfSnapshot = null
    if (profilerSink) profilerSink.subscribeRemove(dep.__bfSignalId ?? '', effect.id)
  }
  effect.dependencies.clear()

  if (profilerSink) profilerSink.effectDispose(effect.id)

  effect.owner = null
}

/**
 * Public dispose entry point: detach `effect` from its parent's `children`
 * set, then dispose the subtree rooted at `effect`. The detach step lives
 * only here so the recursion (which doesn't need it — the parent clears
 * the whole set itself via `children.clear()`) cannot mutate the set
 * it is iterating. The mutate-during-iterate shape was the root cause of
 * #1366; separating the two responsibilities makes it structurally
 * unreachable.
 *
 * `Set.delete` is O(1), so detaching one child from a parent that owns many
 * siblings (e.g. `mapArray` disposing a cleared/replaced keyed list one
 * `createRoot` scope at a time) no longer costs an `indexOf` scan over the
 * remaining siblings — that scan was O(n) per disposal, O(n²) for the batch.
 */
function disposeEffect(effect: EffectContext): void {
  if (effect.disposed) return

  if (effect.owner) {
    effect.owner.children?.delete(effect)
  }

  disposeSubtree(effect)
}

/**
 * Whether a reactive owner is currently active (`Owner !== null`).
 *
 * Internal to the runtime — not an authoring API. `evalTemplateFn`
 * (`runtime/template.ts`, #3235) uses this to decide whether a `template()`
 * call needs its own throwaway root: with no ambient owner (the literal
 * top-level `render()` entry point) anything the call registers has nothing
 * to release it, so it needs one; with a real owner already active (e.g. a
 * `.map()` row's per-item root, or a component's own `init()` root), that
 * owner already outlives the call, and giving it a SEPARATE throwaway root
 * instead would incorrectly dispose a nested live-child mount's `init()`
 * effects the instant the call returns (#3254 review finding — a
 * `renderNode`-style callback whose branch template synchronously mounts a
 * real, persisted child via `materializeComponent`/`initFn`, not merely
 * previewing markup).
 *
 * @internal
 */
export function hasOwner(): boolean {
  return Owner !== null
}

/**
 * Create an isolated reactive scope with explicit disposal.
 * All effects/memos created inside run within this root and are
 * disposed together when the returned dispose function is called.
 *
 * Used internally by mapArray for per-item reactive scopes.
 *
 * Alpha rather than beta: no authored call site outside the runtime itself
 * (`mapArray` builds the per-row scopes), and no documented pattern.
 *
 * @example
 * ```ts
 * const dispose = createRoot((dispose) => {
 *   createEffect(() => console.log(count()))
 *   return dispose
 * })
 *
 * dispose()  // tears down every effect and memo created inside the scope
 * ```
 *
 * @since 0.1.0
 * @stability alpha
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const root = newNode(() => {}, profilerSink ? `r${++subscriberSeq}` : '', 'root')

  const prevOwner = Owner
  const prevListener = Listener
  Owner = root
  Listener = null  // Isolate: signal reads inside root don't track in parent effect

  try {
    return fn(() => disposeEffect(root))
  } finally {
    Owner = prevOwner
    Listener = prevListener
  }
}

/**
 * `createRoot` whose root can later be **detached** from the owner it was
 * created under, so the owner's disposal no longer reaches it. The root then
 * lives until its own `dispose` runs. `ownedBy` answers whether one of the
 * given roots (`__bfCurrentOwner()` handles) owns this root, directly or
 * through its owner chain.
 *
 * Not an authoring API: the runtime uses it for a `data-bf-permanent` child
 * scope, whose live node a router can move out of its parent's subtree
 * before disposing that parent.
 *
 * @internal
 */
export function __bfDetachableRoot<T>(
  fn: (dispose: () => void, detach: () => void, ownedBy: (owners: ReadonlySet<object>) => boolean) => T,
): T {
  return createRoot((dispose) => {
    const root = Owner!
    const detach = (): void => {
      if (root.disposed || !root.owner) return
      root.owner.children?.delete(root)
      root.owner = null
    }
    const ownedBy = (owners: ReadonlySet<object>): boolean => {
      for (let node = root.owner; node; node = node.owner) if (owners.has(node)) return true
      return false
    }
    return fn(dispose, detach, ownedBy)
  })
}

/**
 * The current reactive owner, as an opaque handle for `__bfDetachableRoot`'s
 * `ownedBy`. Read it inside a `createRoot` to name that root.
 *
 * @internal
 */
export function __bfCurrentOwner(): object | null {
  return Owner
}

/**
 * Create an effect that can be explicitly disposed (unsubscribed from all signals).
 * Used for effects inside conditional branches that need cleanup on branch switch.
 *
 * Not an authoring API: emitted by the compiler
 * (`packages/jsx/src/ir-to-client-js`) for branch-scoped effects.
 *
 * @returns A dispose function that stops the effect and removes it from all signal dependencies.
 *
 * @example
 * ```ts
 * const dispose = createDisposableEffect(() => {
 *   document.title = `${count()} items`
 * })
 *
 * dispose()  // stops re-running and unsubscribes from count
 * ```
 *
 * @internal
 */
export function createDisposableEffect(fn: EffectFn, __bfId?: string): () => void {
  let disposed = false

  const effect = newNode(
    () => {
      if (disposed) return  // Prevent re-activation after disposal
      return fn()
    },
    __bfId ?? (profilerSink ? `e${++subscriberSeq}` : ''),
    'effect',
  )

  runInitial(effect)

  return () => {
    disposeEffect(effect)
  }
}

/**
 * Register cleanup function for effects
 *
 * @param fn - Cleanup function
 *
 * @example
 * createEffect(() => {
 *   const timer = setInterval(() => console.log('tick'), 1000)
 *   onCleanup(() => clearInterval(timer))
 * })
 *
 * @since 0.1.0
 * @stability beta
 */
export function onCleanup(fn: CleanupFn): void {
  if (Owner) {
    const effect = Owner
    const prevCleanup = effect.cleanup
    effect.cleanup = () => {
      if (prevCleanup) prevCleanup()
      fn()
    }
  }
}

/**
 * Run a function without tracking signal dependencies
 *
 * @param fn - Function to run without tracking
 * @returns The return value of fn
 *
 * @example
 * createEffect(() => {
 *   const value = untrack(() => someSignal()) // won't re-run when someSignal changes
 *   console.log(value)
 * })
 *
 * @since 0.1.0
 * @stability beta
 */
export function untrack<T>(fn: () => T): T {
  const prevListener = Listener
  Listener = null
  try {
    return fn()
  } finally {
    Listener = prevListener
  }
}

/**
 * Batch multiple signal updates and propagate once
 *
 * Collects all signal writes inside `fn`, then flushes
 * dependent effects after `fn` returns. Duplicate effects
 * are deduplicated, so a deep memo chain only propagates once
 * regardless of how many times the source signal was written.
 *
 * Batches can be nested — effects flush when the outermost batch ends.
 * A `batch()` inside an effect body adds its writes to the flush that is
 * already running; they propagate after that effect returns.
 *
 * @param fn - Function containing signal writes to batch
 * @returns The return value of fn
 *
 * @example
 * const [a, setA] = createSignal(0)
 * const [b, setB] = createSignal(0)
 * batch(() => {
 *   setA(1)  // queued
 *   setB(2)  // queued
 * })
 * // effects run once here, not twice
 *
 * @since 0.1.0
 * @stability beta
 */
export function batch<T>(fn: () => T): T {
  BatchDepth++
  if (profilerSink) profilerSink.batchBegin(BatchDepth)
  try {
    return fn()
  } finally {
    BatchDepth--
    // Inside a running flush (a `batch()` in an effect body) the writes have
    // already joined that flush's queue; it processes them once the current
    // node returns.
    if (BatchDepth === 0 && !Flushing && Queue.length > 0) {
      if (profilerSink) profilerSink.batchFlush(pendingCount())
      flush()
    }
  }
}

/**
 * Run a function once when the component mounts
 *
 * Thin wrapper around createEffect for one-time mount code.
 * The function runs immediately and does not track any dependencies.
 *
 * @param fn - Function to run on mount
 *
 * @example
 * onMount(() => {
 *   console.log('Component mounted!')
 *   onCleanup(() => console.log('Component unmounted!'))
 * })
 *
 * @since 0.1.0
 * @stability beta
 */
export function onMount(fn: () => void): void {
  createEffect(() => untrack(fn))
}

/**
 * Create a memoized computed value
 *
 * A derived signal that:
 * - Tracks dependencies automatically (like createEffect)
 * - Caches the computed result
 * - Acts as a read-only signal (can be used as dependency by other effects/memos)
 *
 * @param fn - Computation function that returns a value
 * @returns Getter function for the memoized value
 *
 * @example
 * const [count, setCount] = createSignal(2)
 * const doubled = createMemo(() => count() * 2)
 * doubled()    // 4
 * setCount(5)
 * doubled()    // 10
 *
 * @since 0.1.0
 * @stability beta
 */
export function createMemo<T>(fn: () => T, __bfId?: string): Memo<T> {
  // A memo is an effect that writes a private signal. Share one id across both
  // so the profiler's IR join can collapse the effect-run + signal-set pair
  // back into a single memo node (#1690).
  const id = __bfId ?? (profilerSink ? `m${++subscriberSeq}` : '')
  const [value, setValue] = createSignal<T>(undefined as T, id)
  const subs = LastSignalSubs!
  // Drop the handoff so it doesn't keep this memo's subscribers alive.
  LastSignalSubs = null

  // Memo output fingerprint (§4.2.2): a recompute that yields an `Object.is`-equal
  // value is a wasted re-run. Tracked here (not via the private signal's bail)
  // so the first run reads as a genuine output, never as "unchanged".
  let prev: T
  let hasPrev = false

  const node = newNode(() => {
    const result = fn()
    if (profilerSink) {
      __bfReportOutput(!hasPrev || !Object.is(prev, result))
      prev = result
      hasPrev = true
    }
    setValue(() => result)
  }, id, 'memo')
  // Link the node and its value signal both ways (see `SubscriberSet.__bfMemo`).
  node.memoSubs = subs
  subs.__bfMemo = node

  runInitial(node)

  // Pull on read: a memo marked by a write that has not been propagated yet
  // (read later in the same flush, inside `batch()`, or right after a write
  // in the same effect body) is brought up to date before it is returned,
  // so a read never observes a stale memo.
  return (() => {
    if (node.state !== CLEAN && !node.running) updateIfNecessary(node)
    return value()
  }) as Memo<T>
}

// ---------------------------------------------------------------------------
// Request-scoped environment signals (router v0.5, spec/router.md "The wedge")
// ---------------------------------------------------------------------------
//
// An environment signal is ambient request/browser state — the query string,
// later cookies — that is correct per-request under SSR (read from the adapter's
// per-request context, never a process-wide module global, which would race) and
// reactive on the client (a query-only navigation updates it with no swap and no
// re-hydration; islands reconcile fine-grained). It rides the `Reactive<>` brand,
// so the compiler's reactivity analysis wires DOM updates with no new feature.
//
// These live HERE, in the single physical `@barefootjs/client/reactive` module,
// for the same reason the signal primitives do: both `@barefootjs/client` and
// the `/runtime` entry re-export them from this one module, so a page has ONE
// `searchParams` signal instance regardless of which entry an island imports
// from. A relative copy bundled into each entry would create two disconnected
// signals — the #1910 failure (the router would push into one while an island
// reads the other).
//
// No import-time side effect: the underlying signal is created lazily on first
// read and the router push seam is installed there (not at module top-level), so
// reading is the only thing that materialises anything.

/**
 * SSR reader for request-scoped environment signals, keyed by env id
 * (`'search'` today; `'cookie'` etc. later). Injected by an adapter / host so
 * each value resolves per-request inside the host's async context — no shared
 * mutable server state. ONE keyed reader serves every env signal, so a new
 * signal needs no new seam or setter.
 */
let serverEnvReader: ((key: string) => string | undefined) | null = null

/**
 * Adapter/host hook: teach `@barefootjs/client` how to read the current
 * request's environment values during SSR. The reader receives an env key
 * (`'search'`, …) and returns the raw value, or `undefined` to defer (to the
 * `globalThis` seam, else the empty default). Call once with a reader that
 * resolves per-request.
 *
 * @since 0.15.0
 * @internal
 */
export function __bfSetServerEnvReader(
  reader: ((key: string) => string | undefined) | null,
): void {
  serverEnvReader = reader
}

/**
 * Resolve a request-scoped env value during SSR: the reader set via
 * {@link __bfSetServerEnvReader}, else a `globalThis.__bf_serverEnvReader` seam
 * — so a host can wire request-scoped SSR *without* importing
 * `@barefootjs/client` (the server-side analogue of the `window.__bf_*` client
 * seams). `undefined` when no reader resolves the key.
 */
function resolveServerEnv(key: string): string | undefined {
  if (serverEnvReader) {
    const v = serverEnvReader(key)
    if (v !== undefined) return v
  }
  const seam = (
    globalThis as unknown as { __bf_serverEnvReader?: (key: string) => string | undefined }
  ).__bf_serverEnvReader
  return typeof seam === 'function' ? seam(key) : undefined
}

/**
 * Build a request-scoped reactive environment signal, keyed by `key` — the env
 * id the SSR reader resolves (`'search'`, …) — as a `createSignal`-shaped
 * `[getter, setter]` tuple. Internal: only concrete factories
 * (`createSearchParams`, …) are exported.
 *
 * The tuple shape is deliberate (#2057): the compiler recognises the getter
 * *structurally* — the same path as `createSignal` — so it needs no env-signal
 * name allow-list, and the getter is pure-within-render for the block fold. The
 * setter is the single imperative navigation path.
 */
function createEnvSignal<T>(
  key: string,
  readClient: () => string,
  parse: (raw: string) => T,
  pushSeam: string,
  navSeam: string,
): readonly [Reactive<() => T>, (nextRaw: string) => void] {
  let getRaw: (() => string) | null = null

  function ensureClientSignal(): string {
    if (!getRaw) {
      const [get, set] = createSignal(readClient())
      getRaw = get
      // Install the router push seam inside the lazily-invoked accessor (not at
      // module top-level), so reading is the only thing with an effect.
      const w = window as unknown as Record<string, (next: string) => void>
      // `set` already bails on `Object.is` equality, so no equality guard is
      // needed — and a `get()` here would register a spurious dependency if a
      // caller ever pushed from inside an effect.
      w[pushSeam] = (next: string) => {
        set(next)
      }
    }
    return getRaw()
  }

  const getter = (() => {
    if (typeof window === 'undefined') {
      // SSR: resolve per-call inside the host's request context. Never cache a
      // module-level signal — it would be a process-wide global that races.
      return parse(resolveServerEnv(key) ?? '')
    }
    return parse(ensureClientSignal())
  }) as Reactive<() => T>

  // Imperative navigation. The setter writes the new raw value through the
  // router's nav seam (soft, same-route query navigation) when a router has
  // installed it; otherwise it hard-navigates — "never worse than an MPA" — so
  // the write is correct standalone. The getter is then updated by the router
  // through `pushSeam`, keeping read reactivity in one place. On the server a
  // setter call is a no-op (there is nothing to navigate).
  const setter = (nextRaw: string) => {
    if (typeof window === 'undefined') return
    const w = window as unknown as Record<string, ((next: string) => void) | undefined>
    const nav = w[navSeam]
    if (typeof nav === 'function') {
      nav(nextRaw)
      return
    }
    window.location.search = nextRaw
  }

  return [getter, setter] as const
}

/** Accepted inputs for `setSearchParams` — a raw query string (with or without
 *  a leading `?`), a `URLSearchParams`, or a plain record (array = multi-value,
 *  form-encoded like the client `queryHref`, cf. #2048).
 *
 * @since 0.17.0
 * @stability beta
 */
export type SearchParamsInit =
  | string
  | URLSearchParams
  | Record<string, string | readonly string[]>

function toSearchString(next: SearchParamsInit): string {
  let usp: URLSearchParams
  if (next instanceof URLSearchParams) {
    usp = next
  } else if (typeof next === 'string') {
    usp = new URLSearchParams(next.startsWith('?') ? next.slice(1) : next)
  } else {
    usp = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) {
        for (const item of v) usp.append(k, item)
      } else {
        usp.append(k, v as string)
      }
    }
  }
  const s = usp.toString()
  return s ? `?${s}` : ''
}

const [searchParamsGetter, setSearchParamsRaw] = createEnvSignal(
  'search',
  () => window.location.search,
  (raw) => new URLSearchParams(raw),
  BF_SEAM_PUSH_SEARCH,
  BF_SEAM_NAV_SEARCH,
)

/**
 * `createSearchParams()` — the request-scoped query-string env signal, returned
 * as a `createSignal`-shaped `[getter, setter]` tuple (#2057):
 *
 * ```tsx
 * const [searchParams, setSearchParams] = createSearchParams()
 * const sort = createMemo(() => searchParams().get('sort') ?? 'recent')
 * // …
 * setSearchParams({ sort: 'price' })   // imperative, same-route navigation
 * ```
 *
 * **Read** (`searchParams()`): the current query as `URLSearchParams`. A
 * same-route, query-only navigation (`/list?sort=price`) driven by
 * `@barefootjs/router` updates this signal and the URL **without a swap or
 * re-hydration**. On the server it reflects the current request's query.
 * Reactivity is **router-driven**: the signal is seeded once on first read and
 * thereafter updated only through the `window.__bf_pushSearch` seam, which
 * `startRouter()` drives (including on `popstate`).
 *
 * **Write** (`setSearchParams(next)`): the single imperative navigation path —
 * a soft same-route navigation when a router is running, a hard navigation
 * otherwise. This replaces mutating a live `URLSearchParams` reader (which only
 * ever changed a throwaway copy), so there is exactly one way to change the
 * query.
 *
 * Every call returns the same request-scoped getter/setter — there is one query
 * per document, so the tuple is a stable view, not per-call state.
 */
const setSearchParams = (next: SearchParamsInit): void => setSearchParamsRaw(toSearchString(next))
const searchParamsTuple: readonly [
  Reactive<() => URLSearchParams>,
  (next: SearchParamsInit) => void,
] = [searchParamsGetter, setSearchParams]

/**
 * Request-scoped query-string signal, returned as a `createSignal`-shaped `[getter, setter]` tuple. See the doc comment on `searchParamsTuple` above for the read/write semantics.
 *
 * @example
 * ```tsx
 * "use client"
 * const [searchParams, setSearchParams] = createSearchParams()
 *
 * // Reads re-run when the router changes the query, with no swap or re-hydration.
 * const sort = createMemo(() => searchParams().get('sort') ?? 'date')
 *
 * // Writing navigates: soft same-route when a router is running, hard otherwise.
 * setSearchParams({ sort: 'price' })
 * ```
 *
 * @since 0.17.0
 * @stability beta
 */
export function createSearchParams(): readonly [
  Reactive<() => URLSearchParams>,
  (next: SearchParamsInit) => void,
] {
  return searchParamsTuple
}
