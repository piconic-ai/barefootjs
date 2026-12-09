/**
 * Scope ids for the Hono reference adapter (spec/scope-ids.md).
 *
 * A compiled component names its instance with `bfScope(name, input)`; the
 * hash, the unit tag and the occurrence rule are `mintScopeId` from
 * `@barefootjs/shared`. This module supplies what that function needs from a
 * Hono render:
 *
 * - the async DOMAIN the instance is minted in (its used-set and ordinals),
 * - the UNIT it belongs to,
 * - for a root, the CALL PATH of the call in the hand-written tree.
 *
 * Where each comes from:
 *
 * - **Domain.** A Hono context (`DomainContext`), so it follows Hono's render
 *   store across `await` the way every other context does. The entry points
 *   (`renderToHtml`, `renderToStream`) open the root domain with a provider;
 *   a Hono request rendered through `jsxRenderer` gets one lazily on the
 *   request context. An async component (a function component whose render
 *   returns a promise) and `BfAsync` each start a child domain, numbered by
 *   how many boundaries their parent domain has invoked before them: the
 *   invocation order is the source order, not the settle order.
 * - **Unit.** A Hono context (`UnitContext`) set by what opens a unit: a
 *   `<Region>`, a `data-bf-permanent` element or call, in compiled output
 *   (`BfUnit`, emitted by the adapter) and in hand-written templates
 *   (`@barefootjs/hono/jsx` runtime). Because a layout renders the children it
 *   was passed inside its own `<Region>`, the unit of an instance is known
 *   only when it renders, whichever file wrote the call.
 * - **Call path.** The `@barefootjs/hono/jsx` runtime links each node to the
 *   node that received it as a child (`trackJsxNode`); a root reads its path
 *   by walking up. `hono/jsx` used directly tracks nothing: the path is empty
 *   and the occurrence number tells roots apart.
 *
 * With no domain at all (a compiled component stringified outside every
 * render entry), there is no used-set to keep ids unique, so the instance
 * keeps a random suffix (spec/scope-ids.md "Occurrence number").
 *
 * The contexts and symbols live on a `Symbol.for` slot of `globalThis`: this
 * module is bundled into several entry points of the package, and each copy
 * has to see the same context objects.
 */

import {
  BF_PERMANENT,
  BF_REGION,
  DOCUMENT_UNIT,
  describeScopeUnit,
  mintScopeId,
  permanentKeyOf,
  rowPath,
  unitTag,
  unsendableCrossingMessage,
  type ScopePosition,
  type ScopeUnit,
  type UnsendableProp,
} from '@barefootjs/shared'
import { ErrorBoundary, Fragment, createContext, isValidElement, jsx, useContext } from 'hono/jsx'
import type { Child } from 'hono/jsx'
import { useRequestContext } from 'hono/jsx-renderer'
import { Suspense } from 'hono/jsx/streaming'

// ---------------------------------------------------------------------------
// Shared slot
// ---------------------------------------------------------------------------

/** One async domain of a render: the bases it has minted, and where its boundaries are counted. */
export interface RenderDomain {
  /** The ordinal of each async boundary around the domain, outermost first (`asyncTag`). */
  readonly ordinals: readonly number[]
  /** The `Name_suffix` bases minted in this domain. */
  readonly used: Set<string>
  /** The async boundaries invoked in this domain so far. */
  boundaries: number
}

interface ScopeIdSlot {
  domain: ReturnType<typeof createContext<RenderDomain | null>>
  unit: ReturnType<typeof createContext<ScopeUnit>>
  /** Component functions this module renders itself: never wrapped as async boundaries. */
  internal: WeakSet<object>
  /** The `BfUnit` components of every bundled copy: a node of one opens a unit for the call path. */
  unitComponents: WeakSet<object>
  /** The node whose component function is running now: set by the JSX runtime, read by `bfScope`, in whichever copy. */
  running: { call: unknown }
}

const SLOT_KEY = Symbol.for('barefootjs.hono.scopeIds')

function slot(): ScopeIdSlot {
  const holder = globalThis as unknown as Record<symbol, ScopeIdSlot | undefined>
  return (holder[SLOT_KEY] ??= {
    domain: createContext<RenderDomain | null>(null),
    unit: createContext<ScopeUnit>(DOCUMENT_UNIT),
    internal: new WeakSet(),
    unitComponents: new WeakSet(),
    running: { call: undefined },
  })
}

const { domain: DomainContext, unit: UnitContext, internal: INTERNAL, unitComponents: UNIT_COMPONENTS, running: RUNNING } = slot()

/** Where a node was received: the registry symbols, so every bundled copy of this module agrees. */
const PARENT: unique symbol = Symbol.for('barefootjs.hono.scopeIds.parent')
const STEP: unique symbol = Symbol.for('barefootjs.hono.scopeIds.step')

/** A function component this module renders itself, so the JSX runtime leaves it as it is. */
function internal<T extends Function>(fn: T): T {
  INTERNAL.add(fn)
  return fn
}

// ---------------------------------------------------------------------------
// Domains
// ---------------------------------------------------------------------------

function newDomain(ordinals: readonly number[]): RenderDomain {
  return { ordinals, used: new Set(), boundaries: 0 }
}

/** The domain of an async boundary that `parent` has just invoked. */
function enterDomain(parent: RenderDomain): RenderDomain {
  return newDomain([...parent.ordinals, parent.boundaries++])
}

const REQUEST_DOMAIN_KEY = 'bfScopeDomain'

/**
 * The domain the component being rendered mints in, or `null` when no render
 * entry is open: the provider an entry point installed, else one the Hono
 * request context holds for this request.
 */
export function currentDomain(): RenderDomain | null {
  const provided = useContext(DomainContext)
  if (provided) return provided
  try {
    const c = useRequestContext()
    let root = c.get(REQUEST_DOMAIN_KEY) as RenderDomain | undefined
    if (!root) {
      root = newDomain([])
      c.set(REQUEST_DOMAIN_KEY, root)
    }
    return root
  } catch {
    // No `jsxRenderer` around this render.
    return null
  }
}

/**
 * `node` rendered as one response: a fresh root domain around it, so two
 * renders never share a used-set. The render entry points call this.
 */
export function withRenderScope(node: unknown): unknown {
  return jsx(DomainContext.Provider as unknown as Function, { value: newDomain([]), children: node })
}

/** `children` as a component's return value: a list goes in a Fragment, since Hono before 4.13 cannot render an array a component returns. */
function passThrough(children: Child | undefined): Child | undefined {
  return Array.isArray(children) ? (jsx(Fragment as unknown as Function, null, ...(children as never[])) as Child) : children
}

/**
 * An async boundary written in compiled output (`<Async>`): its content is
 * a domain of its own, entered when the boundary is invoked, so a retry after
 * a thrown promise mints in the same domain again.
 */
export const BfDomain = internal(function BfDomain(props: { children?: Child }): Child {
  const parent = currentDomain()
  if (!parent) return passThrough(props.children)
  return jsx(DomainContext.Provider as unknown as Function, { value: enterDomain(parent), children: props.children })
})

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/** The unit a `<Region id>` opens. */
export function bfRegionUnit(id: string): ScopeUnit {
  return { kind: 'region', id }
}

/**
 * The permanent unit a node with `data-bf-permanent={marker}` and `id={id}`
 * opens, or `null` when it names no key (the router reads such a node as
 * ordinary content). The key is evaluated here, at render, so a per-row key
 * works.
 */
export function bfPermanentUnit(marker: unknown, id?: unknown): ScopeUnit | null {
  const key = permanentKeyOf(attrText(marker), attrText(id))
  return key === null ? null : { kind: 'permanent', key }
}

/** The attribute text Hono emits for `value` (`false` is the text `false`; only `undefined` and `null` omit it). */
function attrText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value)
}

/** `unit` for everything rendered under it; `null` (no unit) renders `children` as they are. */
export const BfUnit = internal(function BfUnit(props: { unit: ScopeUnit | null; children?: Child }): Child {
  if (!props.unit) return passThrough(props.children)
  return jsx(UnitContext.Provider as unknown as Function, { value: props.unit, children: props.children })
})

UNIT_COMPONENTS.add(BfUnit)

/** Whether `node` is a `BfUnit` of any bundled copy of this module. */
function isUnitNode(node: TrackedNode | undefined): boolean {
  return typeof node?.tag === 'function' && UNIT_COMPONENTS.has(node.tag) && !!node.props?.unit
}

/**
 * `children` rendered inside `unit`, as a node whose children are linked to it:
 * a root inside counts its call path from here.
 */
export function unitNode(unit: ScopeUnit, children: unknown): Child {
  const list = Array.isArray(children) ? children : [children]
  const node = jsx(BfUnit as unknown as Function, { unit }, ...(list as never[]))
  linkChildren(node)
  return node as Child
}

// ---------------------------------------------------------------------------
// Portals: content that renders elsewhere keeps the unit and domain it was written in
// ---------------------------------------------------------------------------

/** The unit and domain of the component being rendered. */
export interface CapturedScope {
  unit: ScopeUnit
  domain: RenderDomain | null
}

export function captureScope(): CapturedScope {
  return { unit: useContext(UnitContext), domain: currentDomain() }
}

const RestoreScope = internal(function RestoreScope(props: { scope: CapturedScope; children?: Child }): Child {
  const unit = jsx(UnitContext.Provider as unknown as Function, { value: props.scope.unit, children: props.children })
  return props.scope.domain
    ? jsx(DomainContext.Provider as unknown as Function, { value: props.scope.domain, children: unit })
    : unit
})

/**
 * `content` to be rendered somewhere else (a portal outlet), minting in the
 * unit and domain it was written in, so the outlet's position changes no id.
 */
export function withCapturedScope(scope: CapturedScope, content: unknown): unknown {
  return jsx(RestoreScope as unknown as Function, { scope, children: content })
}

// ---------------------------------------------------------------------------
// Row paths
// ---------------------------------------------------------------------------

/**
 * `path` with the key of one more loop row. A key that is not a string or a
 * number is stringified (`String`), as spec/scope-ids.md says; a non-finite
 * number is refused.
 */
export function bfRow(path: string, key: unknown): string {
  return rowPath(path, typeof key === 'string' || typeof key === 'number' ? key : String(key))
}

// ---------------------------------------------------------------------------
// The call path of a root
// ---------------------------------------------------------------------------

type TrackedNode = {
  tag?: unknown
  props?: Record<string, unknown>
  children?: unknown[]
  [PARENT]?: TrackedNode
  [STEP]?: number | number[]
}

/** The unit a hand-written element opens (`data-bf-permanent`, or a `bf-region` marker), if any. */
function elementUnit(props: Record<string, unknown> | undefined): ScopeUnit | null {
  if (!props) return null
  const region = props[BF_REGION]
  if (typeof region === 'string' && region !== '') return bfRegionUnit(region)
  const marker = props[BF_PERMANENT]
  return marker === undefined ? null : bfPermanentUnit(marker, props.id)
}

function linkList(parent: TrackedNode, list: readonly unknown[], outer: readonly number[]): void {
  for (let i = 0; i < list.length; i++) {
    const child = list[i]
    if (typeof child !== 'object' || child === null) continue
    if (Array.isArray(child)) {
      linkList(parent, child, [...outer, i])
    } else if (isValidElement(child)) {
      const node = child as unknown as TrackedNode
      node[PARENT] = parent
      node[STEP] = outer.length === 0 ? i : [...outer, i]
    }
  }
}

/**
 * Record, on each child of `parent`, which node received it and at which
 * position among that node's children (an array child, such as the result of
 * a `.map()`, is one more level). The last node to receive a child wins: a
 * layout that places `{children}` inside its own `<main>` makes the `<main>`
 * the parent, which is where the child renders.
 */
export function linkChildren(parent: unknown): void {
  const node = parent as unknown as TrackedNode
  if (node.children && node.children.length > 0) linkList(node, node.children, [])
}

/**
 * What a component call returned continues the call's path: the returned
 * subtree sits inside the call, so two calls of one wrapper that each return
 * `<span><Counter /></span>` give their counters different paths. A node that
 * is already a child of the call (a `children` it handed back) keeps its step.
 */
function linkReturned(call: unknown, result: unknown): void {
  const parent = call as TrackedNode
  if (Array.isArray(result)) return linkList(parent, [result], [])
  if (!isValidElement(result)) return
  const node = result as unknown as TrackedNode
  if (node[PARENT] === parent) return
  node[PARENT] = parent
  node[STEP] = 0
}

function stepsOf(step: number | number[]): readonly number[] {
  return typeof step === 'number' ? [step] : step
}

/**
 * The call path of `node`: its ordinal at each level of the tree built by the
 * JSX runtime, outermost first, from the nearest enclosing unit (a node that
 * opens a region or a permanent node) or the top of the tree. `''` for a node
 * the runtime never linked.
 */
export function callPath(node: unknown): string {
  const levels: Array<readonly number[]> = []
  let cur = node as unknown as TrackedNode | undefined
  while (cur) {
    const step = cur[STEP]
    const parent = cur[PARENT]
    if (step === undefined || !parent) break
    levels.push(stepsOf(step))
    // The unit began here: what is inside it counts from this node.
    if (isUnitNode(parent)) break
    cur = parent
  }
  let path = ''
  for (let i = levels.length - 1; i >= 0; i--) {
    for (const ordinal of levels[i]) path = rowPath(path, ordinal)
  }
  return path
}

function isFrameworkTag(tag: Function): boolean {
  if (tag === Fragment || tag === Suspense || tag === ErrorBoundary) return true
  // A context's provider renders its children inside its own call.
  return (tag as { Provider?: unknown }).Provider === tag
}

function runBoundary(tag: Function, node: unknown, props: Record<string, unknown>): unknown {
  const outer = RUNNING.call
  RUNNING.call = node
  let result: unknown
  try {
    result = tag.call(null, props)
  } finally {
    RUNNING.call = outer
  }
  if (!(result instanceof Promise)) {
    linkReturned(node, result)
    return result
  }
  // An async boundary: its content is stringified when the promise settles,
  // so it mints in a domain of its own, numbered now, while invocation still
  // follows the source.
  const parent = currentDomain()
  if (!parent) return result
  const domain = enterDomain(parent)
  return result.then(content => {
    linkReturned(node, content)
    return jsx(DomainContext.Provider as unknown as Function, { value: domain, children: content })
  })
}

/**
 * What the `@barefootjs/hono/jsx` runtime does with every node it creates:
 * links its children (`linkChildren`) and routes a user function component
 * through `runBoundary`, which hands the node to `bfScope` and starts a
 * domain when the component is async.
 */
export function trackJsxNode<T>(node: T, tag: unknown): T {
  linkChildren(node)
  if (typeof tag === 'function' && !INTERNAL.has(tag) && !isFrameworkTag(tag)) {
    ;(node as unknown as TrackedNode).tag = function trackedComponent(props: Record<string, unknown>) {
      return runBoundary(tag, node, props)
    }
  }
  return node
}

/**
 * `props` for a hand-written element that opens a unit: its children are
 * rendered inside the unit. Compiled output states the unit itself
 * (`BfUnit`) and is left as it is.
 */
export function scopeUnitProps(props: Record<string, unknown>): Record<string, unknown> {
  if (props.children === undefined) return props
  const unit = elementUnit(props)
  if (!unit) return props
  const first = Array.isArray(props.children) ? props.children[0] : props.children
  if (isValidElement(first) && isUnitNode(first as unknown as TrackedNode)) return props
  return { ...props, children: unitNode(unit, props.children) }
}

// ---------------------------------------------------------------------------
// Minting
// ---------------------------------------------------------------------------

/**
 * The link a compiled parent gives a child it will initialize
 * (spec/scope-ids.md "Ownership across units"). It is honoured only while the
 * child is in the unit of its host: across a unit the child is an independent
 * root and none of it applies (`MintedScope.link`).
 */
export interface HostLink {
  /** `__bfChild`: the host calls `initChild` for this instance, so it serializes no props of its own. */
  child?: boolean
  /** `__bfNoSerialize`: the enclosing component's init always drives this one. */
  noSerialize?: boolean
  /** `__bfParentProps`: the enclosing wrapper's own serialized props, which this instance carries. */
  parentProps?: string
  /** The host scope id the instance names with `bf-h`. */
  host?: string
  /** The slot of the host the instance is mounted at, `bf-m`. */
  mount?: string
}

/** What a compiled component knows about where it is rendered. */
export interface ScopeInput {
  /** `__instanceId`: the id a compiled parent gives a slotted child. */
  instance?: string
  /** `__bfScope`: the parent's slot scope. */
  scope?: string
  /** `__bfRow`: the row path of the loops around the call since the parent minted. */
  row?: string
  /** `__bfUnit`: the unit tag of the parent. Absent from a call no compiled parent made. */
  unit?: string
  /** The unit the component's own root element opens. Evaluated at render, so a key may come out empty. */
  own?: ScopeUnit | null
  /** A component that takes its host's scope instead of minting (a non-interactive component). */
  hostScope?: boolean
  /** The host link the parent passed. */
  link?: HostLink
  /**
   * `__bfUnsendable`: the props of this call the compiler found cannot be
   * serialized (`IRComponent.unsendableProps`), by name. Present only at a call
   * that may cross a unit; read only when the call does.
   */
  unsendable?: Readonly<Record<string, string>>
  /**
   * The props this component received, as the caller passed them (before any
   * default): a call nothing in the caller marks (a callee of another build, a
   * spread) can still cross, and only the callee knows. Only a function is
   * recognizable here, not a value read from a signal.
   */
  received?: Readonly<Record<string, unknown>> | null
}

/** The id of an instance, and what it passes to the components it renders. */
export interface MintedScope {
  id: string
  /** The row path its children continue: the received one when it adopted an id, else empty. */
  row: string
  /** Its unit tag, for its children to compare with their own. */
  unit: string
  /**
   * Whether the instance renders in another unit than the component that
   * rendered it: an independent root, which initializes itself, carries its
   * own `bf-p` and no host link.
   */
  independent: boolean
  /** The host link the instance keeps: empty for an independent root. */
  link: HostLink
  /**
   * The call site of an independent root: the id its host would have given it
   * (`__instanceId`, or `__bfScope` for the root of a loop row), written as
   * `bf-call`. Empty for an instance that keeps its link.
   */
  callSite: string
  /**
   * The same instance minted in `own` instead: for a component whose root
   * branches open different units, the one that renders names it
   * (`IRMetadata.scopeUnits.rootVaries`).
   */
  at(own: ScopeUnit | null): MintedScope
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0')
}

const NO_LINK: HostLink = Object.freeze({})

/**
 * The scope id of the component instance being rendered
 * (spec/scope-ids.md "Positions", "Crossing a unit boundary").
 *
 * It adopts the id its parent gave it when that id belongs to its own unit;
 * otherwise it mints. A minted id is a child (`parent`, `row`) when a compiled
 * parent placed it, a root (`callPath`) when nothing did.
 *
 * An instance in another unit than the component that rendered it is an
 * independent root (spec/scope-ids.md "Ownership across units"): the host link
 * is dropped, and a function, signal or memo among its props is refused here.
 */
export function bfScope(name: string, input: ScopeInput): MintedScope {
  return mintAt(name, input, RUNNING.call)
}

/** `bfScope` for the call `call` (the node whose function runs now, or ran when the instance first minted). */
function mintAt(name: string, input: ScopeInput, call: unknown): MintedScope {
  const unit = input.own ?? useContext(UnitContext)
  const tag = unitTag(unit)
  const at = (own: ScopeUnit | null): MintedScope => mintAt(name, { ...input, own }, call)
  // A received id with no received unit comes from a caller that is no compiled parent
  // (a test harness, a benchmark calling the function): there is nothing to compare,
  // and there is no host to be independent of.
  const crossed = input.unit !== undefined && input.unit !== tag
  const kept = {
    independent: crossed,
    link: crossed ? NO_LINK : input.link ?? NO_LINK,
    callSite: crossed && !input.hostScope ? input.instance || input.scope || '' : '',
  }
  if (crossed && !input.hostScope) refuseUnsendable(name, unit, input)
  const parent = input.hostScope ? input.scope || input.instance : input.instance || input.scope
  const adoptable = input.hostScope ? parent : input.instance
  if (adoptable && !crossed) return { id: adoptable, row: input.row ?? '', unit: tag, ...kept, at }
  const domain = currentDomain()
  if (!domain) return { id: `${name}_${randomSuffix()}${tag}`, row: '', unit: tag, ...kept, at }
  const position: ScopePosition = parent
    ? { kind: 'child', unit, parent, row: input.row ?? '', async: domain.ordinals }
    : { kind: 'root', unit, path: callPath(call), async: domain.ordinals }
  return { id: mintScopeId(domain.used, name, position), row: '', unit: tag, ...kept, at }
}

/**
 * The props of this call that cannot be serialized: the functions the callee
 * received, and the marks the compiler made that a received value cannot show.
 * A handler the compiler marked by its name (`onLike={maybe}`) is refused only
 * if the caller passed a function; a signal, a memo and a value read from one
 * are refused as marked, since the value that arrives looks like plain data.
 * With nothing received (a callee of an older build), every mark stands.
 */
function unsendableOf(input: ScopeInput): UnsendableProp[] {
  const received = input.received
  const marked = Object.entries(input.unsendable ?? {})
    .filter(([name, why]) => why !== 'function' || !received || typeof received[name] === 'function')
    .map(([name, why]) => ({ name, why }))
  const named = new Set(Object.keys(input.unsendable ?? {}))
  const spread = Object.entries(received ?? {})
    .filter(([name, value]) => typeof value === 'function' && !named.has(name))
    .map(([name]) => ({ name, why: 'function' }))
  return [...marked, ...spread]
}

/** The component that rendered the instance, read from the scope id it passed (`Name_xxxxxx[_sN]`). */
function hostNameOf(input: ScopeInput): string | undefined {
  const id = input.scope || input.instance
  const end = id ? id.indexOf('_') : -1
  return id && end > 0 ? id.slice(0, end) : undefined
}

/**
 * An independent root takes props that can be serialized only: a function, a
 * signal or a memo belongs to the host it would have been linked to. This is
 * a render-time error because nothing earlier can see it for a call the
 * compiler did not prove (a callee or a layout from another build, an aliased
 * or package import); where it can prove the crossing it is BF121.
 */
function refuseUnsendable(name: string, unit: ScopeUnit, input: ScopeInput): void {
  const props = unsendableOf(input)
  if (props.length === 0) return
  const { message, suggestion } = unsendableCrossingMessage({
    component: name,
    unit: describeScopeUnit(unit),
    host: hostNameOf(input),
    props,
  })
  throw new TypeError(`[barefootjs] ${message} ${suggestion}`)
}

/**
 * `render` given the instance minted in `unit`: the root branch of a component
 * whose roots open different units (`scopeUnits.rootVaries`). Minting happens
 * when the branch renders, so the id carries the unit of the root that is there.
 * A shared prebuilt JSX node returned by two components settling in one tick
 * takes the call path of whichever settled last (the link lives on the node).
 */
export const BfRootAt = internal(function BfRootAt(props: {
  from: MintedScope
  unit: ScopeUnit | null
  render: (scope: MintedScope) => Child
}): Child {
  // A key that came out empty opens no unit: the instance minted for the context unit stands.
  return props.render(props.unit ? props.from.at(props.unit) : props.from)
})
