import type { ParsedExpr } from '../expression-parser.ts'

/**
 * `BindingScope`: the one shared, immutable, stack-shaped model of "names
 * bound by a loop callback" (#2482 Stage 0). Six independent ad-hoc
 * mechanisms across the compiler currently answer this same question —
 * `ctx.loopParams` (a mutated `Set<string>` in `jsx-to-ir.ts`),
 * `collectLoopBoundNames` (`adapters/loop-bound-names.ts`),
 * `resolveStaticLoopSource`'s `isNameShadowed` callback
 * (`static-literal.ts`), and others — each reimplementing the same
 * item/index/destructure/preamble-local bookkeeping with its own bugs and
 * its own blind spots. This module is the single door those mechanisms
 * migrate onto in later stages (Stage 0 only ships the service + tests;
 * NO call site is migrated yet).
 *
 * Immutability is the point, not an incidental style choice:
 * `ctx.loopParams` is `.add`/`.delete`-mutated as `jsx-to-ir.ts` walks in
 * and back out of nested loops, so a caller that forgets (or races) a
 * `.delete()` — or that holds a reference to the "current" set across a
 * push/pop it didn't expect — silently observes the WRONG scope. A
 * restore-bug of that shape is impossible by construction here:
 * `enterLoopRow`/`enterCallback` never mutate `this`, they return a NEW
 * `BindingScope` whose parent is untouched, so holding an old reference
 * always sees the scope as it was, and there is no delete step to forget.
 *
 * Filter/sort callback params (`.filter(x => ...)`, `.sort((a, b) => ...)`,
 * a nested arrow) are bound as `'callback'` frames via `enterCallback` —
 * never folded into a `'loop-row'` frame's bindings. They are a distinct
 * scope-introduction shape (an inner function's own parameter list, not a
 * row's item/index/destructure/preamble names) even though both end up
 * "just names you can't resolve against component-level state."
 */

/**
 * The identifier a template reads as the component's props object when the
 * component does not name one itself: `props.X` is the component's prop `X`
 * while no binding shadows `props` (#3693). A component that takes its props
 * as one object names it with its parameter (`function C(p)`), and
 * {@link BindingScope.forComponent} makes that name the props object instead.
 */
export const PROPS_OBJECT_IDENTIFIER = 'props'

/**
 * The identifier that names the props object of a component whose props
 * parameter is `propsObjectName` (`IRMetadata.propsObjectName`): that name
 * (`function C(p)` → `p`), or {@link PROPS_OBJECT_IDENTIFIER} when the
 * component destructures its props (`null`). The single answer to "which
 * identifier is the component's props object"; {@link BindingScope.propsObject}
 * carries it.
 */
export function propsObjectIdentifier(propsObjectName: string | null | undefined): string {
  return propsObjectName ?? PROPS_OBJECT_IDENTIFIER
}

/**
 * How a name inside a `ScopeFrame` came to be bound — the row shapes
 * (`'item'`/`'index'`/`'destructure'`/`'preamble'`) for `'loop-row'` frames,
 * `'param'` for `'callback'` frames. One shared type because both frame
 * kinds carry the same binding metadata.
 */
export type ScopeBindingSource = 'item' | 'index' | 'destructure' | 'preamble' | 'param'

export interface ScopeBinding {
  readonly source: ScopeBindingSource
  readonly stringValue?: boolean
  /**
   * The row a `'item'` / `'destructure'` binding reads: the loop's item type
   * and the accessor path from the item to the binding (empty for the plain
   * item). Absent when the loop has no item type or the binding is a rest
   * element. Lets a typed backend resolve the type of a row read
   * (`row.id`, a destructured `id`) at the read.
   */
  readonly row?: { readonly itemType: LoopValueType; readonly segments: readonly RowPathSegment[] }
  /** A fixed read from an array source, evaluated in the scope outside its loop. */
  readonly rowRead?: {
    readonly array: ParsedExpr
    readonly outside: BindingScope
    readonly segments: readonly RowPathSegment[]
  }
  /** What a `'preamble'` local is initialised with, when the preamble declares it as a value. */
  readonly initializer?: ParsedExpr
}

export interface ScopeFrame {
  readonly kind: 'loop-row' | 'callback'
  readonly bindings: ReadonlyMap<string, ScopeBinding>
}

/**
 * Structural pick satisfied by BOTH `IRLoop` (`packages/jsx/src/types.ts`)
 * and the client-JS `LoopCore` family (`packages/jsx/src/ir-to-client-js/types.ts`)
 * without importing either — this module has no runtime dependencies and cannot
 * form an import cycle with `types.ts` / `ir-to-client-js`.
 */
export interface LoopBindingSource {
  readonly param: string
  readonly arrayParsed?: ParsedExpr
  readonly iterationShape?: 'entries' | 'keys'
  readonly objectIteration?: 'entries' | 'keys' | 'values'
  readonly itemType?: LoopValueType | null
  /**
   * The item type a binding's `row` carries, when the caller knows more than
   * `itemType` (which is scalar evidence only): a backend that resolves an
   * object row's type from the loop's array source. Defaults to `itemType`.
   */
  readonly rowType?: LoopValueType | null
  readonly index?: string | null
  readonly paramBindings?: readonly {
    readonly name: string
    readonly segments?: readonly RowPathSegment[]
    readonly rest?: unknown
  }[]
  readonly preamble?: {
    readonly declaredNames: readonly string[]
    readonly declarations?: readonly { readonly name: string; readonly valueParsed: ParsedExpr }[]
  } | null
}

/** Structural pick of `TypeInfo` (`packages/jsx/src/types.ts`). */
export interface LoopValueType {
  /** `TypeInfo.kind`; `'unknown'` for `any`, `unknown` and unresolved types. */
  readonly kind?: string
  readonly primitive?: string
  readonly unionTypes?: readonly LoopValueType[]
  /** A named type's name (`Row`), resolved through {@link NamedTypeFields}. */
  readonly raw?: string
  readonly properties?: readonly LoopValueField[]
  readonly hasCallSignatures?: true
  readonly elementType?: LoopValueType
  readonly arrayForm?: LoopValueType
}

/** Structural pick of `PropertyInfo` (`packages/jsx/src/types.ts`). */
export interface LoopValueField {
  readonly name: string
  readonly type: LoopValueType
  /** `name?:` — the field may be absent, so its value may be `undefined`. */
  readonly optional?: boolean
}

/** The value of a field that may be absent: its declared type or `undefined`. */
const ABSENT: LoopValueType = { kind: 'primitive', raw: 'undefined', primitive: 'undefined' }

/**
 * The fields of a named type (`type Row = { … }`, an interface), by name;
 * undefined when the component's file does not define it as an object type.
 */
export type NamedTypeFields = (name: string) => readonly LoopValueField[] | undefined

/** Structural copy of `LoopBindingPathSegment` (`packages/jsx/src/types.ts`). */
export type RowPathSegment =
  | { readonly kind: 'field'; readonly key: string; readonly isIdent: boolean }
  | { readonly kind: 'index'; readonly index: number }

function isStringLoopValue(type: LoopValueType): boolean {
  return type.primitive === 'string' ||
    (type.unionTypes !== undefined && type.unionTypes.length > 0 && type.unionTypes.every(isStringLoopValue))
}

/** The string typing of a plain row param. An `Object.keys()` one is a property key, always a string. */
function itemStringTyping(loop: LoopBindingSource): Pick<ScopeBinding, 'stringValue'> {
  if (loop.objectIteration === 'keys') return { stringValue: true }
  return loop.itemType ? { stringValue: isStringLoopValue(loop.itemType) } : {}
}

/**
 * The `index` of an `Object.entries()` row is its property key, a string;
 * every other one is a position, a number.
 */
function indexBinding(loop: LoopBindingSource): ScopeBinding {
  return loop.objectIteration === 'entries' ? { source: 'index', stringValue: true } : { source: 'index' }
}

/**
 * The type at `segments` below `type`, through object types, named types
 * (`namedFields`) and array elements; null when a step is not known.
 *
 * A union resolves the path in each member and is the union of the results,
 * null when any member has no such path. A field is therefore definitely a
 * string only when it is one in every member: the element type of a
 * `concat` (`loopRowType`) is the union of its receiver's and arguments'
 * element types, so `Row` and a same-shaped `Other` both read `id: string`,
 * while an `any` member or an omitted field reads nothing (#3762 review).
 */
export function loopValueTypeAt(
  type: LoopValueType,
  segments: readonly RowPathSegment[],
  namedFields: NamedTypeFields = () => undefined,
): LoopValueType | null {
  if (segments.length === 0) return type
  if (type.unionTypes && type.unionTypes.length > 0) {
    const members = type.unionTypes.map(member => loopValueTypeAt(member, segments, namedFields))
    return members.every(m => m !== null) ? unionOfLoopValueTypes(members as LoopValueType[]) : null
  }
  const [segment, ...rest] = segments
  const next = segment.kind === 'index' ? arrayElementType(type) : fieldType(type, segment.key, namedFields)
  return next ? loopValueTypeAt(next, rest, namedFields) : null
}

/**
 * The element type of an array type, or of a union whose every member is an
 * array (a `concat` of arrays, a field read across `concat` rows): the union
 * of their element types. Undefined for anything else. Every reader of an
 * element type goes through this, so a union of arrays reads like an array
 * (#3762 review).
 */
export function arrayElementType<T extends LoopValueType>(type: T | null | undefined): T | undefined {
  if (!type) return undefined
  if (type.elementType) return type.elementType as T
  const members = type.unionTypes
  if (!members || members.length === 0) return undefined
  const elements = members.map(member => arrayElementType(member))
  return elements.every(e => e !== undefined) ? unionOfLoopValueTypes(elements as T[]) : undefined
}

/**
 * The union of `members`, normalised: one member, or members that are all
 * structurally the same type, is that member itself, so `Row[] ∪ Row[]`
 * keeps the plain `Row[]` shape.
 */
export function unionOfLoopValueTypes<T extends LoopValueType>(members: readonly T[]): T {
  const [first] = members
  if (members.every(member => isSameLoopValueShape(member, first))) return first
  return { kind: 'union', raw: members.map(m => m.raw ?? 'unknown').join(' | '), unionTypes: members } as unknown as T
}

/** Whether two types have the same structure: kind, name, primitive, fields, elements and members. */
export function isSameLoopValueShape(a: LoopValueType | undefined, b: LoopValueType | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.kind === b.kind && a.raw === b.raw && a.primitive === b.primitive &&
    isSameLoopValueShape(a.elementType, b.elementType) &&
    sameMembers(a.unionTypes, b.unionTypes, isSameLoopValueShape) &&
    sameMembers(a.properties, b.properties, (x, y) =>
      x.name === y.name && Boolean(x.optional) === Boolean(y.optional) && isSameLoopValueShape(x.type, y.type))
}

function sameMembers<T>(a: readonly T[] | undefined, b: readonly T[] | undefined, same: (x: T, y: T) => boolean): boolean {
  if (!a || !b) return a === b
  return a.length === b.length && a.every((x, i) => same(x, b[i]))
}

/** A field's declared type; an optional one may also be `undefined`. */
function fieldType(type: LoopValueType, key: string, namedFields: NamedTypeFields): LoopValueType | undefined {
  const fields: readonly LoopValueField[] | undefined =
    type.properties ?? (type.raw !== undefined ? namedFields(type.raw) : undefined)
  const field = fields?.find(f => f.name === key)
  // An optional field reads `undefined` when the row omits it, so it is
  // never definitely its declared type (#3762 review).
  return field && (field.optional ? { kind: 'union', unionTypes: [field.type, ABSENT] } : field.type)
}

/**
 * A stack of `ScopeFrame`s, innermost frame at index 0 of the internal
 * array (i.e. `frames[0]` is what `enterLoopRow`/`enterCallback` most
 * recently pushed). `lookup`'s `depth` counts from `frames[0]`, so depth 0
 * always means "the innermost frame," independent of how many ancestor
 * frames exist.
 */
export class BindingScope {
  static readonly EMPTY: BindingScope = new BindingScope([], PROPS_OBJECT_IDENTIFIER)

  /**
   * `propsObject`: the identifier that names the component's props object
   * in this scope's component ({@link forComponent}). Every child scope
   * keeps it.
   */
  private constructor(
    private readonly frames: readonly ScopeFrame[],
    readonly propsObject: string,
  ) {}

  /**
   * The empty scope of a component whose props object parameter is
   * `propsObjectName` (`IRMetadata.propsObjectName`, decided in Phase 1):
   * `function C(p)` reads its props as `p.X`, so `p` is the props object.
   * A component that destructures its props (`null`) keeps
   * {@link PROPS_OBJECT_IDENTIFIER}.
   */
  static forComponent(propsObjectName: string | null): BindingScope {
    const propsObject = propsObjectIdentifier(propsObjectName)
    if (propsObject === PROPS_OBJECT_IDENTIFIER) return BindingScope.EMPTY
    return new BindingScope([], propsObject)
  }

  /**
   * Child scope with a new `'loop-row'` frame for one loop's per-item
   * bindings. Parent (`this`) is not mutated; the returned scope is a
   * NEW object with `frames = [newFrame, ...this.frames]`.
   *
   * Binding semantics mirror `jsx-to-ir.ts`'s `ctx.loopParams` add site
   * EXACTLY (verified against lines ~4320-4345 and the matching delete
   * site ~4695-4710 of `packages/jsx/src/jsx-to-ir.ts`):
   *
   *   - When `loop.paramBindings` is non-empty (a destructured callback
   *     param, e.g. `.map(({ id, name }) => ...)`), each `paramBindings[i].name`
   *     is bound with source `'destructure'` and the raw `param` text
   *     (which for a destructured callback holds the ORIGINAL pattern
   *     source, e.g. `"{ id, name }"`, not a usable identifier) is NOT
   *     bound. This matches `jsx-to-ir.ts`:
   *       `if (paramBindings) { for (const b of paramBindings) ctx.loopParams.add(b.name) }`
   *     — the `else` branch (`ctx.loopParams.add(param)`) is skipped
   *     entirely when `paramBindings` is present.
   *   - Otherwise (a plain identifier param, e.g. `.map(item => ...)`),
   *     `param` itself is bound with source `'item'`.
   *   - `index` (the second callback param, e.g. `.map((item, i) => ...)`)
   *     is bound with source `'index'` when non-null/non-undefined.
   *   - Every name in `preamble.declaredNames` (a `.map()` callback's
   *     pre-return `const`/`let`/`function` locals, #2447) is bound with
   *     source `'preamble'`.
   *
   *   NOTE on a sibling mechanism this method does NOT mirror:
   *   `adapters/loop-bound-names.ts`'s `collectLoopBoundNames` adds BOTH
   *   `node.param` AND every `paramBindings[i].name` unconditionally
   *   (never skipping `param` in the destructured case) — a deliberately
   *   coarser, over-inclusive collection for whole-component "may be
   *   shadowed somewhere" checks (safe to over-exclude there). This method
   *   follows the precise `jsx-to-ir.ts` `ctx.loopParams` semantics, since
   *   that is the mechanism actually doing scope-shadowed name RESOLUTION
   *   (the behavior `BindingScope` replaces), not coarse exclusion.
   */
  enterLoopRow(loop: LoopBindingSource): BindingScope {
    const bindings = new Map<string, ScopeBinding>()
    const rowType = loop.rowType ?? loop.itemType
    const array = loop.iterationShape === 'keys' || loop.objectIteration ? undefined : loop.arrayParsed
    const rowRead = (segments: readonly RowPathSegment[]): Pick<ScopeBinding, 'rowRead'> =>
      array ? { rowRead: { array, outside: this, segments } } : {}
    if (loop.paramBindings && loop.paramBindings.length > 0) {
      for (const b of loop.paramBindings) {
        bindings.set(b.name, {
          source: 'destructure',
          ...(rowType && b.segments && b.rest === undefined ? { row: { itemType: rowType, segments: b.segments } } : {}),
          ...(b.segments && b.rest === undefined ? rowRead(b.segments) : {}),
        })
      }
    } else {
      bindings.set(loop.param, {
        source: 'item',
        ...itemStringTyping(loop),
        ...(rowType ? { row: { itemType: rowType, segments: [] } } : {}),
        ...rowRead([]),
      })
    }
    if (loop.index != null) bindings.set(loop.index, indexBinding(loop))
    for (const name of loop.preamble?.declaredNames ?? []) {
      const initializer = loop.preamble?.declarations?.find(d => d.name === name)?.valueParsed
      bindings.set(name, { source: 'preamble', ...(initializer ? { initializer } : {}) })
    }

    const frame: ScopeFrame = { kind: 'loop-row', bindings }
    return new BindingScope([frame, ...this.frames], this.propsObject)
  }

  /**
   * Child scope with a new `'callback'` frame binding `params` (a filter
   * predicate's `x`, a sort comparator's `(a, b)`, or a nested arrow's
   * parameter list) with source `'param'`. Parent is not mutated.
   */
  enterCallback(params: readonly string[]): BindingScope {
    const bindings = new Map<string, ScopeBinding>()
    for (const name of params) bindings.set(name, { source: 'param' })
    const frame: ScopeFrame = { kind: 'callback', bindings }
    return new BindingScope([frame, ...this.frames], this.propsObject)
  }

  /**
   * Child scope with a `'callback'` frame binding each alias to the binding
   * its original name resolves to here (same source and string typing). An
   * adapter that rewrites a `.filter()` predicate's captured names to
   * loop-scoped aliases enters this while emitting the predicate, so the
   * aliases render and type exactly like the names they stand for (#3402).
   * Aliases whose original is unbound are skipped; returns `this` when none
   * bind. Parent is not mutated.
   */
  enterAliases(aliasToOriginal: ReadonlyMap<string, string>): BindingScope {
    const bindings = new Map<string, ScopeBinding>()
    for (const [alias, original] of aliasToOriginal) {
      const hit = this.lookup(original)
      if (hit) bindings.set(alias, hit.binding)
    }
    if (bindings.size === 0) return this
    return new BindingScope([{ kind: 'callback', bindings }, ...this.frames], this.propsObject)
  }

  /** Innermost-first membership check across every frame in the stack. */
  isBound(name: string): boolean {
    for (const frame of this.frames) {
      if (frame.bindings.has(name)) return true
    }
    return false
  }

  /**
   * Whether a binding here shadows the component's props object
   * ({@link propsObject}): a `.map((props) => …)` row, a
   * destructured `({ props })` field, a preamble local or a callback param.
   * `props.X` then reads that binding's member, not the component's prop
   * `X` (#3693).
   */
  shadowsPropsObject(): boolean {
    return this.isBound(this.propsObject)
  }

  /**
   * Resolve string typing at this position, respecting the nearest binding.
   * `componentProperty`: `name` is read as the literal `props.<name>`. That is
   * the component's prop only when `props` is this component's props object
   * and no binding shadows it; while a binding named `props` is in scope, it
   * is that binding's member. `path`: the read is the member chain
   * `name.<path…>` (`row.id`). A loop row binding resolves the chain against
   * its row type (`LoopBindingSource.rowType`), through `namedFields` for a
   * named type; an outer name has typing for itself only.
   */
  isStringValueName(
    name: string,
    outer: (name: string) => boolean,
    componentProperty = false,
    path: readonly string[] = [],
    namedFields?: NamedTypeFields,
  ): boolean {
    if (componentProperty) {
      // The operand classifiers flag only the literal receiver `props`
      // (`props.<name>`). A binding named `props` reads its own member.
      if (this.isBound(PROPS_OBJECT_IDENTIFIER)) {
        return this.isStringValueName(PROPS_OBJECT_IDENTIFIER, outer, false, [name, ...path], namedFields)
      }
      // In a component whose props object has another name (`function C(p)`),
      // an unbound `props` is not that object, so it carries no prop typing.
      if (this.propsObject !== PROPS_OBJECT_IDENTIFIER) return false
      return path.length === 0 && outer(name)
    }
    const hit = this.lookup(name)
    // An outer name's typing covers the name itself, not a member of it.
    if (!hit) return path.length === 0 && outer(name)
    const { stringValue, row } = hit.binding
    if (path.length === 0 && stringValue !== undefined) return stringValue
    if (!row) return false
    const segments = [...row.segments, ...path.map(key => ({ kind: 'field' as const, key, isIdent: true }))]
    const type = loopValueTypeAt(row.itemType, segments, namedFields)
    return type !== null && isStringLoopValue(type)
  }

  /** Whether any frame is a loop row: the position sits inside a `.map()` row body. */
  insideLoopRow(): boolean {
    return this.frames.some(frame => frame.kind === 'loop-row')
  }

  /** The names the innermost frame binds, in binding order. */
  innermostNames(): readonly string[] {
    return this.frames[0] ? [...this.frames[0].bindings.keys()] : []
  }

  /** Names this frame shadows in an enclosing callback/row frame. */
  shadowedNames(): readonly string[] {
    if (!this.frames[0]) return []
    return [...this.frames[0].bindings.keys()].filter(name =>
      this.frames.slice(1).some(frame => frame.bindings.has(name)),
    )
  }

  /**
   * Resolves `name` against the frame stack innermost-first. `depth 0`
   * means the innermost (most recently entered) frame; `null` when `name`
   * is not bound in any frame.
   */
  lookup(name: string): { readonly depth: number; readonly frame: ScopeFrame; readonly binding: ScopeBinding } | null {
    for (let depth = 0; depth < this.frames.length; depth++) {
      const frame = this.frames[depth]
      const binding = frame.bindings.get(name)
      if (binding) return { depth, frame, binding }
    }
    return null
  }

  /**
   * Union of every frame's bound names (every `ScopeBindingSource`), for
   * migration interop with legacy `Set<string>`-shaped consumers (e.g.
   * `collectLoopBoundNames`'s return type) as later stages migrate them
   * onto `BindingScope`.
   *
   * This is the SHADOW-GUARD query — see {@link valueBoundNames} for the
   * other consumer class and why the two must not be conflated.
   */
  boundNames(): ReadonlySet<string> {
    if (this.boundNamesCache) return this.boundNamesCache
    const names = new Set<string>()
    for (const frame of this.frames) {
      for (const name of frame.bindings.keys()) names.add(name)
    }
    this.boundNamesCache = names
    return names
  }

  // Both name queries are hot (shadow guards, slot/reactivity classifiers,
  // binding-env memo keying) and the scope is immutable, so each computes
  // once per instance. Callers receive the cached set as ReadonlySet —
  // never mutate it.
  private boundNamesCache: ReadonlySet<string> | undefined
  private valueBoundNamesCache: ReadonlySet<string> | undefined

  /**
   * Union of names bound via `'item'`/`'index'`/`'destructure'` sources
   * only — the loop row's own per-item identity — excluding `'preamble'`
   * (a `.map()` callback's pre-return `const`/`let`/`function` locals,
   * #2447) and `'param'` (an `enterCallback` frame's filter/sort/nested-
   * arrow parameters).
   *
   * `BindingScope` has exactly two consumer classes, and conflating them
   * is the #2482 Stage 1a Commit 2 regression this split exists to
   * prevent (a `ctx.scope`-wide preamble merge flipped `tag-cloud` and
   * `preamble-cells` conformance fixtures before this method existed):
   *
   *   - SHADOW GUARDS (`tryResolveTemplateSpanFromConst`,
   *     `tryResolveIdentifierAsTemplateLiteral`, `rewriteBarePropRefs`
   *     in `jsx-to-ir.ts`) ask "is this name resolved to SOMETHING in
   *     this scope, so an outer const/prop of the same name must not be
   *     substituted here at this transform position" — every source
   *     qualifies, including a preamble local shadowing a module const.
   *     These call `isBound` / `boundNames()`.
   *   - REACTIVITY / SLOT-ID CLASSIFIERS (`referencesLoopParam`,
   *     `hasReactiveAttributes`, and the `BindingEnvironment.loopValueBoundNames`
   *     feed built from `makeBindingEnv`, all in `jsx-to-ir.ts`) ask
   *     "does this expression read a value that changes per row and so
   *     needs its own patchable slot" — a preamble local already gets
   *     ITS OWN dedicated slot/region-patch machinery
   *     (`preambleRegions` / `markPreambleAttrSlots`, #2447), so folding
   *     it into this classification double-counts it. Worse: widening a
   *     text child's `reactive` flag this way is read by
   *     `hasDynamicContent` to decide whether the loop ROW's own root
   *     element needs a slot — an unrelated, narrower decision that must
   *     not move just because a preamble local is now scope-visible.
   *     These call `valueBoundNames()`.
   */
  valueBoundNames(): ReadonlySet<string> {
    if (this.valueBoundNamesCache) return this.valueBoundNamesCache
    const names = new Set<string>()
    for (const frame of this.frames) {
      for (const [name, binding] of frame.bindings) {
        if (binding.source === 'item' || binding.source === 'index' || binding.source === 'destructure') {
          names.add(name)
        }
      }
    }
    this.valueBoundNamesCache = names
    return names
  }

  /**
   * Drop-in for `resolveStaticLoopSource`'s `opts.isNameShadowed`
   * (`packages/jsx/src/static-literal.ts:112-128`).
   */
  asShadowPredicate(): (name: string) => boolean {
    return (name: string) => this.isBound(name)
  }
}
