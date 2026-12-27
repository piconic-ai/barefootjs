/**
 * Loop lowering (#3425): how an `IRLoop` becomes a Go-template `{{range}}`.
 *
 * - {@link renderLoop} renders a `.map()` loop: the clientOnly markers, the
 *   static-array unroll, the BF104 / BF101 refusals, the row scope and its
 *   loop-variable bookkeeping, the `.sort()` pipeline and the `.filter()`
 *   `{{if}}` gate.
 * - {@link loopRowChildPropOverrides} lowers the props of a child component
 *   nested in a composite loop row that read the row, re-applied per row
 *   through `bf_with_props` / `bf_reprops` / `bf_with_bag`.
 *
 * The adapter's `renderLoop` and its child-component call sites call these
 * free functions over a {@link LoopRenderHost}.
 */

import {
  isLowerableLoopDestructure,
  missingFilterPredicateRefusal,
  planLoop,
  sortComparatorFromArrow,
  spellDestructureLocals,
  type BindingScope,
  type DestructureSpelling,
  type IRComponent,
  type IRLoop,
  type IRLoopChildComponent,
  type IRNode,
  type IRProp,
  type LoopBindingPathSegment,
  type LoopBindingSource,
  type ParsedExpr,
  type ScopeFrame,
  type SourceLocation,
  type TypeInfo,
  propsObjectIdentifier,
} from '@barefootjs/jsx'

import { analyzeBakeableStaticElementLoop } from '../analysis/static-element-loop-bake.ts'
import type { BakedStaticChildLoop } from '../analysis/static-child-loop-bake.ts'
import type { GoEmitContext } from '../emit-context.ts'
import { renderFilterExpr, type ConditionExprHost } from '../expr/condition-expr.ts'
import { lowerTemplateLiteralValue, lowerValueOperand } from '../expr/url-builder.ts'
import { propsObjectKeyRead } from '../lib/compile-state.ts'
import { SCALAR_ROW_ITEM_FIELD } from '../lib/constants.ts'
import { emitBfSort, emitSortEval, renderGoGet, wrapIfMultiToken } from '../lib/go-emit.ts'
import { capitalizeFieldName, goFieldNameForKey } from '../lib/go-naming.ts'
import { isFieldlessRowType } from '../lib/loop-row-path.ts'
import { isRowsFieldLoop, type RowsFieldSite } from '../lib/nested-rows-field.ts'
import { hasNoInputSlot, restBagOverrideFields, routesToRestBag, type ChildComponentShape } from '../lib/types.ts'
import { loopRowType } from '../type/number-read.ts'
import { hasReproducibleStructKeys } from './struct-object-source.ts'
import { isNillableSeedSignal, loopGetterField } from '../type/state-fields.ts'
import { seedMember, seedMemberGetter, type SeedShape } from '../value/static-constructor-value.ts'
import { spreadCarriedCallerKey } from '../props/props-spread.ts'
import { derivedFieldReading } from '../props/derived-field-delivery.ts'


/**
 * What the loop lowering needs from the adapter beyond the shared
 * {@link GoEmitContext}: the recursive renderers, the render-position state a
 * loop row saves, sets and restores (read and written through accessors, so
 * the module always sees the adapter's current values), the per-compile
 * child-component tables, and the adapter's own scope and loop lookups. Kept
 * out of `GoEmitContext` because only this module reads them.
 */
export interface LoopRenderHost {
  readonly ctx: GoEmitContext
  /** The condition-lowering host a `.filter()` predicate renders through. */
  readonly conditionExprHost: ConditionExprHost
  /** A source location for a diagnostic. */
  makeLoc(): SourceLocation
  /** Render a `ParsedExpr` through the adapter's `ParsedExprEmitter`. */
  renderParsedExpr(expr: ParsedExpr): string
  /** Render a loop row's children. */
  renderChildren(children: IRNode[]): string

  /** The binding scope of the position being rendered. */
  scope(): BindingScope
  setScope(scope: BindingScope): void
  /** Whether the position being rendered is inside a loop row. */
  inLoop(): boolean
  setInLoop(inLoop: boolean): void
  /** The innermost destructure loop's synthetic range variable, or null. */
  innermostDestructureRangeVar(): string | null
  setInnermostDestructureRangeVar(rangeVar: string | null): void
  /** Whether the position being rendered is a scalar wrapper row's call site. */
  scalarWrapperRowCallSite(): boolean
  setScalarWrapperRowCallSite(callSite: boolean): void
  /** The `$name` aliases of enclosing range variables a `.filter()` predicate reads. */
  filterCaptureAliases(): Map<string, string>
  setFilterCaptureAliases(aliases: Map<string, string>): void
  /** Render `render` with a predicate's `param` typed as a row of `rowType` (#3824 step 7). */
  withPredicateRow<T>(param: string, rowType: TypeInfo | null, render: () => T): T
  /** Set when an unrolled static loop's body did not resolve against an item. */
  staticLoopBakeFailed(): boolean
  setStaticLoopBakeFailed(failed: boolean): void
  /** Ref-counted `$name` loop variables. */
  loopVarRefCount(): Map<string, number>
  /** Destructure bindings of the enclosing loops, innermost last. */
  loopBindingStack(): Array<Map<string, string>>
  /** A destructure row frame's binding accessors. */
  destructureAccessors(): WeakMap<ScopeFrame, Map<string, string>>
  /** The representation of a settled loop source or row read. */
  seedShapeOf(node: ParsedExpr): SeedShape | undefined
  readonly seedRowBindings: WeakMap<ScopeFrame, ReadonlyMap<string, SeedShape>>
  /** `accessor` (of the row binding `name`) as its JS value (`bf_js`) when it may read a `bf.Opt[T]` row field. */
  optBindingRead(name: string, accessor: string): string
  /** Whether `expr` reads a generated struct's `bf.Opt[T]` field (a row's `r.tags`, or a destructured binding of one). */
  readsOptField(expr: ParsedExpr): boolean
  /** Object-rest exclude keys of the enclosing loops, innermost last. */
  loopRestExcludeStack(): Array<Map<string, { parent: string; excludeKeys: string[] }>>
  /** Whether each enclosing loop's row is a scalar, innermost last. */
  loopScalarItemStack(): boolean[]
  /** Whether each enclosing loop ranges over its rows field (`isRowsFieldLoop`), innermost last. */
  loopWrapperStack(): boolean[]
  /** The prefix a field of the component's own data is read through inside a `{{range}}`. */
  rootRefPrefix(): string
  /**
   * The row-path variables (`$__bf_row_<marker>`) of the enclosing loops,
   * innermost last: what `bf_row_scope` reads the keys of the loops around a
   * row component from (spec/scope-ids.md "Positions").
   */
  rowPathStack(): string[]
  /** The row component of the innermost loop when that loop has no rows field, or null. */
  rangedRowRoot(): IRNode | null
  setRangedRowRoot(node: IRNode | null): void
  /** The items of the enclosing unrolled static loops, innermost last. */
  staticLoopItemStack(): Array<{ param: string; item: unknown }>
  /** The row variables a wrapper-slice row's forwarded-children define rebinds. */
  wrapperRowVarNames(): ReadonlySet<string> | undefined

  /** The memoized bake of a static-array child-component loop. */
  getBakedStaticChildLoop(
    markerId: string,
    childComponent: { name: string; props: IRLoopChildComponent['props'] },
    arrayParsed: ParsedExpr | undefined,
    param: string | undefined,
    key: string | undefined,
  ): BakedStaticChildLoop | null
  /** The items of the enclosing unrolled static loops, by param. */
  staticLoopBindings(): ReadonlyMap<string, unknown>
  /** BF101 for a loop over a computed const no template binds. */
  refuseComputedConstLoopSource(loop: IRLoop): void
  /** The Input/Props field holding a child-component loop site's rows. */
  nestedRowsField(site: RowsFieldSite): string
  /** The Go element type of a loop over a primitive-literal array, or null. */
  scalarLiteralLoopGoType(arrayParsed: ParsedExpr | undefined, itemType: TypeInfo | null | undefined): string | null
  /** The Go accessor a loop destructure binds `name` to. */
  lookupDestructureBinding(name: string): string | undefined
  /** Whether `name` is an enclosing loop row's own item (any depth). */
  isOuterRowItem(name: string): boolean
  /** The `$name` range variable of a loop row binding. */
  rowVarRef(name: string): string
  /** Whether a loop binding or loop variable shadows `name`. */
  isLoopShadowedName(name: string): boolean
  /** A child component's declared name (resolves an import alias). */
  resolveChildName(name: string): string
  /** The shape of a child component, by declared name. */
  childShape(declaredName: string): ChildComponentShape | undefined
  /** A child's constructor-derived fields and the fields each reads, by declared name. */
  childDerivedFieldDeps(comp: IRComponent, declaredName: string): ReadonlyMap<string, ReadonlySet<string>> | undefined
  /**
   * The nested call through which the child `comp` calls (of `declaredName`)
   * hands its own prop `propName` on to a component it renders, or undefined.
   */
  childNestedForward(comp: IRComponent, declaredName: string, propName: string): { child: string; prop: string } | undefined
  /** Whether a child has a generated props rebuilder, by declared name. */
  childRepropsReady(declaredName: string): boolean
  /** A child's own Props field name for a JSX attribute, by declared name. */
  childPropFieldName(declaredName: string, propName: string): string | undefined
  /** The component that registers each child's props rebuilder. */
  repropsOwner(): Map<string, string>
  /** Whether a lowered value is a template fragment rather than a pipeline. */
  isTemplateFragment(go: string, kind?: ParsedExpr['kind']): boolean
}

/**
 * Whether `array` reads a prop whole (`items`, `props.items`) whose field
 * holds its JS value (`interface{}`, `nillablePropNames`), or a signal
 * seeded from one.
 */
function readsJsValuedProp(host: LoopRenderHost, array: ParsedExpr | undefined): boolean {
  const state = host.ctx.state
  // A signal seeded whole from such a prop holds the same value
  // (`isNillableSeedSignal`).
  if (array?.kind === 'call' && array.callee.kind === 'identifier' && array.args.length === 0 && !host.scope().isBound(array.callee.name)) {
    const signal = loopGetterField(host.ctx, array)?.signal
    return signal !== undefined && isNillableSeedSignal(host.ctx, signal)
  }
  let name: string | null = null
  if (array?.kind === 'identifier' && state.propsObjectName === null && !host.scope().lookup(array.name)) name = array.name
  else if (array && state.propsObjectName !== null && !host.scope().isBound(state.propsObjectName)) {
    const key = propsObjectKeyRead(state.propsObjectName, array)
    name = state.currentPropsParams.find(p => !p.isRest && (p.sourceName ?? p.name) === key)?.name ?? null
  }
  return name !== null && state.nillablePropNames.has(name)
}

/** The pipeline a loop's `{{range}}` iterates, given `goArray`, its lowered source. */
function rangeSource(host: LoopRenderHost, loop: IRLoop, rowsChild: IRLoopChildComponent | undefined, goArray: string, row: string): string {
  if (rowsChild) return `.${host.nestedRowsField({ name: rowsChild.name, loopMarkerId: loop.markerId })}`
  // `Object.entries/keys/values(o)`: `{{range}}` orders a map's keys as
  // strings, `bf_js_order` as JS does. It also iterates nothing for an omitted
  // `bf.Opt[T]`, as `bf_iter` does. A struct fails the range unless it writes
  // the authored keys, when `bf_struct_order` iterates it.
  if (loop.objectIteration) {
    // A struct is iterated only where the row's params bind what JS binds: a
    // second `keys()`/`values()` param binds the key, not the position, so a
    // `keys()` row that reads it fails instead. An `entries()` `index` is its key.
    const paramsBound = loop.objectIteration === 'keys'
      ? bindsObjectKey(loop) && !(loop.index && readsTemplateVar(row, loop.index))
      : loop.objectIteration !== 'values' || !loop.index
    const struct = paramsBound && loop.arrayParsed !== undefined && hasReproducibleStructKeys(host.ctx, loop.arrayParsed, host.scope())
    return `(${struct ? 'bf_struct_order' : 'bf_js_order'} ${wrapIfMultiToken(goArray)})`
  }
  // A prop field holding the JS value (`resolvePropGoType`), or a row's
  // `bf.Opt[T]` field, is `bf.Undefined` when omitted, which `{{range}}`
  // can't iterate (`items?.map(...)`): `bf_iter` iterates nothing for it.
  const jsValued = readsJsValuedProp(host, loop.arrayParsed) || (loop.arrayParsed !== undefined && host.readsOptField(loop.arrayParsed))
  return jsValued ? `(bf_iter ${goArray})` : goArray
}

/** Render a `.map()` loop as a Go-template `{{range}}` (the adapter's `renderLoop`). */
export function renderLoop(host: LoopRenderHost, loop: IRLoop): string {
  // clientOnly loops: emit SSR markers so the client can insert DOM nodes. The
  // marker id disambiguates sibling `.map()` calls under the same parent.
  if (loop.clientOnly) {
    return `{{bfComment "loop:${loop.markerId}"}}{{bfComment "/loop:${loop.markerId}"}}`
  }

  const pair = bindsEntriesPair(loop)
  if (pair) loop = { ...loop, index: '__bf_k' }
  const supportableDestructure = pair || checkLoopDestructure(host, loop)

  // A loop array that's a bare reference to a local const (module- or
  // function-scope, #2946) with a computed initializer (`const entries =
  // Object.entries(props.x ?? {}).filter(...)`) can't be bound as a Go
  // template value: such a local only reaches the template at all via
  // `computeDerivedConstFields`'s STRING-typed derived-const lowering
  // (`isStringExpr`) — an array-typed initializer like this one never
  // qualifies, so `identifier()` would still emit `.Entries` (the naive
  // `rootFieldRef` fallback) while `generateTypes` emits no such field.
  // `html/template` resolves struct fields dynamically at EXECUTE time, not
  // at Go compile time, so left unchecked this fails loudly only when the
  // template actually runs (`can't evaluate field Entries in type
  // ...Props`) instead of at build time. Pre-existing, general limitation,
  // orthogonal to #2087's destructure-binding work — newly reachable in this
  // adapter's test corpus only because the widened destructure gate (#2087
  // Phase A/B) no longer refuses `static-array-from-props`'s `([emoji,
  // users]) => ...` param first. Cross-adapter policy: Jinja / ERB apply the
  // same narrow check in their own `renderLoop` (see `jinja-adapter.ts`).
  // #2208: a static-array loop whose body is a single child component
  // (`loop.childComponent`) with a plain-value prop set can be BAKED —
  // every per-item prop and data-key resolves to a compile-time-known Go
  // literal (see `analyzeBakeableStaticChildLoop`), so the constructor
  // (`generateNewPropsFunction`'s `staticWithoutBody` path) can emit the
  // child instances directly instead of requiring the loop array bind as
  // a template variable at all. Memoized by marker id so this gate and
  // the constructor's later baking agree. A plain-ELEMENT body (no
  // `childComponent`) is NOT handled by baking and keeps refusing below —
  // see the go-only follow-up issue for that narrower gap.
  // The loop's rows field, when it has one (`isRowsFieldLoop`). A
  // child-component loop inside another loop's row has none: it ranges over
  // its own array like an element-row loop.
  const rowsChild = isRowsFieldLoop(loop, host.scope()) ? loop.childComponent : undefined
  const bakedChildLoop = rowsChild
    ? host.getBakedStaticChildLoop(loop.markerId, rowsChild, loop.arrayParsed, loop.param, loop.key ?? undefined)
    : null

  // #2224 shape 1: a static-array loop whose body is a plain ELEMENT tree
  // (no child component) has no `.{Name}s`-shaped template target for
  // #2208's baking to feed — there's nothing for `{{range}}` to iterate at
  // all once the array itself can't bind as a template variable. Rather
  // than synthesizing a Go struct type for the item shape (see the #2224
  // issue body), unroll the body once per item at template-generation
  // time instead, substituting each item's statically-known field values
  // directly — see `analyzeBakeableStaticElementLoop`'s docstring for the
  // exact (conservative) acceptance gate. `null` here means the shape
  // isn't (yet) bakeable this way; the existing gates below keep firing
  // exactly as before.
  // #2482 Stage 3: `renderLoop` is a live tree-walk, so `host.scope()` (not
  // yet entered for THIS loop's own row — that happens further below)
  // gives the position-accurate ancestor-shadowing answer directly, unlike
  // `getBakedStaticChildLoop` above, which is memoized across sites that
  // run OUTSIDE the tree walk and so must keep its coarse whole-component
  // shadow-name Set (see that method's own comment).
  const bakedElementLoop = loop.childComponent
    ? null
    : analyzeBakeableStaticElementLoop(
        loop,
        host.ctx.state.localConstants,
        { isNameShadowed: host.scope().asShadowPredicate(), bindings: host.staticLoopBindings() },
      )
  if (bakedElementLoop) {
    return renderUnrolledStaticElementLoop(host, loop, bakedElementLoop.items)
  }

  if (bakedChildLoop === null) host.refuseComputedConstLoopSource(loop)

  // #2224 shape 2: when the body IS a child component, `goArray` gets
  // unconditionally overwritten to `.${componentName}s` below regardless
  // of what this call returns — so for an INLINE array-literal source
  // (`[{ label: 'Alpha' }, ...].map(item => <ListItem .../>)`), calling
  // `convertExpressionToGo` on the raw literal text here is pure waste at
  // best. At worst it's actively harmful: an array-literal-of-objects
  // fails the shared `isSupported` gate (`object-literal` is refused
  // standalone — expression-parser.ts), so this call would push a BF101
  // as a side effect even though `bakedChildLoop` above (via
  // `resolveStaticLoopSource`, which evaluates the literal directly
  // instead of going through `isSupported`) already resolved the SAME
  // loop just fine. Skip the call entirely for a child-component body —
  // baked or not, dynamic `.map()` over a real prop/signal array included
  // — so no spurious diagnostic is ever recorded for a value nothing ends
  // up consuming.
  let goArray = rowsChild ? '' : host.ctx.convertExpressionToGo(loop.array)
  const param = loop.param
  let index = loop.index || '_'

  // `.keys().map(k => ...)` — the callback param is the *index*, not the value.
  // Swap into the Go range's first binding slot so `{{range $k, $_ := .Arr}}`
  // makes `$k` the 0-based index.
  let rangeIndex = index
  // A supported destructure param can't be the Go range var verbatim
  // (`$__bf_itemN` is a synthetic single name; bindings resolve against it via
  // `loopBindingStack`); otherwise the value var is the param itself. The
  // reserved `__bf_item` prefix avoids colliding with a user binding, and the
  // nesting-depth suffix keeps an inner destructure loop from shadowing an
  // outer one's range var.
  let rangeValue = supportableDestructure ? `__bf_item${host.loopBindingStack().length}` : param
  if (bindsRangeKey(loop, rowsChild !== undefined)) {
    rangeIndex = param
    rangeValue = '_'
  }

  // If the loop body IS a single component, range over `.{ComponentName}s`,
  // which carries a ScopeID per item (TodoItem → `.TodoItems`). Gate on the
  // IR's `loop.childComponent` — the SAME condition `findNestedComponents`
  // uses to generate that slice field — not on a deep search of the body:
  // a component merely nested inside an element item (`<li><Badge/></li>`)
  // generates NO `.Badges` slice, so retargeting the range at it 500s at
  // render with `can't evaluate field Badges in type *XxxProps` (#2130).
  // Such loops keep iterating the real collection; the nested child renders
  // through the parent's once-per-slot instance (see `renderComponent`'s
  // non-wrapper in-loop branch).
  const { rowType, pairDecl, preambleAssignments, children, itemMarker, rowPath } = renderLoopRow(host, loop, supportableDestructure, param, rangeIndex, rangeValue, pair)
  goArray = rangeSource(host, loop, rowsChild, goArray, preambleAssignments + itemMarker + children)
  // A row component the body renders per row names its row by the keys of the
  // loops around it: this loop then declares its row's path, from its key (else
  // its index, which a loop that does not read it leaves out of the range).
  let rowPathDecl = ''
  if (rowPath) {
    if (!rowPath.key && rangeIndex === '_') rangeIndex = rowPathIndexVar(loop)
    rowPathDecl = `{{${rowPath.name} := bf_row ${rowPath.prev} ${rowPath.key ?? `$${rangeIndex}`}}}`
  }

  // Apply sort if present: wrap the array in a sort pipeline before `range`.
  // Evaluator-first (#2018 P3): serialize the comparator body + emit
  // `bf_sort_eval`, the same path the standalone `callbackMethod` sort arm uses;
  // fall back to the structured `bf_sort` for a comparator the evaluator
  // can't model (e.g. `localeCompare`). The sort runs after the loop-scope
  // cleanup above, so the captured-free-var env renders in the outer scope.
  if (loop.sortComparator) {
    goArray = sortedLoopArray(host, loop.sortComparator, goArray)
  }

  const placed = placePairDecl(loop, pairDecl, rangeIndex, rowPathDecl + preambleAssignments + itemMarker + children)
  const rowValueDecl = scalarWrapperRowValueDecl(host, loop, rangeValue) + placed.rangeDecl

  // filter().map(): gate the body on an `{{if}}` condition.
  if (loop.filterPredicate) {
    return placed.counterDecl + renderFilteredLoop(host, loop, loop.filterPredicate, { goArray, rangeIndex, rangeValue, rowValueDecl, rowType, preambleAssignments: placed.rowDecl + rowPathDecl + preambleAssignments, itemMarker, children })
  }

  return `{{bfComment "loop:${loop.markerId}"}}{{range $${rangeIndex}, $${rangeValue} := ${goArray}}}${rowValueDecl}${rowPathDecl}${preambleAssignments}${itemMarker}${children}{{end}}{{bfComment "/loop:${loop.markerId}"}}`
}

/**
 * An `Object.keys(o).map(k => …)` row: `k` is the map key `{{range}}` binds
 * first, never the value, whatever params follow it.
 */
function bindsObjectKey(loop: IRLoop): boolean {
  return loop.objectIteration === 'keys' && !loop.paramBindings?.length
}

/**
 * The position param beside a {@link bindsObjectKey} row's key, or null. The
 * range binds no position: the name aliases the key, which is the position of
 * an array's `Object.keys()`. Phase 1 keeps the authored call, refused with
 * BF101, where a record's position is rendered.
 */
function objectKeyPosition(loop: IRLoop, rowsField: boolean): string | null {
  return !rowsField && bindsObjectKey(loop) ? loop.index : null
}

/** Whether a row renders a component at its root, in any branch. */
function hasComponentRow(nodes: readonly IRNode[]): boolean {
  return nodes.some(node =>
    node.type === 'component'
    || (node.type === 'conditional' && hasComponentRow([node.whenTrue, node.whenFalse]))
    || (node.type === 'fragment' && hasComponentRow(node.children)))
}

/** Whether the rendered row `text` reads the template variable `$name`. */
function readsTemplateVar(text: string, name: string): boolean {
  return text.split(`$${name}`).slice(1).some(rest => !/^\w/.test(rest))
}

/** Whether the callback param is the first `{{range}}` variable: an index, or a map key. */
function bindsRangeKey(loop: IRLoop, rowsField: boolean): boolean {
  return loop.iterationShape === 'keys' || (!rowsField && bindsObjectKey(loop))
}

/**
 * An `entries()` row bound to one name (`pair => pair[0]`): `{{range}}` binds
 * the key and the value apart, so the name resolves to a `[key, value]`
 * variable the row declares, the way a destructure binding resolves.
 */
function bindsEntriesPair(loop: IRLoop): boolean {
  const entries = loop.objectIteration === 'entries' || loop.iterationShape === 'entries'
  return entries && !loop.index && !loop.paramBindings?.length
}

/**
 * Where a row's pair declaration goes. A filtered row builds it inside the
 * filter's `{{if}}`: the index of `items.filter(p).map((x, i) => …)` or
 * `items.filter(p).entries()` counts the kept rows, not the range's, so a row
 * that binds the index by name (`rowText` reads it) takes it from that count
 * too.
 */
function placePairDecl(loop: IRLoop, pairDecl: string, rangeIndex: string, rowText: string): { counterDecl: string; rangeDecl: string; rowDecl: string } {
  if (!loop.filterPredicate) return { counterDecl: '', rangeDecl: pairDecl, rowDecl: '' }
  const readsIndex = !pairDecl && rangeIndex !== '_' && readsTemplateVar(rowText, rangeIndex)
  const counts = loop.iterationShape === 'entries'
    || (!loop.objectIteration && !loop.iterationShape && !hasComponentRow(loop.children))
  if (!counts || !(pairDecl || readsIndex)) return { counterDecl: '', rangeDecl: '', rowDecl: pairDecl }
  const counter = `$__bf_n_${loop.markerId}`
  const counted = readsIndex ? `{{$${rangeIndex} := ${counter}}}` : pairDecl.replace(`bf_arr $${rangeIndex} `, `bf_arr ${counter} `)
  return { counterDecl: `{{${counter} := 0}}`, rangeDecl: '', rowDecl: `${counted}{{${counter} = bf_add ${counter} 1}}` }
}

/** What {@link renderLoopRow} rendered inside a loop's row scope. */
interface LoopRowRender {
  rowType: TypeInfo | null
  /** Declares the `[key, value]` variable of a whole `entries()` row, else ''. */
  pairDecl: string
  preambleAssignments: string
  children: string
  itemMarker: string
  /**
   * Set when a row component below reads this loop's row path: the variable
   * that holds it, the path it continues, and the Go key expression lowered in
   * the row scope (null: the row's index).
   */
  rowPath?: { name: string; prev: string; key: string | null }
}

/**
 * The Go value of a loop's key, written where an action takes an operand (the
 * row path's `bf_row` argument). A template-literal key lowers to its text
 * form elsewhere (`data-key="{{a}}-{{b}}"`); here it is one concatenation.
 */
function rowPathKeyValue(host: LoopRenderHost, key: string): string {
  const out: { parsed?: ParsedExpr } = {}
  const go = host.ctx.convertExpressionToGo(key, out)
  if (out.parsed?.kind === 'template-literal') return wrapIfMultiToken(lowerTemplateLiteralValue(host.ctx, out.parsed.parts))
  return wrapIfMultiToken(go)
}

/** The variable that holds the row path of one row of `loop`. */
export function rowPathVar(loop: Pick<IRLoop, 'markerId'>): string {
  return `$__bf_row_${loop.markerId}`
}

function rowPathIndexVar(loop: Pick<IRLoop, 'markerId'>): string {
  return `__bf_i_${loop.markerId}`
}

/**
 * Render a `{{range}}` loop's row: enter the row scope and the loop-variable
 * bookkeeping, render the preamble assignments, the children and the per-item
 * marker, then restore everything in reverse.
 */
function renderLoopRow(
  host: LoopRenderHost,
  loop: IRLoop,
  supportableDestructure: boolean,
  param: string,
  rangeIndex: string,
  rangeValue: string,
  pair: boolean,
): LoopRowRender {
  // Save/restore rather than plain assign: this loop's own body may contain
  // a NESTED loop that also flips `inLoop` true→false around itself. Without
  // saving, the inner loop's exit clobbers `inLoop` to `false` for the
  // remainder of THIS (outer) loop's body, so any outer-scope content
  // rendered after the nested loop wrongly takes the non-loop emission arms
  // (e.g. spread attrs resolve to the component-root slot mechanism instead
  // of the row-scoped field) (#2487).
  const wasInLoopOuter = host.inLoop()
  host.setInLoop(true)
  // Enter this loop's row scope (#2482 Stage 3). `IRLoop` already
  // structurally satisfies `LoopBindingSource`, so the plain/destructured
  // cases pass `loop` straight through — `enterLoopRow` binds
  // `paramBindings` (destructure) OR `param` (plain item) automatically.
  // `.keys()` is the one shape `BindingScope`'s generic 'item' semantics
  // don't fit: the callback param there IS the index, not the row value
  // (the dot context is the discarded value), so it must never win
  // `isCurrentLoopItem`'s dot-shortcut — enter with an overridden empty
  // `param`, mirroring the historical empty-string push onto the old
  // loop-param stack for the same shape. The key stays reachable only
  // via `loopVarRefCount`'s `$name` bookkeeping below, unchanged by this
  // migration.
  // The keys-shape param is the range *index*, so it binds as `index`: still
  // the nearest binding for a shadowed outer name (#3392), never the dot.
  // `rowType` types the row bindings (`renderLoopRowType`).
  const rowType = renderLoopRowType(host, loop)
  // A whole `entries()` row binds like a destructure binding, never the dot:
  // the dot stays the value, which the pair is not.
  // An `Object.keys()` param is the range's key too, a string where the
  // array's is a number: it binds like the key of an `entries()` row.
  const prevScope = host.scope()
  const rowsLoop = isRowsFieldLoop(loop, prevScope)
  const objectKey = !rowsLoop && bindsObjectKey(loop)
  const scopeLoop: LoopBindingSource = pair
    ? { param, index: loop.index, paramBindings: [{ name: param, segments: [] }], preamble: loop.preamble }
    : objectKey ? { ...loop, param: '', index: loop.param, objectIteration: 'entries' }
    : loop.iterationShape === 'keys' ? { ...loop, param: '', index: loop.param } : { ...loop, rowType }
  const pairVar = `$__bf_pair${host.loopBindingStack().length}`
  const seedRow = rowsLoop || pair || objectKey ? undefined : loopSourceRowShape(host, loop.arrayParsed, rowType)
  host.setScope(prevScope.enterLoopRow(scopeLoop))
  if (seedRow) registerSeedRow(host, loop, seedRow)
  // Track Go template loop variables. The range *index* variable needs
  // `$name` notation and goes on `loopVarRefCount` (the range *value*
  // variable's dot-context resolution now comes from `scope` above).
  // Ref-counting (not a flat Set) keeps nested loops with the same index
  // var name from clobbering the outer entry on cleanup.
  const position = objectKeyPosition(loop, rowsLoop)
  const addedLoopVars = registerRowLocals(host, loop, position)
  // A `.map()` callback preamble lowers to one `{{$cls := …}}` per-row
  // variable per declaration (#2447). Registering the names on
  // `loopVarRefCount` is what makes `identifier()` resolve each read as
  // `$cls`; without it the read falls through to `rootFieldRef` and emits
  // `$.Cls` — a PARENT-struct field, never populated, which rendered the
  // attribute empty on every row (the same hoisted-to-parent class of
  // defect as #2445).
  const outerDestructureRangeVar = host.innermostDestructureRangeVar()
  host.setInnermostDestructureRangeVar(supportableDestructure ? rangeValue : null)
  const pushedBindingMap = bindLoopRowVars(host, loop, supportableDestructure, param, rangeIndex, rangeValue, addedLoopVars, seedRow, pair ? { scopeLoop, pairVar } : undefined)
  // Tell the loop-body component renderer whether this is a scalar-item loop,
  // so its `bf_tmpl` companion is fed `.BfLoopItem` instead of `.`. Pushed
  // around the body render only; mirrors the wrapper/constructor
  // `wrapperRowScalarItemGoType` gate.
  host.loopScalarItemStack().push(isScalarItemLoop(host, loop))
  // A child-component loop with no rows field (`isRowsFieldLoop`) ranges over
  // its own array, so its row component is the row root of an element-row
  // loop: it renders through its slot instance and takes the row's key there.
  host.loopWrapperStack().push(rowsLoop)
  const outerRangedRowRoot = host.rangedRowRoot()
  host.setRangedRowRoot(loop.childComponent && !rowsLoop ? loop.children[0] : null)
  const wasScalarWrapperRowCallSite = host.scalarWrapperRowCallSite()
  host.setScalarWrapperRowCallSite(host.ctx.state.scalarWrapperRowLoops.has(loop.markerId))
  // Rendered inside the pushed loop scope so each initializer resolves
  // against the range item (`.Done`), in source order so a later
  // initializer sees an earlier `$` variable — same as the source block.
  // A template literal initializer folds to ONE pipeline value
  // (`bf_concat_str …`, #3936): `renderParsedExpr` would spell it as the
  // text-position mix of literal text and `{{…}}` actions, which is not a
  // legal right-hand side of `{{$x := …}}` (a parse panic at render time).
  const preambleAssignments = (loop.preamble?.declarations ?? [])
    .map(d => {
      const value = d.valueParsed.kind === 'template-literal'
        ? lowerTemplateLiteralValue(host.ctx, d.valueParsed.parts)
        : host.renderParsedExpr(d.valueParsed)
      return `{{$${d.name} := ${value}}}`
    })
    .join('')
  const rowStack = host.rowPathStack()
  const rowPathPrev = rowStack[rowStack.length - 1] ?? '$.BfRow'
  rowStack.push(rowPathVar(loop))
  let children: string
  try {
    children = host.renderChildren(loop.children)
  } finally {
    rowStack.pop()
  }
  host.setScalarWrapperRowCallSite(wasScalarWrapperRowCallSite)
  host.setRangedRowRoot(outerRangedRowRoot)
  host.loopWrapperStack().pop()
  host.loopScalarItemStack().pop()
  // Build the per-item anchor marker while the row scope is still active,
  // so a `bodyIsItemConditional` key expression resolves against the
  // range item (`.` context) like `data-key` does — restoring first would
  // rewrite `t.id` to `.T.ID` instead of `.ID`.
  const itemMarker = loopItemMarker(host, loop)
  const rowPath = children.includes(rowPathVar(loop))
    ? { name: rowPathVar(loop), prev: rowPathPrev, key: loop.key ? rowPathKeyValue(host, loop.key) : null }
    : undefined
  releaseLoopVars(host, addedLoopVars)
  host.setScope(prevScope)
  host.setInnermostDestructureRangeVar(outerDestructureRangeVar)
  if (pushedBindingMap) {
    host.loopBindingStack().pop()
    host.loopRestExcludeStack().pop()
  }
  host.setInLoop(wasInLoopOuter)
  const pairDecl = rowBindingDecl(pair ? pairVar : null, position, rangeIndex, rangeValue)
  return { rowType, pairDecl, preambleAssignments, children, itemMarker, rowPath }
}

/** Register the row's template variables that are not range variables. */
function registerRowLocals(host: LoopRenderHost, loop: IRLoop, position: string | null): string[] {
  const names = (loop.preamble?.declarations ?? []).map(d => d.name)
  if (position) names.push(position)
  for (const name of names) host.loopVarRefCount().set(name, (host.loopVarRefCount().get(name) ?? 0) + 1)
  return names
}

/** Declares what a row binds beyond its range variables: an `entries()` pair, or an {@link objectKeyPosition}. */
function rowBindingDecl(pairVar: string | null, position: string | null, rangeIndex: string, rangeValue: string): string {
  if (pairVar) return `{{${pairVar} := bf_arr $${rangeIndex} $${rangeValue}}}`
  return position ? `{{$${position} := $${rangeIndex}}}` : ''
}

function loopSourceRowShape(host: LoopRenderHost, array: ParsedExpr | undefined, rowType: TypeInfo | null): SeedShape | undefined {
  if (!array) return undefined
  const seedRow = seedMember(host.seedShapeOf(array), null)
  if (seedRow) return seedRow
  // An untyped row of a boxed prop can be a source-keyed map from the caller's
  // evaluator. Its members have no generated Go field names.
  if (rowType === null && array.kind !== 'call' && readsJsValuedProp(host, array)) return { kind: 'reflective' }
}

function registerSeedRow(host: LoopRenderHost, loop: IRLoop, shape: SeedShape): void {
  const hit = host.scope().lookup(loop.paramBindings?.[0]?.name ?? loop.param)
  if (hit?.depth !== 0 || loop.iterationShape === 'keys') return
  const bindings = new Map<string, SeedShape>()
  if (!loop.paramBindings?.length) bindings.set(loop.param, shape)
  for (const binding of loop.paramBindings ?? []) {
    const member = (binding.segments ?? []).reduce<SeedShape | undefined>(
      (current, segment) => seedMember(current, segment.kind === 'field' ? segment.key : String(segment.index)),
      shape,
    )
    if (member) bindings.set(binding.name, member)
  }
  host.seedRowBindings.set(hit.frame, bindings)
}

/**
 * Bind the loop row's range variables: a destructure param's accessors on the
 * synthetic range var, a `.keys()` param, or the plain range index. Returns
 * whether a destructure binding map was pushed.
 */
function bindLoopRowVars(
  host: LoopRenderHost,
  loop: IRLoop,
  supportableDestructure: boolean,
  param: string,
  rangeIndex: string,
  rangeValue: string,
  addedLoopVars: string[],
  seedRow: SeedShape | undefined,
  wholePair: { scopeLoop: LoopBindingSource; pairVar: string } | undefined,
): boolean {
  if (supportableDestructure) {
    // Bindings resolve against the synthetic `$__bf_item` range var.
    const built = wholePair
      ? { bindings: new Map([[param, wholePair.pairVar]]), restExcludes: new Map<string, { parent: string; excludeKeys: string[] }>() }
      : buildDestructureBindingMap(host, loop, rangeValue, seedRow)
    // A binding to a `bf.Opt[T]` row field reads its JS value (`bf_js`).
    for (const b of loop.paramBindings ?? []) {
      const accessor = built.bindings.get(b.name)
      if (!b.rest && accessor !== undefined) built.bindings.set(b.name, host.optBindingRead(b.name, accessor))
    }
    host.loopBindingStack().push(built.bindings)
    const firstBinding = (wholePair?.scopeLoop ?? loop).paramBindings?.[0]
    const rowFrame = firstBinding ? host.scope().lookup(firstBinding.name)?.frame : undefined
    if (rowFrame) host.destructureAccessors().set(rowFrame, built.bindings)
    host.loopRestExcludeStack().push(built.restExcludes)
    if (rangeIndex !== '_') {
      host.loopVarRefCount().set(rangeIndex, (host.loopVarRefCount().get(rangeIndex) ?? 0) + 1)
      addedLoopVars.push(rangeIndex)
    }
    return true
  } else if (loop.iterationShape === 'keys') {
    host.loopVarRefCount().set(param, (host.loopVarRefCount().get(param) ?? 0) + 1)
    addedLoopVars.push(param)
  } else {
    if (rangeIndex !== '_') {
      host.loopVarRefCount().set(rangeIndex, (host.loopVarRefCount().get(rangeIndex) ?? 0) + 1)
      addedLoopVars.push(rangeIndex)
    }
  }
  return false
}

/** Release the ref-counted loop variables {@link renderLoopRow} registered. */
function releaseLoopVars(host: LoopRenderHost, addedLoopVars: readonly string[]): void {
  for (const v of addedLoopVars) {
    const rc = (host.loopVarRefCount().get(v) ?? 1) - 1
    if (rc <= 0) host.loopVarRefCount().delete(v)
    else host.loopVarRefCount().set(v, rc)
  }
}

/** `goArray` wrapped in the sort pipeline of a `.sort(cmp).map()` loop (see the comment in {@link renderLoop}). */
function sortedLoopArray(host: LoopRenderHost, sortComparator: NonNullable<IRLoop['sortComparator']>, goArray: string): string {
  const sortEmit = (e: ParsedExpr) => host.renderParsedExpr(e)
  const cmpArrow = sortComparator.arrow
  const body = cmpArrow.kind === 'arrow' ? cmpArrow.body : cmpArrow
  const params = cmpArrow.kind === 'arrow' ? cmpArrow.params : []
  const sorted =
    emitSortEval(goArray, body, params, sortEmit, propsObjectIdentifier(host.ctx.state.propsObjectName), host.ctx.operandTyping()) ??
    emitBfSort(goArray, sortComparatorFromArrow(cmpArrow)!)
  return `(${sorted})`
}

/** The pieces of a `{{range}}` loop {@link renderFilteredLoop} assembles. */
interface FilteredLoopParts extends Omit<LoopRowRender, 'pairDecl'> {
  goArray: string
  rangeIndex: string
  rangeValue: string
  rowValueDecl: string
}

/** A `.filter().map()` loop: the row body gated on the predicate's `{{if}}`. */
function renderFilteredLoop(
  host: LoopRenderHost,
  loop: IRLoop,
  filterPredicate: NonNullable<IRLoop['filterPredicate']>,
  { goArray, rangeIndex, rangeValue, rowValueDecl, rowType, preambleAssignments, itemMarker, children }: FilteredLoopParts,
): string {
  const captureAliases = new Map<string, string>()

  const filterCond = filterCondition(host, loop, filterPredicate, rangeValue, rangeIndex, rowType, captureAliases)
  const captureDecls = [...captureAliases].map(([name, alias]) => `{{$${alias} := ${host.rowVarRef(name)}}}`).join('')

  // The preamble assignments sit INSIDE the `{{if}}`, matching JS
  // evaluation order: a `.filter(p).map(cb)` chain never runs `cb`'s
  // body for a filtered-out item.
  return `{{bfComment "loop:${loop.markerId}"}}${captureDecls}{{range $${rangeIndex}, $${rangeValue} := ${goArray}}}${rowValueDecl}{{if ${filterCond}}}${preambleAssignments}${itemMarker}${children}{{end}}{{end}}{{bfComment "/loop:${loop.markerId}"}}`
}

/**
 * The `{{if}}` condition of a `.filter().map()` loop. Fills `captureAliases`
 * with the enclosing range variables the predicate reads (#3396).
 */
function filterCondition(
  host: LoopRenderHost,
  loop: IRLoop,
  filterPredicate: NonNullable<IRLoop['filterPredicate']>,
  rangeValue: string,
  rangeIndex: string,
  rowType: TypeInfo | null,
  captureAliases: Map<string, string>,
): string {
  let filterCond: string
  if (filterPredicate.predicate) {
    // #2228: for a wrapper-slice loop (`.TodoItems` ranging over
    // TodoItemProps), `.` in the predicate is the WHOLE wrapper struct —
    // qualify `loop.filterPredicate.param` references through the
    // datum-carrying field (`.Todo.Done`, not `.Done`) so the emitted
    // `{{if}}` only ever dereferences fields the wrapper struct actually
    // has. `wrapperDatumField` returns `null` for a plain-element-body
    // loop, where `.` already IS the datum — `renderPredicateCondition`
    // then keeps emitting the bare `.`/`.Field` form unchanged.
    const datumField = wrapperDatumField(host, loop)
    // The predicate runs inside this loop's own `{{range}}`, whose
    // `$item`/`$index` would shadow an enclosing `$name` the predicate
    // captures (`.filter(t => t === name).map(name => …)`). Keep each such
    // enclosing value under a loop-scoped variable declared before the
    // range, and read that in the predicate (#3396).
    for (const declared of [rangeValue, rangeIndex]) {
      if (declared === '_' || host.filterCaptureAliases().has(declared)) continue
      if (host.lookupDestructureBinding(declared) !== undefined) continue
      if (host.isOuterRowItem(declared) || host.loopVarRefCount().has(declared)) {
        captureAliases.set(declared, `__bf_cap_${loop.markerId}_${declared}`)
      }
    }
    const prevAliases = host.filterCaptureAliases()
    host.setFilterCaptureAliases(new Map([...prevAliases, ...captureAliases]))
    try {
      const predicate = filterPredicate.predicate
      const shape = !datumField && loop.arrayParsed ? seedMember(host.seedShapeOf(loop.arrayParsed), null) : undefined
      filterCond = host.withPredicateRow(filterPredicate.param, rowType, () => renderPredicateCondition(
        host,
        predicate,
        filterPredicate.param,
        datumField,
        isFieldlessLoopRow(host, loop, rowType),
        shape,
      ))
    } finally {
      host.setFilterCaptureAliases(prevAliases)
    }
  } else {
    // Phase 1 always attaches the predicate; a missing one is refused,
    // never stood in for by a truthy constant that renders every row (#3534).
    const refusal = missingFilterPredicateRefusal(filterPredicate.raw, 'Go template')
    host.ctx.state.errors.push({
      code: 'BF101',
      severity: 'error',
      message: refusal.message,
      loc: host.makeLoc(),
      suggestion: { message: refusal.suggestion },
    })
    filterCond = 'true'
  }
  return filterCond
}

/**
 * Whether `loop`'s destructure param lowers to Go accessors; refuses one that
 * doesn't with BF104 (see the comment below).
 */
function checkLoopDestructure(host: LoopRenderHost, loop: IRLoop): boolean {
  // An array/object-destructure loop param (`([emoji, users]) => ...` or
  // `({ name, age }) => ...`) requires multi-variable `{{range $k, $v := ...}}`
  // semantics that Go templates don't provide for arbitrary tuples — the
  // adapter would otherwise emit `{{range $_, $[emoji, users] := .Entries}}`,
  // invalid Go template syntax. Surface this at build time instead of shipping
  // a broken `{{range}}` line.
  //
  // Check the IR's structured `paramBindings` field rather than string-matching
  // `loop.param`: Phase 1 populates it iff the param is a destructure pattern,
  // and the structured check is robust to formatting variants. `isLowerableLoopDestructure`
  // (#2087 Phase A/B) admits fixed bindings at ANY depth (`.field`, array-index,
  // nested combinations of either — `buildSegmentAccessor` walks the structured
  // `segments` path), array-rest (`[a, ...t]` → `bf_slice`), and object-rest
  // whose every use is a member read (`rest.flag`) or a `{...rest}` spread onto
  // an intrinsic element (→ `bf_omit`, see `emitSpread`). Still refused (BF104):
  // a bare-value object-rest use (`String(rest)`, `{rest}`, spread onto a
  // component), and a `.filter().map(destructure)` chain — those need either the
  // actual residual object or a filter-param retarget this lowering doesn't do.
  const destructure = !!(loop.paramBindings && loop.paramBindings.length > 0)
  const supportableDestructure = destructure && isLowerableLoopDestructure(loop)
  if (destructure && !supportableDestructure) {
    host.ctx.state.errors.push({
      code: 'BF104',
      severity: 'error',
      message: `Loop callback uses an array/object destructure pattern (\`${loop.param}\`) that the Go template adapter cannot lower — Go's \`{{range}}\` only supports single-name bindings.`,
      loc: loop.loc ?? host.makeLoc(),
      suggestion: {
        message:
          `Options:\n` +
          `  1. Rename the parameter to a single name and access tuple elements with index syntax in the body (e.g. \`entry => entry[0]\` instead of \`([k, v]) => ...\`).\n` +
          `  2. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
          `  3. Move the loop into a primitive that the adapter registers explicitly.`,
      },
    })
  }
  return supportableDestructure
}

/**
 * #2224 shape 1: render a static-array, plain-element-body loop's per-item
 * markup ONCE PER ITEM at template-generation time instead of a Go
 * `{{range}}` — `analyzeBakeableStaticElementLoop` has already verified
 * every expression in `loop.children` resolves against each item. Keeps
 * the SAME `<!--bf-loop:id--> ... <!--/bf-loop:id-->` marker pair a
 * dynamic loop emits (so the CSR-side static `forEach` wiring, compiled by
 * the separate `ir-to-client-js.ts` pass and untouched by this change,
 * still finds the same DOM range), and pushes `loop.param` /
 * `loop.depth` onto the SAME stacks `renderLoop`'s `{{range}}` path uses,
 * so `data-key`/`data-key-N` attribute-name derivation
 * (`renderAttributes`) is unaffected by which path rendered the loop. No
 * `itemMarker` (`loopItemMarker`) call: the analysis gate already refused
 * `bodyIsMultiRoot` / `bodyIsItemConditional` bodies, so it would always
 * return `''` here anyway.
 */
function renderUnrolledStaticElementLoop(host: LoopRenderHost, loop: IRLoop, items: readonly unknown[]): string {
  // Save/restore, not a plain assign — see the matching comment in
  // `renderLoop` (#2487): a nested loop inside this unrolled body must not
  // clobber `inLoop` for the remainder of an outer loop's rendering.
  const wasInLoopOuter = host.inLoop()
  host.setInLoop(true)
  host.loopWrapperStack().push(false)
  host.loopScalarItemStack().push(host.scalarLiteralLoopGoType(loop.arrayParsed, loop.itemType) !== null)
  // The bake gate (`analyzeBakeableStaticElementLoop`) already refused a
  // destructured or `.keys()`-shape param, so `loop` binds via `enterLoopRow`
  // unadjusted — always a plain item (#2482 Stage 3).
  const prevScope = host.scope()
  host.setScope(prevScope.enterLoopRow({ ...loop, rowType: loopRowType(host.ctx, loop, prevScope) }))

  let body = ''
  for (const item of items) {
    host.staticLoopItemStack().push({ param: loop.param, item })
    body += host.renderChildren(loop.children)
    host.staticLoopItemStack().pop()
    if (host.staticLoopBakeFailed()) {
      // Invariant violation (see `staticLoopBakeFailed`'s docstring): the
      // gate and this render pass disagreed. Surface it loudly instead of
      // shipping a template with `""` sentinels silently spliced in.
      host.setStaticLoopBakeFailed(false)
      host.ctx.state.errors.push({
        code: 'BF101',
        severity: 'error',
        message: `Loop array \`${loop.array.trim()}\` could not be fully unrolled — an expression in the loop body did not resolve against every item as the compile-time analysis expected.`,
        loc: loop.loc ?? host.makeLoc(),
        suggestion: {
          message: 'This indicates a bug in the Go adapter\'s static-loop unrolling (#2224) rather than an unsupported source pattern; please file a bug with a reproduction.',
        },
      })
      break
    }
  }

  host.setScope(prevScope)
  host.loopScalarItemStack().pop()
  host.loopWrapperStack().pop()
  host.setInLoop(wasInLoopOuter)

  return `{{bfComment "loop:${loop.markerId}"}}${body}{{bfComment "/loop:${loop.markerId}"}}`
}

/**
 * Per-item `<!--bf-loop-i-->` / `<!--bf-loop-i:KEY-->` start marker emitted
 * inside a `{{range}}` body. Multi-root Fragment items get the bare anchor;
 * whole-item conditional items get the key-bearing anchor so the client's
 * `mapArrayAnchored` can hydrate items that render no element.
 */
function loopItemMarker(host: LoopRenderHost, loop: { bodyIsMultiRoot?: boolean; bodyIsItemConditional?: boolean; key?: string | null }): string {
  // `bfComment` prepends `bf-`, so the argument is `"loop-i"`, not
  // `"bf-loop-i"` (which would double the prefix to `<!--bf-bf-loop-i-->`
  // — the same latent bug #2763's fixture caught on the Hono adapter).
  if (loop.bodyIsMultiRoot) return `{{bfComment "loop-i"}}`
  if (loop.bodyIsItemConditional && loop.key) {
    // `bfComment` prepends `bf-`, so `printf "loop-i:%v"` yields
    // `<!--bf-loop-i:KEY-->`. The key expression resolves against the current
    // range item (`.` context), matching `data-key`'s emission.
    // `bfEscapeCommentKey` (#2795 follow-up) neutralizes `-` so a key can't
    // spell `-->` and close the comment early — see its doc in `bf.go`.
    return `{{bfComment (printf "loop-i:%v" (bfEscapeCommentKey ${host.ctx.convertExpressionToGo(loop.key)}))}}`
  }
  return ''
}

/**
 * On a scalar wrapper row (`scalarWrapperRowLoops`) the range variable
 * holds the row wrapper; rebind it to the bare value (`.BfLoopItem`) at the
 * top of the row, so a `$g` read anywhere in the calling template — a
 * nested callback in the filter predicate, a preamble local — sees the
 * value, as `currentLoopItemRef` does for the dot.
 */
function scalarWrapperRowValueDecl(host: LoopRenderHost, loop: IRLoop, rangeValue: string): string {
  if (rangeValue === '_' || !host.ctx.state.scalarWrapperRowLoops.has(loop.markerId)) return ''
  return `{{$${rangeValue} := .${SCALAR_ROW_ITEM_FIELD}}}`
}

/** A loop over a primitive-literal array, or a scalar wrapper row (`scalarWrapperRowLoops`). */
function isScalarItemLoop(host: LoopRenderHost, loop: IRLoop): boolean {
  return host.scalarLiteralLoopGoType(loop.arrayParsed, loop.itemType) !== null || host.ctx.state.scalarWrapperRowLoops.has(loop.markerId)
}

/**
 * The type a rendered loop's row bindings carry: Phase 1's scalar
 * `itemType` (the callback param's checked type) when present, else the
 * array's declared element type (`loopRowType`), so a text sink can tell a
 * string row field from a number (`isKnownNonNumber`). The scalar answer
 * wins because a declared element type the adapter can't read
 * (`(string | null)[]`) would otherwise hide that the row is a scalar with
 * no fields (`isFieldlessRowType`).
 */
function renderLoopRowType(host: LoopRenderHost, loop: IRLoop): TypeInfo | null {
  return loop.itemType ?? loopRowType(host.ctx, loop, host.scope())
}

/**
 * The loop's row value has no fields: a scalar wrapper row
 * (`scalarWrapperRowLoops`), or a row typed as a scalar
 * (`isFieldlessRowType` of `rowType`, as the row's scope binding is
 * typed). A fused filter predicate's `w.length` then reads the value, not
 * a `.Length` field.
 */
function isFieldlessLoopRow(host: LoopRenderHost, loop: IRLoop, rowType: TypeInfo | null): boolean {
  return host.ctx.state.scalarWrapperRowLoops.has(loop.markerId) || isFieldlessRowType(rowType)
}

/**
 * #2228: the Go field name on the wrapper Props struct that carries the
 * loop datum, for a loop whose body IS a child component (`loop.childComponent`,
 * e.g. `.TodoItems` ranging over `TodoItemProps`). `{{range}}`'s dot context
 * for such a loop is the WHOLE wrapper struct (`TodoItemProps{ Todo Todo,
 * OnToggle ..., ... }`), not the raw per-item datum — so a filter predicate
 * (`t => !t.done`) referencing the loop param can't lower `t.done` straight
 * to `.Done` (no such top-level field; `html/template` fails at execute time
 * with `can't evaluate field Done in type TodoItemProps`). The datum lives
 * nested under whichever child prop was PASSED the loop param verbatim
 * (`todo={todo}` → field `Todo`, from `capitalizeFieldName('todo')` — the
 * SAME derivation `generateInputStruct`/`generatePropsStruct` use for every
 * other prop-to-field mapping, so this never invents a field name the
 * generated struct doesn't actually have). Returns `null` for a non-wrapper
 * loop, or when no prop's value is a bare reference to the loop param (the
 * datum isn't forwarded at all — nothing to qualify through).
 */
function wrapperDatumField(host: LoopRenderHost, loop: {
  childComponent?: IRLoopChildComponent
  param: string
  markerId: string
}): string | null {
  if (!loop.childComponent || !isRowsFieldLoop(loop, host.scope())) return null
  // A scalar wrapper row carries the bare value itself (`scalarWrapperRowLoops`).
  if (host.ctx.state.scalarWrapperRowLoops.has(loop.markerId)) return SCALAR_ROW_ITEM_FIELD
  for (const prop of loop.childComponent.props) {
    if (prop.isEventHandler) continue
    if (prop.value.kind !== 'expression') continue
    const parsed = prop.value.parsed
    const isBareParamRef = parsed
      ? parsed.kind === 'identifier' && parsed.name === loop.param
      : prop.value.expr.trim() === loop.param
    if (isBareParamRef) return capitalizeFieldName(prop.name)
  }
  return null
}

/**
 * Render a predicate for use in Go template `{{if}}` conditions, substituting
 * the loop parameter (e.g. `t` in `t.done`) with dot notation. `datumField`
 * (#2228) is the wrapper struct's datum-carrying field name (e.g. `"Todo"`)
 * for a loop whose body is a child component — see `wrapperDatumField` — so
 * `t.done` qualifies through it (`.Todo.Done`) instead of the bare `.Done`
 * `html/template` can't resolve on the wrapper Props struct. `undefined` for
 * a non-wrapper (plain-element-body) loop, where `.` already IS the datum.
 */
function renderPredicateCondition(host: LoopRenderHost, pred: ParsedExpr, param: string, datumField?: string | null, fieldlessParam = false, shape?: SeedShape): string {
  return renderFilterExpr(host.conditionExprHost, pred, param, new Map(), datumField ?? undefined, fieldlessParam, shape) ?? 'false'
}

/**
 * Map each destructure binding to its Go accessor on the range var (#2087
 * Phase B — `isLowerableLoopDestructure` admits every shape below):
 *
 *   - fixed binding (any depth): the FULL `segments` path over the range var
 *     (`id` → `$item.Id`, `head` in `cells: [head]` → `(index $item.Cells 0)`,
 *     `k` in `[k, v]` → `(index $item 0)`), or the `.length` read of the
 *     value the path ends on (`bf_length`) where the shared loop plan says so.
 *   - array-rest (`[first, ...tail]`): the PARENT `segments` prefix wrapped in
 *     `bf_slice` (`tail` → `(bf_slice $item 1)`) — this IS the binding's whole
 *     value, so it composes correctly both bare and under `.length` (`len
 *     (bf_slice $item 1)`, via the `member()` emitter's generic `len <obj>`
 *     arm).
 *   - object-rest (`{ id, ...rest }`): the bare PARENT accessor, so a member
 *     read (`rest.flag`) renders `$item.Flag` — the simplest lowering that
 *     keeps the already-green `rest-destructure-object-in-map` fixture byte-
 *     exact. A `{...rest}` SPREAD needs the residual (item minus the
 *     destructured siblings), which this map alone can't express; that case
 *     is tracked separately in the returned `restExcludes` map and consumed
 *     by `emitSpread`'s `bf_omit` lowering, not through this binding value.
 */
function buildDestructureBindingMap(
  host: LoopRenderHost,
  loop: IRLoop,
  rangeVar: string,
  seedRow: SeedShape | undefined,
): {
  bindings: Map<string, string>
  restExcludes: Map<string, { parent: string; excludeKeys: string[] }>
} {
  // Only the plan's destructure decision is read here.
  const plan = planLoop(loop, {
    scope: host.scope(),
    localConstants: host.ctx.state.localConstants,
    resolveLiteralConst: () => null,
    callbackLowering: { adapterName: 'Go template' },
    spellStatic: () => null,
  })
  const bindings = new Map(spellDestructureLocals(plan, `$${rangeVar}`, goDestructureSpelling(seedRow)).map(({ name, value }) => [name, value]))
  const restExcludes = new Map<string, { parent: string; excludeKeys: string[] }>()
  for (const b of loop.paramBindings ?? []) {
    // An object rest's own value is its bare parent accessor.
    if (b.rest?.kind === 'object') {
      restExcludes.set(b.name, { parent: bindings.get(b.name)!, excludeKeys: b.rest.exclude.map(k => k.key) })
    }
  }
  return { bindings, restExcludes }
}

/** How a destructure binding reads off the range var of a row of `shape`. */
function goDestructureSpelling(shape: SeedShape | undefined): DestructureSpelling {
  return {
    accessor: (item, segments) => buildSegmentAccessor(item, segments, shape),
    length: (parent) => `(bf_length ${parent})`,
    slice: (parent, from) => `(bf_slice ${parent} ${from})`,
    omit: (parent) => parent,
  }
}

/**
 * Walk a destructure binding's structured `segments` path (#2087 Phase A) into
 * a Go accessor over `base`. A `field` step appends `.<GoFieldName>` — dot
 * access resolves against a struct field OR a map key (Go template's
 * `evalField` supports both), and `goFieldNameForKey` produces a valid Go
 * identifier regardless of whether the SOURCE key was one (`cells` → `Cells`,
 * `data-priority` → `DataPriority`) — Go dot-syntax only requires the EMITTED
 * name to be a legal identifier, not the original JS key. An `index` step
 * has no dot-notation form. A settled row uses the same missing-element-safe
 * accessor as a direct index read; other rows keep the native `index` form.
 */
function buildSegmentAccessor(base: string, segments: readonly LoopBindingPathSegment[], shape?: SeedShape): string {
  let acc = base
  const settled = shape !== undefined
  let throughIndex = false
  for (const seg of segments) {
    const key = seg.kind === 'field' ? seg.key : String(seg.index)
    throughIndex ||= settled && seg.kind === 'index'
    const getter = seedMemberGetter(shape)
    acc = throughIndex || getter
      ? `(${renderGoGet(acc, JSON.stringify(key), getter)})`
      : seg.kind === 'field' ? `${acc}.${goFieldNameForKey(seg.key)}` : `(index ${acc} ${seg.index})`
    shape = seedMember(shape, key)
  }
  return acc
}

/**
 * Whether `name` reads the innermost enclosing loop's own row: its item
 * param, or a name destructured from it (#3313). Either is a field of the
 * row wrapper a forwarded-children define receives as its data.
 */
function isInnermostRowBinding(host: LoopRenderHost, name: string): boolean {
  const hit = host.scope().lookup(name)
  return hit !== null && hit.depth === 0 && (hit.binding.source === 'item' || hit.binding.source === 'destructure')
}

/**
 * #2445: per-row Go pipeline arguments for a child component nested inside
 * a COMPOSITE loop row (row root is a plain element — `<li><Badge
 * text={row.label}/></li>` — as opposed to the wrapper-slice case where the
 * loop body IS the component). `collectStaticChildInstancesRecursive`
 * registers such a child as an ordinary once-per-slot instance
 * (`$.<Name>SlotN`), built ONCE outside `{{range}}` by
 * `emitStaticChildInstances` — correct for props that don't depend on the
 * row, but stale for one that does (`text={row.label}` reads the same
 * value on every row). A loop-dependent prop is therefore re-applied per
 * row, at template-execution time, via the `bf_with_props` runtime helper
 * (the props-argument sibling of `bf_with_children`, which already does
 * this for per-row JSX children on the same shared instance).
 *
 * A prop with no loop-bound free identifier (`IRProp.freeIdentifiers`, IR-
 * build-time computed, #1267) is left on the constructor path — it's
 * already correct there, and skipping it keeps every currently-passing
 * fixture's emitted template byte-identical (no fixture in the corpus
 * reaches this method with a loop-dependent prop today).
 *
 * #2448 — `bf_with_props` overrides fields on the ALREADY-CONSTRUCTED
 * shared instance; it does not re-run `New<Child>Props`. A field the child
 * derives FROM the overridden prop at construction time (a memo body or a
 * signal's initial value) would keep whatever the one-shot constructor
 * computed and never update per row. Two outcomes, decided per child:
 *
 * - The child has a generated props rebuilder (`childRepropsReady`): the
 *   caller emits `bf_reprops` instead, which re-runs the real constructor
 *   per row so every derived field recomputes. Nothing is refused.
 * - It does not (its Input can't be reconstructed from Props — see
 *   `generateRepropsRegistration`'s eligibility gate): BF101 + `continue`,
 *   exactly like the unsupported-expression refusal a few lines below.
 *   Refusing beats emitting silently-stale output.
 *
 * #2457 — the `"Field"` half of each argument pair is the child's OWN Go
 * field name (resolved through `childPropFieldNames`), not the JSX
 * attribute name. For an un-aliased prop those are the same string; for an
 * aliased destructure (`{ n: count }`) the child's field is `Count` while
 * the JSX attribute is `n`, and emitting the attribute name left
 * `bf.WithProps`/`bf.RepropsAssign` with a name the struct has no field
 * for — silently dropped by the former, an unknown-field error from the
 * latter. Resolving it here, once, means both helpers only ever see a name
 * the struct actually has.
 *
 * Returns the space-joined `"Field" value …` argument list plus the helper
 * the caller must wrap it in, or null when nothing needs overriding (caller
 * keeps the bare `$.<Name>SlotN` reference).
 */
export function loopRowChildPropOverrides(
  host: LoopRenderHost,
  comp: IRComponent,
  rowItemOnly = false,
): {
  args: string | null
  helper: 'bf_with_props' | 'bf_reprops'
  bagEntries: Array<{ bagField: string; key: string; go: string }>
} | null {
  // #2822: every cross-file map below is keyed by the child's own
  // declared name, not the caller-local alias — see `importAliases`.
  // Diagnostics still name `comp.name` (what the user actually wrote in
  // the JSX) since that's the more useful reference for the reader.
  const declaredName = host.resolveChildName(comp.name)
  const childShape = host.childShape(declaredName)
  const args: string[] = []
  const bagEntries: Array<{ bagField: string; key: string; go: string }> = []
  // Set by the derived-field check below when at least one overridden prop
  // feeds a constructor-derived field AND the child can rebuild itself.
  let needsRebuild = false
  for (const prop of comp.props) {
    const lowered = lowerLoopRowChildProp(host, comp, prop, declaredName, childShape, rowItemOnly, bagEntries)
    if (lowered === null) continue
    if (lowered.rebuild) needsRebuild = true
    args.push(lowered.arg)
  }
  if (args.length === 0 && bagEntries.length === 0) return null
  return {
    args: args.length > 0 ? args.join(' ') : null,
    helper: needsRebuild ? 'bf_reprops' : 'bf_with_props',
    bagEntries,
  }
}

/**
 * The `"BfDataKey" value` argument pair that gives the row component of a
 * loop ranging over its own array (`rangedRowRoot`) its row's key: the
 * `data-key` a constructor-built row carries as `bf.String` of its key. Null
 * when the row has no key, or its key doesn't lower (refused loudly).
 */
export function rangedRowKeyArgs(host: LoopRenderHost, comp: IRComponent): string | null {
  const key = comp.props.find(p => p.name === 'key')
  if (key?.value.kind === 'literal') return `"BfDataKey" ${JSON.stringify(key.value.value)}`
  if (key?.value.kind !== 'expression') return null
  const go = lowerOverrideValue(host, comp, key, key.value, false)
  return go === null ? null : `"BfDataKey" (bf_string ${wrapIfMultiToken(go)})`
}

/** Row-dependent data is delivered per row. Static props use the constructor. */
function rowPropValue(host: LoopRenderHost, prop: IRProp, shape: ChildComponentShape | undefined) {
  if (prop.name === 'key' || prop.name === 'children' || prop.name.includes('-') || hasNoInputSlot(shape, prop.name)) return null
  const expr = prop.value
  if (expr.kind !== 'expression' || shape?.functionParamNames.has(prop.name)) return null
  if (expr.parsed?.kind === 'arrow' || (expr.parsed?.kind === 'unsupported' && expr.parsed.callable)) return null
  const free = prop.freeIdentifiers
  return free && [...free].some(name => host.isLoopShadowedName(name)) ? { expr, free } : null
}

/**
 * One prop of {@link loopRowChildPropOverrides}: its `"Field" value` argument
 * and whether it needs the rebuilder, or null when the prop is not overridden
 * per row (skipped, refused, or routed into `bagEntries`).
 */
function lowerLoopRowChildProp(
  host: LoopRenderHost,
  comp: IRComponent,
  prop: IRProp,
  declaredName: string,
  childShape: ChildComponentShape | undefined,
  rowItemOnly: boolean,
  bagEntries: Array<{ bagField: string; key: string; go: string }>,
): { arg: string; rebuild: boolean } | null {
  // `key`/`children` aren't Props-struct fields; callbacks have no
  // SSR value; a hyphenated name can't be a Go
  // field (same guard as `emitChildField`). A `/* @client *\/` prop is
  // delivered like any other when it lowers — the reference renders it
  // at SSR — and, being the escape, is skipped silently when it doesn't
  // (every refusal below checks `escaped`).
  const escaped = !!prop.clientOnly
  const value = rowPropValue(host, prop, childShape)
  if (!value) return null
  const { expr, free } = value
  const isRestBag = routesToRestBag(childShape, prop.name)
  // `rowItemOnly` (a wrapper-slice row's forwarded-children define): the
  // define runs as its own template with the row wrapper as its data, so
  // only the innermost row's fields (`.Field`, or a name destructured
  // from the row) are reachable there.
  // An outer row's binding is a `{{range}}` variable of the calling
  // template the define can't see — such a prop keeps the shared
  // instance's value.
  // The calling loop's index and callback locals ARE reachable when the
  // define rebinds them from the wrapper's `BfRowVars` (`wrapperRowVars`;
  // a scalar row's define has no wrapper to carry them) — but only for a
  // prop that reads nothing else: the row wrapper has no field for the
  // parent's state, so `checked={selected()[index]}` (the data-table
  // selection demo) would read a field the define's data lacks.
  if (rowItemOnly && isUnreachableFromRowDefine(host, free)) return null
  // #2448's derived-field staleness check only applies to a NAMED FIELD
  // override — `bf_with_props` patches struct fields the constructor may
  // derive OTHER fields from. A rest-bag entry is an opaque
  // `map[string]any` value nothing derives from, so it never needs a
  // rebuild and skips this check entirely.
  const rebuild = isRestBag ? false : derivedFieldRebuild(host, comp, prop, declaredName, escaped)
  if (rebuild === null) return null
  const lowered = lowerOverrideValue(host, comp, prop, expr, escaped)
  if (lowered === null) return null
  // A later `{...props}` spread carries the key when the caller passed it,
  // `null` / `undefined` included: the row's value applies only otherwise.
  const carried = spreadCarriedCallerKey(host.ctx, comp.props, prop.name, comp.children)
  const go = carried === null
    ? lowered
    : `(bf_ternary (bf_has ${host.rootRefPrefix()}BfCallerProps ${JSON.stringify(carried)}) (bf_get ${host.rootRefPrefix()}BfCallerProps ${JSON.stringify(carried)}) ${wrapIfMultiToken(lowered)})`
  // #3062: a rest-bag prop has no declared field — deliver its per-row
  // value through `bf_with_bag` (keyed by the RAW JSX attribute name,
  // same as `queueDynamicPropDefine`'s static sibling route) instead of
  // a `bf_with_props` field-name pair. Synced onto EVERY render-consulted
  // bag field (`restBagOverrideFields` — `Rest` for a `rest.x` member
  // read, plus any `Spread_N` an element spread of the same binding
  // renders from), not just `restBagField`, or the override lands on a
  // field the child's render never reads (#3062's actual failure mode).
  if (isRestBag) {
    const wrapped = wrapIfMultiToken(go)
    for (const bagField of restBagOverrideFields(childShape)) {
      bagEntries.push({ bagField, key: prop.name, go: wrapped })
    }
    return null
  }
  // Emit the CHILD's own PROPS field name, not the JSX attribute name —
  // `bf.WithProps`/`bf.RepropsAssign` patch the constructed PROPS
  // instance, and passing a name the struct doesn't have (an aliased
  // `{ n: count }` attribute) is a silent passthrough, not an error
  // (#2457). Stays LOCAL even though the child's Input field is
  // caller-facing. Falls back to the capitalized attribute for a
  // cross-file child this run's pre-pass never registered.
  const fieldName = host.childPropFieldName(declaredName, prop.name) ?? capitalizeFieldName(prop.name)
  if (rebuild && !host.repropsOwner().has(declaredName)) {
    // The first parent that needs to rebuild owns the Go registration.
    host.repropsOwner().set(declaredName, host.ctx.state.componentName)
  }
  return { arg: `${JSON.stringify(fieldName)} ${wrapIfMultiToken(go)}`, rebuild }
}

/**
 * Whether a prop reading `free` can't be re-applied inside a wrapper-slice
 * row's forwarded-children define (see the comment at the call site).
 */
function isUnreachableFromRowDefine(host: LoopRenderHost, free: ReadonlySet<string>): boolean {
  const rowVars = host.wrapperRowVarNames()
  const reachable = (name: string): boolean => isInnermostRowBinding(host, name) || !!rowVars?.has(name)
  const unreachable = [...free].some(name => host.isLoopShadowedName(name) && !reachable(name))
  const readsRowVar = [...free].some(name => !isInnermostRowBinding(host, name) && !!rowVars?.has(name))
  return unreachable || (readsRowVar && ![...free].every(reachable))
}

/**
 * Whether overriding `prop` needs the child's rebuilder, or null when the
 * override is refused (or skipped for a `@client` prop). The child's
 * constructor is the only place two things are computed from the prop: a
 * constructor-derived field of its own (#2448), and the Props of a component
 * it renders and hands the prop on to (`<Row n={row.n}>` whose template has
 * `<Counter initial={n} />`). Patching the child's own field per row reaches
 * neither.
 */
function derivedFieldRebuild(
  host: LoopRenderHost,
  comp: IRComponent,
  prop: IRProp,
  declaredName: string,
  escaped: boolean,
): boolean | null {
  const staleField = derivedFieldReading(host.childDerivedFieldDeps(comp, declaredName), prop.name)
  const forward = staleField ? undefined : host.childNestedForward(comp, declaredName, prop.name)
  if (!staleField && !forward) return false
  if (host.childRepropsReady(declaredName)) return true
  if (escaped) return null
  host.ctx.state.errors.push({
    code: 'BF101',
    severity: 'error',
    message: staleField
      ? `Prop '${prop.name}' on <${comp.name}> nested inside a dynamic loop row is overridden per row, but <${comp.name}>'s '${staleField}' field is computed from '${prop.name}' when the shared instance is first constructed and won't recompute per row — it would keep the first row's value on every row.`
      : `Prop '${prop.name}' on <${comp.name}> in a loop row is overridden per row, but <${comp.name}> passes '${prop.name}' to <${forward!.child}>'s '${forward!.prop}' prop when its props are constructed, and the Go template adapter cannot rebuild <${comp.name}> per row — <${forward!.child}> would not receive the row's value.`,
    loc: prop.loc,
    suggestion: {
      message: staleField
        ? `Mark this loop position '@client' to render <${comp.name}> client-side, or compute '${staleField}' in the parent and pass it to <${comp.name}> as a plain prop instead of deriving it inside <${comp.name}>.`
        : `Mark this loop position '@client' to render <${comp.name}> client-side, or render <${forward!.child}> in the loop row itself instead of inside <${comp.name}>.`,
    },
  })
  return null
}

/**
 * The per-row Go pipeline argument for `prop`'s value, or null when it doesn't
 * lower (refused, or skipped for a `@client` prop).
 */
function lowerOverrideValue(
  host: LoopRenderHost,
  comp: IRComponent,
  prop: IRProp,
  value: Extract<IRProp['value'], { kind: 'expression' }>,
  escaped: boolean,
): string | null {
  const exprOut: { parsed?: ParsedExpr } = {}
  const errorCountBefore = host.ctx.state.errors.length
  let go = host.ctx.convertExpressionToGo(value.expr, exprOut, value.parsed)
  if (host.ctx.state.errors.length > errorCountBefore) {
    if (escaped) {
      host.ctx.state.errors.length = errorCountBefore
      return null
    }
    // `convertExpressionToGo` already pushed its own BF101 for an
    // unsupported expression and returned the `""` sentinel — using it
    // here would silently clobber the field with an empty string (or,
    // for a non-string field, fail at template EXECUTE time instead of
    // this compile time). Leave the prop on the constructor path; the
    // reported error already surfaces the real problem. `loc` defaults
    // to `convertExpressionToGo`'s own `this.makeLoc()` placeholder —
    // repoint the newly-pushed error(s) at the prop's real source
    // location, same as the fragment-refusal error below.
    for (let i = errorCountBefore; i < host.ctx.state.errors.length; i++) {
      host.ctx.state.errors[i].loc = prop.loc
    }
    return null
  }
  // A ternary or template literal (`row.on ? "yes" : "no"`, `` `#${row.id}
  // ${row.label}` ``) in this ARGUMENT position (a `bf_with_props`/
  // `bf_reprops` value, not a text position) must lower through the
  // shared value-operand door (#2863/#2335) — `convertExpressionToGo`'s
  // generic path returns `templateLiteral()`'s TEXT-position mixed
  // literal-text-plus-`{{…}}`-actions form for a template literal, which
  // is not a legal bare pipeline argument (multi-part) or needed an
  // ad-hoc single-part unwrap here (this replaces both). Recompute from
  // the already-validated `exprOut.parsed` tree rather than trying to
  // unwrap or refuse the text-position string after the fact.
  if (exprOut.parsed?.kind === 'template-literal' || exprOut.parsed?.kind === 'conditional') {
    go = lowerValueOperand(host.ctx, exprOut.parsed)
  } else if (host.isTemplateFragment(go, exprOut.parsed?.kind)) {
    // A genuine `{{if}}...{{end}}`-shaped (or other `{{`-leading action)
    // fragment can't be a bare pipeline argument — refuse loudly rather
    // than silently dropping the prop (the #2445 bug was exactly a
    // silent drop one level up).
    if (escaped) return null
    host.ctx.state.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Prop '${prop.name}' on <${comp.name}> nested inside a dynamic loop row reads the row but can't be lowered to a Go template pipeline argument`,
      loc: prop.loc,
    })
    return null
  }
  return go
}
