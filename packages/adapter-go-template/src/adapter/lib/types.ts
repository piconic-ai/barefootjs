/**
 * Internal type definitions for the Go html/template adapter: the adapter's
 * intermediate bookkeeping shapes (nested-component info, static child
 * instances, spread slots, ctor-lowering scope, …) plus the public
 * `GoTemplateAdapterOptions`. Pure type surface — no behaviour.
 */

import { collectContextConsumers, type IRMetadata } from '@barefootjs/jsx'
import type { ChildInputDestination } from '../value/static-constructor-value.ts'
import { capitalizeFieldName } from './go-naming.ts'
import type {
  BindingScope,
  HigherOrderMethod,
  IRComponent,
  IRLoopChildComponent,
  IRNode,
  IRProp,
  LoopParamBinding,
  ParsedExpr,
  TypeInfo,
  JsSourceText,
} from '@barefootjs/jsx'

/**
 * Go-template adapter's IRNode render context. Only `isRootOfClientComponent`
 * is consumed today (forwarded into `renderComponent` / `renderIfStatement`);
 * the type stays open so future render-position flags can be added without
 * widening the `IRNodeEmitter` contract.
 */
export type GoRenderCtx = {
  isRootOfClientComponent?: boolean
}

/**
 * Extended nested component info that tracks whether the component
 * comes from a dynamic (signal) array loop vs a static array loop.
 */
export interface NestedComponentInfo extends IRLoopChildComponent {
  isDynamic: boolean
  isPropDerived: boolean
  /**
   * True when the enclosing loop carries a `/* @client *\/` directive
   * (`loop.clientOnly`, #2627). `renderLoop`'s FIRST branch short-circuits a
   * clientOnly loop to bare start/end comment markers — the SSR template
   * never references this nested component's Go field, no matter how
   * `isDynamic`/`isPropDerived` classify its array. Combined with
   * `!isDynamic && !isPropDerived` (a clientOnly loop whose array is
   * neither a real signal/memo NOR a direct prop reference — e.g.
   * `Object.entries(props.tags).filter(...)`), there is no Go value to
   * seed an Input/Props field FROM at all: the array is a function-scope
   * computed local that `renderLoop`'s own BF101 gate refuses to bind as a
   * template variable for a non-clientOnly loop. See
   * `GoTemplateAdapter.isOrphanedClientOnlyNested`.
   */
  clientOnly?: boolean
  /** The enclosing loop's `key` expression (e.g. `item.label`) and map param
   *  name (`item`), so the loop-child init can stamp `data-key` per item. */
  loopKey?: string
  loopParam?: string
  /** The loop param's destructured bindings (`({ id, tone }) => …`), when
   *  it is a destructure: `loopParam` then holds the raw pattern text, and a
   *  row read resolves through these (`lib/loop-row-path.ts`). */
  loopParamBindings?: readonly LoopParamBinding[]
  /** The loop callback's index param (`(item, i) => …`), when it binds one. */
  loopIndex?: string | null
  /** The loop body component's JSX children. Non-empty when those children need
   *  a companion define rendered via `bf_with_children` + `bf_tmpl`. */
  bodyChildren?: IRNode[]
  /** The loop's array expression for baking (e.g. `sortedData()`) */
  loopArray?: string
  /** Structured parse of `loopArray` (the loop's `array` string), carried so
   *  scalar-literal loop typing reads the tree instead of re-parsing. */
  loopArrayParsed?: ParsedExpr
  /** The enclosing loop's `markerId` (e.g. `l0`) for unique naming */
  loopMarkerId?: string
  /** The loop item's TS type (`Payment` from `sortedData().map(payment => …)`),
   *  resolved to Go struct fields for the wrapper struct's datum fields. */
  loopItemType?: TypeInfo | null
  /**
   * The row scope of the loop whose body IS this component, entered via
   * `BindingScope.enterLoopRow` (`findNestedComponents`). No other loop's
   * row encloses it (`isRowsFieldLoop`), so its array expression reads the
   * component's own bindings. A prop reading one of the row's names is row-
   * dependent: the constructor runs once, outside the row, so the wrapper-
   * construction sites skip it.
   */
  rowScope: BindingScope
  /**
   * The loop-body component's own full `IRProp`s — unlike the trimmed `props`
   * copy on `IRLoopChildComponent`, these carry `freeIdentifiers`, `loc` and
   * `clientOnly`, which the constructor-side prop lowering
   * (`lowerChildInputFields`) needs.
   */
  rowProps: readonly IRProp[]
}

export interface StaticChildInstance {
  /** The call in the IR: its scope-unit facts (`opens`, `inUnit`, `passedVia`, `unsendableProps`). */
  call: IRComponent
  name: string
  slotId: string
  props: IRProp[]
  /** The call's JSX children (`children={<…/>}` included): the last writer of `children`. */
  children: IRNode[]
  fieldName: string
  /** Concatenated text content from JSX children (e.g. `+1` for
   *  `<Button>+1</Button>`). Null when children include any non-text node;
   *  those take the `childrenHtml` path if purely static HTML, else dropped. */
  childrenText: string | null
  /** Rendered Go-template fragment for purely-static, non-text JSX children,
   *  forwarded via `Children: template.HTML(...)` so the child's
   *  `{{or .Children ""}}` skips re-escaping. Null when children are text-only
   *  or absent, OR when the fragment contains any `{{...}}` action (those
   *  wouldn't re-evaluate through the parent's `{{.Children}}` read — kept on
   *  the drop path). */
  childrenHtml: string | null
  /** Go string-concat expression for hoisted-JSX children that carry a
   *  `needsScope` root (`children={<span/>}`). The root's `bf-s` resolves to
   *  the PARENT scope, so the fragment can't bake to a static string — the
   *  runtime `scopeID` is spliced in (`"<span bf-s=\"" + scopeID + "\">x</span>"`).
   *  Null when static `childrenHtml` already covers the children, or when any
   *  other template action survives (genuinely dynamic — drop path). */
  childrenScopedHtmlExpr: string | null
  /**
   * Context values from enclosing `<Ctx.Provider value>` ancestors
   * (`createContext` identifier → Go value literal), wired into this child
   * slot's input against its own context-consumer fields. Empty/undefined when
   * the child isn't under any provider.
   */
  contextBindings?: ReadonlyMap<string, string>
  /**
   * The row scope enclosing this instance: the scope the collection walk
   * started from (a loop-body component's `rowScope` for its forwarded
   * children) plus every loop it descended through, entered via
   * `BindingScope.enterLoopRow`. The loop-row wrapper sites read it to skip
   * a row-dependent prop at constructor time.
   */
  rowScope: BindingScope
}

/**
 * Cross-component shape of a child component the parent renders.
 * `paramNames` are the child's declared `propsParams`; `restBagField` is the
 * Go field name of the child's open-ended rest bag
 * (`Capitalize(restPropsName)`), or null when the child has no `...props` rest.
 */
export interface ChildComponentShape {
  serverReadKeys: ReadonlySet<string>
  functionParamNames: ReadonlySet<string>
  paramNames: Set<string>
  restBagField: string | null
  /**
   * The Go field name(s) an element-spread of the child's OWN rest binding
   * (`{...rest}` on the child's root, as opposed to a member read like
   * `rest.header`) actually renders from — `Spread_<slotId>` fields
   * (IR-build-time-assigned, `jsx-to-ir.ts`'s `spreadIdCounter`), collected
   * structurally off the child's own JSX tree at shape-registration time.
   * `restBagField` (`Rest`) is a SEPARATE struct field the child's own
   * `New<Child>Props` seeds with the identical map (`Spread_0: in.Rest,
   * Rest: in.Rest`) but which the template never reads back — a dynamic
   * per-instance override (`bf_with_bag`, #2805/#3062) that patches only
   * `restBagField` leaves whichever `Spread_N` field the render actually
   * consults stale. Empty when the child has no such element spread (the
   * #2805 shape, `rest.header`, needs no entry here — `restBagField` alone
   * is what that read consults). See `routesToRestBag`'s docstring for the
   * shared-decision rule this closes for `emitChildField` /
   * `queueDynamicPropDefine` / `loopRowChildPropOverrides` alike.
   */
  restBagSpreadFields: readonly string[]
  /**
   * Child param names whose Go field is `map[string]interface{}` — an optional
   * object/named-interface prop (`opts?: EmblaOptionsType`), OR a REQUIRED
   * anonymous-object prop whose synthesized struct name (#2674) collided with
   * an existing local type and fell back to the map convention (#2925). A
   * parent passing an inline object literal to such a param bakes it to a Go
   * map literal so the keys round-trip faithfully.
   */
  mapTypedParamNames: Set<string>
  /**
   * Child param names whose Go field is a synthesized struct (#2674) — a
   * REQUIRED anonymous-object prop (`value: { v: () => number }`; an OPTIONAL
   * one lowers to `map[string]interface{}` instead, see `mapTypedParamNames`
   * above). A parent baking an inline object literal into such a param must
   * target the named struct (`DisplayValue{V: 5}`), not a map — the two are
   * NOT Go-interchangeable (#2925). `goType` is the struct's synthesized Go
   * name; `fields` maps each source property key to its Go field name
   * (`planSynthPropStructs`/`structFieldLayout`'s shared naming decision).
   */
  structTypedObjectParams: ReadonlyMap<string, { goType: string; fields: ReadonlyMap<string, string> }>
  /**
   * Caller-facing param names whose declared type can't hold a function:
   * a primitive, an array, or a union of only those (`isCertainlyDataType`).
   * Anything else — an object, a named/aliased type (an aliased function
   * type resolves to `kind: 'interface'` with no member walk), `unknown` —
   * is left out: absence means "can't tell", never "a function".
   */
  dataTypedParamNames: ReadonlySet<string>
  /**
   * Each caller-facing param name's `<Child>Input` field Go type as the
   * parent can resolve it: exact for a scalar param (the child's own
   * usage-driven nillable flip, `resolvePropGoType`, can still widen an
   * optional one to `interface{}`, which only accepts more), but NOT for an
   * object-shaped one, whose struct the child synthesizes later
   * (`structTypedObjectParams`). What a parent assigning a scalar Go value
   * it already typed (a loop row's field, `emitPropArrayChildRows`) checks
   * assignability against.
   */
  paramGoTypes: ReadonlyMap<string, string>
  /** Types and struct members of the child's generated Input fields. */
  constructorInputs: ReadonlyMap<string, ChildInputDestination>
  /**
   * Caller-facing names of the params whose Input field is the nillable
   * `interface{}` after the child's own usage-driven flips
   * (`resolvePropGoType` via `collectNillablePropNames`). A parent forwarding
   * a value that may be nil keeps it whole only into these (#3323).
   */
  nillableParamNames: ReadonlySet<string>
  /**
   * Caller-facing names of the params whose Input field is a `bf.Opt[T]`
   * (`isOptInputParam`): the parent passes the JS value as it is, and
   * `bf.Coerce` keeps its state (`undefined` apart from `null`).
   */
  optParamNames: ReadonlySet<string>
  /**
   * Caller-facing params declared as an array of one scalar family
   * (`string[]`, `number[]`, `boolean[]`) whose Input field is that typed
   * slice (no usage-driven override). An inline array literal the parent
   * passes to one bakes against this type (`[]string{"a"}`), not the
   * untyped `[]interface{}` Go would refuse to assign.
   */
  scalarArrayParamTypes: ReadonlyMap<string, TypeInfo>
}

/**
 * Whether a declared prop type certainly can't hold a function: a primitive,
 * an array, or a union made only of those. Conservative — any other kind
 * answers false, since the analyzer's `TypeInfo` is syntactic (no checker)
 * and a named type may alias a function type.
 */
export function isCertainlyDataType(type: TypeInfo): boolean {
  if (type.kind === 'primitive' || type.kind === 'array') return true
  if (type.kind === 'union') return (type.unionTypes ?? []).length > 0 && type.unionTypes!.every(isCertainlyDataType)
  return false
}

/** An array whose element is one scalar family: `string[]`, `number[]`, `boolean[]`. */
export function isScalarArrayType(type: TypeInfo): boolean {
  const el = type.kind === 'array' ? type.elementType : undefined
  return el?.kind === 'primitive' && (el.primitive === 'string' || el.primitive === 'number' || el.primitive === 'boolean')
}

/**
 * True when a JSX attribute the parent passes has no declared field on the
 * child at all and can only reach it through the child's rest-bag spread
 * (`function Card({ children, ...rest }) { ... rest.header ... }`) — the
 * shape #2805's `bf_with_bag` route exists for. Shared by every call site
 * that must decide field-targeted delivery (`bf_with_props`) vs rest-bag
 * delivery (`bf_with_bag`) for the SAME prop: the static bake
 * (`emitChildField`), the dynamic named-children-prop route
 * (`queueDynamicPropDefine`), and the loop-row override route
 * (`loopRowChildPropOverrides`) all answer this question and must agree —
 * "one decision, two implementations" is exactly the defect class a single
 * shared predicate closes.
 */
export function routesToRestBag(shape: ChildComponentShape | undefined, jsxName: string): boolean {
  return !!shape?.restBagField && !shape.paramNames.has(jsxName)
}

/**
 * True when the child neither declares `jsxName` nor collects undeclared
 * props in a rest bag (`restBagBinding`): its `<Child>Input` has no field
 * the value could go to. JS hands such a prop over and the child never
 * reads it, so the parent drops it. False when the child's shape is unknown.
 */
export function hasNoInputSlot(shape: ChildComponentShape | undefined, jsxName: string): boolean {
  return !!shape && !shape.restBagField && !shape.paramNames.has(jsxName)
}

/**
 * The binding whose undeclared keys the component's open-ended rest bag
 * holds, or null when it has none. A destructured rest (`{ a, ...rest }`)
 * is one; so is a props object the component reads as a whole
 * (`<b {...props}>`, `IRMetadata.propsObjectObservedWhole`), whose
 * undeclared keys a caller delivers through the same bag. The bag's Go field
 * name is {@link restBagField}'s.
 */
export function restBagBinding(
  meta: { restPropsName?: string | null; propsObjectName: string | null; propsObjectObservedWhole?: boolean },
): string | null {
  if (meta.restPropsName) return meta.restPropsName
  return meta.propsObjectName && meta.propsObjectObservedWhole ? meta.propsObjectName : null
}

/** Fields every generated `<C>Input` / `<C>Props` struct may carry besides the component's own. */
const GENERATED_STRUCT_FIELDS: ReadonlySet<string> = new Set([
  'ScopeID', 'BfParent', 'BfMount', 'BfDataKey', 'BfCallerProps', 'BfIsChild', 'BfIsRoot', 'BfNoHost',
  'BfRowVars', 'BfLoopItem', 'Scripts', 'Portals', 'SearchParams',
])

/**
 * The Go field of the component's rest bag (`restBagBinding`) on its Input
 * and Props structs, or null when it has none: `Capitalize(binding)`
 * (prefixed `Bag` when it falls in the `Spread_<slot>` namespace), with `_`
 * appended until it is no generated field (`ScopeID`, `BfParent`, …) and no
 * field of the component's own params, signals, memos or context consumers.
 * A rest named `scopeID` gets `ScopeID_`; `spread_s0` gets `BagSpread_s0`.
 * Every site that writes or reads the bag uses this one name.
 */
export function restBagField(meta: IRMetadata): string | null {
  const binding = restBagBinding(meta)
  if (!binding) return null
  const taken = new Set<string>(GENERATED_STRUCT_FIELDS)
  for (const p of meta.propsParams ?? []) {
    if (p.isRest) continue
    taken.add(capitalizeFieldName(p.name))
    taken.add(capitalizeFieldName(p.sourceName ?? p.name))
  }
  for (const s of meta.signals ?? []) taken.add(capitalizeFieldName(s.getter))
  for (const m of meta.memos ?? []) taken.add(capitalizeFieldName(m.name))
  for (const c of collectContextConsumers(meta)) taken.add(capitalizeFieldName(c.localName))
  // `Spread_<slot>` is a whole namespace of element-spread bags, and appending
  // `_` keeps the prefix, so a binding in it moves out first (`Bag` prefix).
  let field = capitalizeFieldName(binding)
  if (field.startsWith('Spread_')) field = `Bag${field}`
  while (taken.has(field)) field += '_'
  return field
}

/**
 * Every Go field name a dynamic per-instance rest-bag override (`bf_with_bag`,
 * #2805/#3062) must patch to actually reach the child's render — `restBagField`
 * (`Rest`, what a `rest.x` member read consults) PLUS any `restBagSpreadFields`
 * (`Spread_N`, what a `{...rest}` element spread consults). Both are seeded
 * from the identical map at construction time but are SEPARATE struct fields
 * (`New<Child>Props`: `Spread_0: in.Rest, Rest: in.Rest`) — patching only one
 * leaves whichever one the child's render actually reads stale. Empty (never
 * called) when `shape` has no rest bag at all.
 */
export function restBagOverrideFields(shape: ChildComponentShape | undefined): readonly string[] {
  if (!shape?.restBagField) return []
  return [shape.restBagField, ...shape.restBagSpreadFields]
}

/**
 * A parent baking an inline object literal (`value={{ v: count }}`) into a
 * child prop must know whether the child's Go field for that prop is a
 * `map[string]interface{}` or a synthesized struct — the two literal forms
 * are not interchangeable Go (#2925). `undefined` means neither registry
 * entry applies (the prop isn't object-typed on the child at all, or its
 * type is a named interface/`interface` reference rather than an anonymous
 * object — out of scope for this decision, see `structTypedObjectParams`'s
 * docstring).
 */
export type ObjectBakeTarget =
  | { kind: 'map' }
  | { kind: 'struct'; goType: string; fields: ReadonlyMap<string, string> }

export function objectBakeTargetFor(
  shape: ChildComponentShape | undefined,
  jsxName: string,
): ObjectBakeTarget | undefined {
  const struct = shape?.structTypedObjectParams.get(jsxName)
  if (struct) return { kind: 'struct', goType: struct.goType, fields: struct.fields }
  if (shape?.mapTypedParamNames.has(jsxName)) return { kind: 'map' }
  return undefined
}

/**
 * Top-level (non-loop) JSX intrinsic-element spread slot. The adapter emits one
 * `Spread_<slotId> map[string]any` field on the component's Props struct and
 * initialises it in `NewXxxProps` from the source JS expression. Loop-internal
 * spreads don't appear here — they emit the bag inline via the loop's iteration
 * variable instead.
 *
 * `bagSource` records how the bag is supplied:
 * - `'inline'`: constructed inside `NewXxxProps` from compile-time-known data
 *   (signal initial values, prop refs, propsObject enumeration). No Input field.
 * - `'input-bag'`: provided by the caller as a `Spread_<slotId> map[string]any`
 *   field on the Input struct (for `restPropsName` spreads whose keys are
 *   open-ended and can't be enumerated under Go's static typing).
 */
export interface SpreadSlotInfo {
  slotId: string
  expr: string
  /**
   * Best-effort structured parse of `expr`. Lets the conditional inline-object
   * spread lower from the tree instead of re-parsing `expr`. When absent, a
   * non-conditional / `unsupported` tree falls through to the other spread
   * shapes.
   */
  parsed: ParsedExpr | undefined
  templateExpr: JsSourceText | undefined
  bagSource: 'inline' | 'input-bag'
}

/**
 * Hoisted local var representing a prop with a signal-time `??` fallback. Used
 * to share the fallback-applied value across the prop, signal, and memo fields.
 */
export interface PropFallbackVar {
  /** Local variable name (typically the lowercase prop identifier). */
  varName: string
  /**
   * Capitalised Go field name on the `Input` struct — caller-facing
   * (`sourceName ?? name`, #2525), since every reader does `in.${fieldName}`.
   */
  fieldName: string
  /** Go literal used when the input value equals its zero value. */
  goFallback: string
  /** Go zero literal for the prop's type (`0`, `""`, etc.). */
  zeroLiteral: string
  /**
   * Set when the prop lowered to the nillable `interface{}` representation
   * (#2248): the concrete scalar Go type (`string`/`int`/`float64`/`bool`)
   * the constructor materializes the hoisted local as. Presence switches
   * the emission from the zero-value check (`if v == 0`) to a nil check
   * (`if in.X != nil`), which is what makes an explicit `''`/`0` input
   * distinguishable from an absent one.
   */
  assertType?: string
  /**
   * Set when the prop's field is an `interface{}` holding its JS value and
   * the hoisted local keeps that type (a `boolean | string` prop, #3789):
   * the fallback applies on a nullish value, as `??` does. The zero-value
   * check compares the boxed value with the fallback type's zero literal,
   * which an absent prop (nil) never equals and a passed `''` does.
   */
  boxed?: true
  /**
   * #2683: set when this fallback var was hoisted from a signal's
   * COLLISION-DERIVATION initializer (`(props.X ?? <lit>) <op> <int>`, where
   * the signal's Go field name collides with prop X's) rather than a plain
   * `props.X ?? <lit>`. `varName` above still holds only the coalesced RAW
   * value (the presence-check declaration is unchanged) — this records the
   * arithmetic wrap the props-field loop applies ON TOP of it so the shared
   * field carries the FULLY DERIVED value, not just the coalesce result.
   */
  collisionWrap?: { operator: string; operand: string }
}

/**
 * Scope for `lowerCtorExpr` — lowering a JS expression to Go in the
 * `NewXxxProps` constructor context.
 */
export interface CtorLowerEnv {
  /** Local names bound to `searchParams()` (`const sp = searchParams()`). */
  searchParamsVars: Set<string>
  /** Helper-param name → its already-lowered Go argument, for inlining. */
  params: Map<string, string>
  /** Component-scope const names currently being inlined (cycle guard). */
  consts?: Set<string>
}

export interface GoTemplateAdapterOptions {
  /** Go package name for generated types (default: 'components') */
  packageName?: string

  /**
   * Base path for client JS files (e.g., '/static/client/').
   * Used to generate script registration paths.
   */
  clientJsBasePath?: string

  /**
   * Path to barefoot.js runtime (e.g., '/static/client/barefoot.js').
   */
  barefootJsPath?: string
}

/**
 * Single source of truth for the Go adapter's template-primitive surface. Each
 * entry pairs the expected arity with the emit function so the two derived maps
 * (`templatePrimitives` and `templatePrimitiveArities`) can't drift out of sync.
 */
export interface PrimitiveSpec {
  arity: number
  emit: (args: string[]) => string
}

/**
 * Local re-materialisation of the (removed) `higher-order` ParsedExpr variant
 * (#2018 P5). Predicate callback methods (`.filter`/`.find`/`.every`/…) now
 * arrive as a generic `call` routed through `callbackMethod`; the structured
 * template-block / `bf_*` fallbacks still want the old destructured shape, so
 * `callbackMethod` rebuilds this from the arrow and threads it through the
 * `renderHigherOrder*` helpers unchanged.
 */
export type HigherOrderShape = {
  method: HigherOrderMethod
  object: ParsedExpr
  param: string
  predicate: ParsedExpr
}
