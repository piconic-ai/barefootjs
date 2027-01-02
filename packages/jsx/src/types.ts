/**
 * BarefootJS Compiler - Pure IR Types
 *
 * JSX-independent intermediate representation for multi-backend support.
 */

import type { ParsedExpr, ParsedStatement } from './expression-parser.ts'
import type { SsrSeedPlan } from './ssr-seed-plan.ts'
import type { ValueUse } from './value-uses.ts'
import type { RawTextTag } from '@barefootjs/shared'

/**
 * JS/TS source text the IR carries verbatim (an expression, a handler, a
 * statement body), as written in the component. Phase 2 passes it through to
 * output or reads the parsed tree beside it; it does not re-derive meaning
 * from the text with regex or string search (spec/adapter-architecture.md,
 * rule 1). A flavor, not a strict brand: a plain `string` is assignable, so
 * producers need no cast, while a read keeps the type and the emit-parse
 * ratchet counts a string operation on it (#3543).
 */
export type JsSourceText = string & { readonly __jsSourceText?: 'JsSourceText' }

/**
 * Loop-hoisted sort comparator for the `.sort().map()` / `.toSorted().map()`
 * pattern (#2018 P5). Carries the generic comparator `arrow` (params + body)
 * that the SSR adapter serializes to the runtime evaluator (eval-first) or, for
 * a `localeCompare` comparator the evaluator can't model, recovers a structured
 * comparator from via `sortComparatorFromArrow`. The `paramA` / `paramB` / `raw`
 * fields round-trip the comparator to native JS for the client / CSR path
 * (`(paramA, paramB) => raw`), so the client is untouched.
 */
export type IRLoopSort = {
  // Always the comparator arrow itself — narrowed so consumers read
  // `.params` / `.body` without a defensive `kind` check or non-null assertion.
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>
  paramA: string
  paramB: string
  raw: string
}

// =============================================================================
// Source Location (for Error Reporting)
// =============================================================================

export interface Position {
  line: number // 1-indexed
  column: number // 0-indexed
}

export interface SourceLocation {
  file: string
  start: Position
  end: Position
}

// =============================================================================
// Type Information
// =============================================================================

export type TypeKind =
  | 'primitive'
  | 'object'
  | 'array'
  | 'union'
  | 'function'
  | 'interface'
  | 'unknown'

export interface TypeInfo {
  kind: TypeKind
  raw: string // Original TypeScript type string

  // For primitives
  primitive?: 'string' | 'number' | 'boolean' | 'null' | 'undefined'

  /** Set when the type is a LITERAL of its primitive family (`'a'`, `42`,
   *  `true`) — the literal's source value. `typeNodeToTypeInfo` lowers a
   *  literal type to `kind: 'primitive'` + this field, so family-only
   *  consumers need no special case and value consumers never re-parse
   *  `raw`. */
  literalValue?: string

  /** A call signature on an object type literal makes the value callable. */
  hasCallSignatures?: true

  // For objects/interfaces
  properties?: PropertyInfo[]
  /** Declaration of an inline object type or intersection. */
  loc?: SourceLocation

  /**
   * Set only on an INLINE intersection type (`A & B`, parenthesized or
   * nested arms flattened): its constituents, with the same meaning as
   * {@link TypeDefinition.inherits}. `properties` stays empty (every
   * constituent is in `inherits`), so a consumer that reads only `kind` /
   * `properties` sees what it saw before; type-evidence consumers resolve
   * the members through `derefNamedType`. `kind` is `'unknown'`, as for any
   * other intersection, except on a component's props type
   * (`props: Base & { label: string }`), where it is `'object'` (#3938). A
   * nested intersection (a member typed `A & B`, a union arm, an array
   * element) keeps `'unknown'` so a `kind`-only type synthesis is unchanged
   * (#3949); a backend that synthesizes an object type for it reads the
   * merged members through `inlineIntersectionMembers`. Absent on types from
   * `tsTypeToTypeInfo` (synthetic nodes).
   */
  inherits?: TypeInfo[]
  /** How `inherits` combines; present exactly when `inherits` is. */
  inheritance?: 'extends' | 'intersection'

  /**
   * Set on an object type literal that declares a member other than a plain
   * property (an index signature, a method, a call or construct signature),
   * so `properties` is not its whole key set. Absent otherwise.
   */
  openMembers?: true

  // For arrays
  elementType?: TypeInfo

  /**
   * The array a `readonly T[]` or a tuple type declares. Such a type keeps
   * `kind: 'unknown'`, which every consumer that represents a value (a Go
   * field type) reads; a reader that only asks whether the value is an array
   * (`mayBeChildOf`) reads this. A tuple's `elementType` is the union of its
   * members.
   */
  arrayForm?: TypeInfo

  // For unions
  unionTypes?: TypeInfo[]

  // For functions
  params?: ParamInfo[]
  returnType?: TypeInfo
}

export interface PropertyInfo {
  name: string
  type: TypeInfo
  optional: boolean
  readonly: boolean
}

export interface ParamInfo {
  /** Binding element declaring the destructure default. */
  defaultLoc?: SourceLocation
  name: string
  type: TypeInfo
  /**
   * The binding's declared type when `type` is `unknown` only because a
   * destructured binding's declared type does not resolve to a concrete
   * representation (`isResolvableMemberType` declines a union such as
   * `n?: number | null`). `type` stays `unknown` so typed backends keep
   * their untyped field; a reader that classifies the value's nil from the
   * declaration (`collectNullishAttrContext`) reads this, as it reads
   * `type` for the `props.n` form.
   */
  declaredType?: TypeInfo
  /**
   * The values the prop's declared type admits when it is only string
   * literals, `null` and `undefined` (`'ok' | 'err'`, a same-file alias of
   * such a union, through a props type that is an intersection or an
   * interface): the string keys, and which of `null` / `undefined` it also
   * admits (the `?` modifier not included). Absent for any other type. A
   * read of a const record indexed by the prop is projected from it
   * (`computed-const.ts`).
   */
  literalKeys?: { keys: string[]; nullish: Array<'null' | 'undefined'> }
  optional: boolean
  defaultValue?: JsSourceText
  /**
   * `defaultValue` parsed into a structured tree, mirroring `SignalInfo.parsed`
   * (Roadmap A). Attached best-effort by the analyzer (`tsNodeToParsedExpr` on
   * the binding element's own `initializer` node — no re-parse of the
   * `defaultValue` text) so adapters can classify a destructure default's
   * literal shape (`{ count = 3 }`, `{ ratio = 1.5 }`) from structure instead
   * of regexing `defaultValue`. Absent when the shape isn't supported;
   * consumers fall back to text-matching `defaultValue`.
   */
  parsed?: ParsedExpr
  /** When true, the default value contains an arrow function or function expression (computed from AST). */
  defaultContainsArrow?: boolean
  /**
   * The free identifiers the default reads, from the initializer's own AST
   * (`extractFreeIdentifiersFromNode`): an object key, a member name or a
   * callback parameter inside the default is not one (`{ m = ({ label: 'm' })
   * .label }` reads nothing outer). The client reference graph traces these,
   * since the emitted read `_p.m ?? <default>` evaluates the default. Set
   * only when the default reads at least one name.
   */
  defaultFreeIdentifiers?: readonly string[]
  /**
   * `defaultValue` split at each read of an EARLIER binding of the same props
   * destructure (`{ off = false, on = off }` → `on`'s parts are one `param`
   * part naming `off`). The analyzer resolves the references against the
   * pattern's own bindings (#3531): an earlier binding is in scope for a later
   * default, so its name there is that prop, never an outer name. Set only
   * when the default reads at least one; `parsed` keeps the identifiers, which
   * a template backend reads as the earlier props' own template variables.
   */
  defaultParts?: PropDefaultPart[]
  /** When true, the parameter is a rest spread (`...args`) — emit must prepend `...`. */
  isRest?: boolean
  /**
   * Set when the component writes the destructured binding anywhere in its
   * body (`++start`, `start = clamp(start)`, `[a, b] = [b, a]`,
   * `for (start of …)`), event handlers and other callbacks included. The
   * binding is then a local the component owns, as in JS, not the prop: the
   * client init body declares it once (`let start = _p.start ?? 0`) and reads
   * and writes that local instead of the live prop read `_p.start ?? 0`,
   * which no write can take (`++(_p.start ?? 0)` is a SyntaxError). Set by
   * `markWrittenBindings` (analyzer.ts); read through `keepsDeclaredValue`
   * (props-binding.ts).
   */
  reassigned?: boolean
  /**
   * Source property name for an aliased destructured prop (`{ createdAt: c }`
   * → name: 'c', sourceName: 'createdAt'). Set ONLY when the binding renames —
   * an un-aliased binding leaves it unset so existing IR shapes/snapshots are
   * untouched. Consumers keying into `propsType.properties` must use
   * `sourceName ?? name` (the param's own `type` degrades to `unknown` for
   * non-primitive props — `collectMemberTypes`' primitives-only gate).
   */
  sourceName?: string
}

/**
 * One piece of a destructure default that reads an earlier binding of its own
 * pattern (`ParamInfo.defaultParts`): the default's text between the reads,
 * and each read as the earlier prop it names. A client-JS emitter renders a
 * `param` part as that prop's own live read (`_p.off ?? false`), so the
 * default never names a binding the emitted scope lacks. A `param` part
 * carries what that read needs, its own `defaultParts` included, so a chain
 * (`{ a = 1, b = a, c = b }`) renders without a lookup.
 */
export type PropDefaultPart =
  | { kind: 'text'; text: JsSourceText }
  | { kind: 'param'; param: PropDefaultRead }

/** The earlier binding a `param` part reads: the fields a live prop read needs. */
export type PropDefaultRead = Pick<ParamInfo, 'name' | 'sourceName' | 'defaultValue' | 'defaultContainsArrow' | 'defaultParts'>

// =============================================================================
// Staged-IR primitives: Phase / Scope / Effect (#1138)
// =============================================================================

/**
 * **Phase** — *when* a piece of code runs.
 *
 * BarefootJS compiles a single .tsx into code that executes across multiple
 * temporal stages. Each IR node that carries an expression can be tagged
 * with the phase its expression belongs to. The relocate pass (P3 of the
 * staged-IR refactor) consults `phase` when deciding what rewrites are
 * required to move an expression between stages.
 *
 * | Phase     | When                              | Visible bindings                        |
 * |-----------|-----------------------------------|------------------------------------------|
 * | `compile` | `bun build` time                  | `ts.Node`, IR, types                     |
 * | `ssr`     | request time (server)             | props, server-side imports               |
 * | `hydrate` | client first render (template)    | `_p`, module imports — NOT init-locals  |
 * | `tick`    | signal change (effects)           | signal getters, `_p`, init-locals        |
 * | `event`   | DOM event handler invoked         | event arg, signal setters, init-locals   |
 *
 * A `compile`-phase value is fully resolvable at build time (literal,
 * static const). `hydrate`-phase values can read `_p` and module imports
 * but cannot reach init-scope locals — that's the boundary that
 * historically produced the #1127 / #1128 / #1132 / #1137 family of bugs.
 */
export type Phase = 'compile' | 'ssr' | 'hydrate' | 'tick' | 'event'

/**
 * **Scope** — *where* a piece of code lives in the emitted module.
 *
 * Distinct from Phase: two pieces of code can share a Phase but live in
 * different Scopes (e.g., the init function body and an event handler
 * both run at `tick`/`event` Phase but belong to different lexical
 * scopes). `relocate(expr, fromScope, toScope, env)` is the single
 * function that knows how to bridge the two.
 *
 * | Scope          | Lexical container                                |
 * |----------------|---------------------------------------------------|
 * | `module`       | top-level of the emitted .client.js              |
 * | `init`         | inside `function init<Comp>(__scope, _p) { ... }`|
 * | `template`     | inside `template: (_p) => \`...\``               |
 * | `sub-init`     | nested arrow / function-expression in `init`     |
 * | `render-item`  | mapArray callback                                 |
 *
 * Visibility rules are documented in spec/compiler.md (added in P7).
 */
export type Scope = 'module' | 'init' | 'template' | 'sub-init' | 'render-item'

/**
 * **Effect** — what the expression does to the surrounding world.
 *
 * Used by relocate() to decide inlining safety. A `pure` expression can
 * be freely duplicated across phases. `signal-read` cannot be evaluated
 * at `hydrate` Phase (signals don't have a value yet). `signal-write`
 * and `dom` mutations cannot be moved or duplicated at all.
 */
export type Effect = 'pure' | 'signal-read' | 'signal-write' | 'dom' | 'io'

/**
 * **OriginInfo** — the staged-IR tuple attached to expression-bearing
 * IR nodes. All fields are optional during the migration period so
 * pre-staged-IR producers continue to work; the relocate() pass
 * gracefully degrades to the legacy `templateValue` / `templateExpr`
 * fallback when `origin` is absent.
 *
 * Once P2–P4 of the refactor land, every expression-bearing node will
 * carry this and the legacy `template*` fields become emit-time
 * derivations rather than analyzer outputs.
 */
export interface OriginInfo {
  /** Phase this expression was authored in. */
  phase: Phase
  /** Scope this expression was authored in. */
  scope: Scope
  /** Effect class — drives inline / lift / reject decisions in relocate(). */
  effect: Effect
  /**
   * Free identifiers used by this expression, classified by where they
   * resolve. Populated by the analyzer; consumed by relocate() to
   * decide rewrite shape per identifier without re-walking the AST.
   */
  freeRefs?: FreeReference[]
}

/**
 * A single free identifier used by an expression, resolved against the
 * authoring scope's binding environment.
 */
export interface FreeReference {
  /**
   * Identifier text. For every kind except `'reactive-brand'` this is a
   * bare identifier (`count`, `props`, …) and downstream rewriters can
   * treat it as a word-boundary token. For `'reactive-brand'` it is the
   * full property-access expression text (e.g. `props.form.isSubmitting`)
   * because the brand lives on the access expression as a whole — the
   * root identifier of that access is reported separately under its own
   * kind. `relocate()` rewrites identifier refs by name, so consumers
   * that touch `reactive-brand` entries must consult `kind` before
   * matching.
   */
  name: string
  /** Where the binding for this name lives. */
  bindingScope: Scope
  /**
   * Kind of binding. Drives relocate() — e.g. `prop` lifts to `_p.X`,
   * `signal-getter` cannot relocate to `template`, `module-import`
   * needs the import preserved by emit.
   */
  kind: BindingKind
}

export type BindingKind =
  | 'prop'            // destructured-from-props or props.X
  | 'signal-getter'   // [count, setCount] = createSignal(...) → count
  | 'signal-setter'   // → setCount
  | 'memo-getter'     // createMemo(...)
  | 'reactive-brand'  // identifier carrying Reactive<T> brand from a library
                      // (e.g. form.isSubmitting, username.error) — reactivity
                      // comes from the type, not from a local declaration
  | 'init-local'      // const x = ... in init body (not a memo/signal)
  | 'sub-init-local'  // declared inside a nested arrow / function
  | 'render-item'     // .map() callback param
  | 'module-import'   // from an import declaration
  | 'module-local'    // module-level const/function (not imported)
  | 'global'          // not declared anywhere we tracked → assume global

/**
 * Static visibility table — kinds NOT directly emittable as a bare
 * identifier in a given Scope. "Bare" is the key word: a `prop` at
 * `template` IS reachable, but only via `_p.X` — the bare identifier
 * `X` resolves to nothing in template scope. relocate() consults this
 * to decide whether a rewrite is required (out-of-table = bare-emittable).
 */
const SCOPE_FORBIDDEN: Record<Scope, ReadonlySet<BindingKind>> = {
  module: new Set([
    'prop',
    'signal-getter',
    'signal-setter',
    'memo-getter',
    'reactive-brand',
    'init-local',
    'sub-init-local',
    'render-item',
  ]),
  init: new Set([]),
  template: new Set([
    // `prop` is reachable but requires the `_p.X` rewrite — not bare-emittable.
    'prop',
    'signal-getter',
    'signal-setter',
    'memo-getter',
    // A library getter (`form.isSubmitting()`) must be re-evaluated inside
    // an effect to subscribe — not bare-emittable in template scope.
    'reactive-brand',
    'init-local',
    'sub-init-local',
    'render-item',
  ]),
  'sub-init': new Set([]),
  'render-item': new Set([]),
}

/**
 * Returns true when a binding of the given kind can be emitted as a
 * bare identifier inside `scope` (no rewrite required). When this
 * returns false, relocate() rewrites the reference (lift to `_p.X`,
 * inline, or fallback) according to the §2.2 decision matrix.
 */
export function isVisibleIn(scope: Scope, kind: BindingKind): boolean {
  return !SCOPE_FORBIDDEN[scope].has(kind)
}

/**
 * BindingKinds that contribute reactivity to an enclosing expression.
 * Used by `isReactiveOrigin()` and any future single-channel classifier
 * derived from `OriginInfo.freeRefs`.
 *
 * `init-local` is intentionally excluded here — a local constant is only
 * reactive if its initializer itself contains a reactive reference, and
 * that taint should already be flattened into the consuming expression's
 * `freeRefs` by the analyzer (transitive resolution). Listing it here
 * would over-wrap any expression that references any local.
 */
export const REACTIVE_BINDING_KINDS: ReadonlySet<BindingKind> = new Set<BindingKind>([
  'prop',
  'signal-getter',
  'memo-getter',
  'reactive-brand',
])

/**
 * Single source of truth for "is this expression reactive?" once
 * `OriginInfo.freeRefs` is populated uniformly (issue #1248 + #1251).
 *
 * Until that migration is complete, callers must handle the absence of
 * `origin` themselves — this helper deliberately requires a non-optional
 * `OriginInfo` so the type system flags un-migrated sites.
 */
export function isReactiveOrigin(origin: OriginInfo): boolean {
  return origin.freeRefs?.some(r => REACTIVE_BINDING_KINDS.has(r.kind)) ?? false
}

// =============================================================================
// IR Node Types
// =============================================================================

export type IRNode =
  | IRElement
  | IRText
  | IRExpression
  | IRConditional
  | IRLoop
  | IRComponent
  | IRSlot
  | IRFragment
  | IRIfStatement
  | IRProvider
  | IRAsync

export interface IRElement {
  type: 'element'
  tag: string
  attrs: IRAttribute[]
  events: IREvent[]
  ref: string | null
  children: IRNode[]
  slotId: string | null
  needsScope: boolean
  /**
   * True for a `<style>`, `<script>`, `<textarea>` or `<title>` whose
   * expression children were lowered to slotless text (#3910): raw text and
   * RCDATA read no comment, so those children wear no `<!--bf:sN-->` marker
   * in any adapter or in the CSR template, and the client rewrites this
   * element's own content (`slotId`) instead of looking for comment nodes.
   * Decided once in Phase 1 (`raw-text-host.ts`).
   */
  rawTextHost?: true
  /**
   * The compiler's own `<div style="display:contents">` around a root that has
   * no element: the source wrote no JSX element or `{…}` around its child.
   */
  scopeWrapper?: true
  /**
   * The complete text of an HTML-namespace `<style>` / `<script>`: its text
   * and expression children in source order, fragments flattened (#3934).
   * The HTML parser decodes no character reference in such an element, so
   * the text is not HTML-escaped; instead each `<` that could begin markup and
   * each `&` that could begin a character reference is rewritten (`escapeRawText`, `@barefootjs/shared`). That
   * rewrite is only sound over the WHOLE text: `{'<'}{v}` with `v` =
   * `/style>` spells an end tag no single child holds. Every emitter
   * therefore prints this list through ONE encoder call and never renders
   * the children one by one (each child is marked `rawText`, and a child
   * emitter that meets the mark refuses to print it). Decided once in
   * Phase 1 (`raw-text-host.ts`).
   */
  rawTextContent?: (IRText | IRExpression)[]
  /**
   * True for a `<style>`, `<script>`, `<textarea>` or `<title>` that sits in
   * foreign content (SVG, MathML), where its children parse as ordinary
   * content and DO read comments, so the slot markers stay (#3937). An adapter
   * whose template engine tracks the element's HTML content model by tag name
   * alone (Go `html/template`: `title` / `textarea` are RCDATA, whatever the
   * namespace) reads this to tell that case from a real HTML host, which Phase 1
   * lowers to slotless text (`rawTextHost`). Exclusive with `rawTextHost`.
   * Decided once in Phase 1 (`raw-text-host.ts`).
   */
  foreignRawTextTag?: true
  /**
   * The row-key attribute this element carries, resolved ONCE here instead
   * of independently by 16 emit sites (#2753 root-cause: the client
   * runtime's `mapArray` stamping an index key onto unkeyed rows SSR never
   * emits, and disagreeing with SSR's depth-suffixed name on nested rows —
   * see that issue for the two measured shapes). Replaces the `carriesDataKey`
   * boolean (#2732/#2744): a boolean was a degenerate encoding of the same
   * decision — "does this element get a key attribute, and what is it
   * called" — that still left the VALUE and the depth-derived NAME to be
   * re-derived by every adapter (a mutable stack in Hono, a
   * `currentLoopKeyDepth` field in every DSL adapter) and by the client
   * runtime. Absent means "this element carries no key attribute" — the
   * correct, final answer for an unkeyed loop's row, not a hint adapters
   * still have to gate further.
   *
   * Two disjoint sources, both resolved at IR-build time
   * (`resolveKeyAttrs`/loop construction in `jsx-to-ir.ts`):
   *
   *   - `value` present: this element is DIRECTLY a `.map()` row root
   *     compiled inline in this same component (`IRLoop.key`/`.depth`
   *     already resolved the expression and nesting depth) — adapters lower
   *     `value` exactly like any other attribute-value expression.
   *   - `value` absent: this element is one of the component's own possible
   *     render roots (a plain element/if-statement-branch root, or — when
   *     `needsScope` is false because hydration markers moved to a wrapping
   *     `<!--bf-scope:...-->` comment (#2732) — the first eligible element
   *     of a `needsScopeComment` fragment root) that RELAYS a key an
   *     external caller supplies at runtime, when THIS component is itself
   *     invoked as a caller's keyed loop row (the `data-key` prop / Rust
   *     `bf.data_key` field, or client `createComponent`'s `key` argument).
   *     There is no local expression to lower here, only a name.
   *
   * "First element, not first node" (for the fragment-root shape) mirrors
   * the CSR runtime's own resolution of the identical ambiguity
   * (`component.ts`'s `roots.find(isElement)`, #2735) rather than inventing
   * a second answer.
   */
  keyAttr?: { name: string; value?: string }
  /**
   * Page-lifecycle boundary id for an element lowered from `<Region>`
   * (spec/router.md). Set only on region host elements; adapters emit it as
   * `bf-region="<id>"`. Deterministic (`<file scope>:<index>`) so a layout's
   * shared partial carries the same id across every page that composes it.
   */
  regionId?: string
  /**
   * True when this element's `ref` callback is the recognized SSR-portal
   * pattern (#3059): a local named callback whose body directly calls
   * `createPortal(<this element>, document.body, { ownerScope })` — see
   * `isSsrPortalRefCallback` in `jsx-to-ir.ts`. Every adapter's own SSR
   * portal outlet (#3119) places the element's SSR markup there instead
   * of inline, matching where hydration's `createPortal` moves it.
   */
  ssrPortalOwnerScope?: boolean
  loc: SourceLocation
}

export interface IRText {
  type: 'text'
  value: string
  loc: SourceLocation
  /** See `IRExpression.rawText`. */
  rawText?: RawTextTag
}

export interface IRExpression {
  type: 'expression'
  expr: JsSourceText
  /**
   * Pre-transformed expr with destructured prop refs rewritten to _p.xxx
   * (for client JS templates). Carries ONLY that rewrite — never an
   * escaping wrapper: client-side escaping is decided at the splice
   * (`ir-to-client-js/safe-html.ts`), not baked into IR text (#2795).
   */
  templateExpr?: string
  /**
   * Structured parse of `expr` (`parseExpression(expr.trim())`), attached once
   * during IR construction so SSR adapters emit from the tree instead of each
   * re-parsing the string at emit time (and so a multi-adapter build parses it
   * once, not per adapter). Plain serializable data.
   *
   * OPTIONAL by design — consumers MUST fall back to parsing `expr` when it is
   * missing. It is absent for an empty/whitespace `expr`, and may also be
   * absent for a node the IR-build walk doesn't reach (the walk is best-effort;
   * under-coverage is a missed optimization, never a behavioural change). When
   * present, an unparsable expression is a `{ kind: 'unsupported' }` node (the
   * adapter's own support gate handles it).
   */
  parsed?: ParsedExpr
  typeInfo: TypeInfo | null
  reactive: boolean
  slotId: string | null
  loc: SourceLocation
  /**
   * Set on a text or expression child of an HTML-namespace `<style>` /
   * `<script>` (fragments flattened), naming that element (#3934). The child
   * is part of the element's `rawTextContent`, which is encoded as a whole:
   * a child emitter must never print a marked node on its own (neither
   * HTML-escaped nor encoded alone, since an end tag can be split across
   * children) and throws if it is asked to.
   */
  rawText?: RawTextTag
  /** When true, expression should be evaluated on client side only */
  clientOnly?: boolean
  /**
   * Stage 3 / D4 (spec/callback-fidelity.md) — this expression child references
   * an array built by an arbitrary `.map()` preamble (`return <tr>{out}</tr>`
   * where `out` is `push`-populated with element strings). Phase-2 string-
   * template emission must render it item by item (`markupOrEmpty`): built
   * elements as markup, data items as text. JSX SSR adapters ignore the flag
   * (their JSX runtime renders an array child natively).
   */
  joinArrayChild?: boolean
  /**
   * True when this expression was classified as a loop's preamble-patched
   * region (#2389 — see `IRLoop.preambleRegions`): its free identifiers
   * intersect the enclosing loop's `preamble.declaredNames`. Excludes the
   * node from `collectLoopChildReactiveTexts` (which patches via
   * `.textContent`, wrong for markup) regardless of `reactive` / `slotId` —
   * the region-patch effect (a claimed 'markup' slot writer, slot
   * unification A3) is its only wiring.
   */
  preambleRegion?: boolean
  /**
   * How the expression reads the component's own `children` prop (#3539):
   * a bare read (`children` bound by the props destructure, renamed or not,
   * `<propsObject>.children`, or a body alias such as `const { children: kids }
   * = props`), that read on the left of `?? ''`, on the
   * left of `?? <other fallback>`, or on the left of `|| <fallback>` (#3554),
   * read directly or through a component-scope const that holds it
   * (`const label = props.children ?? 'x'`, `{label}`).
   * Decided once in Phase 1 from the binding,
   * so a local `const children`, a loop row named `children`, or another
   * object's `.children` is never mistaken for the prop. The children value
   * is pre-rendered markup: adapters that cannot tell markup from a string
   * by value (ERB) and the client template's child splice read this to skip
   * escaping it, while a non-empty fallback stays escaped text.
   */
  childrenRead?: 'bare' | 'nullish-empty' | 'nullish-fallback' | 'or-fallback'
  /**
   * A child-position read, inside a loop row, of one of the component's own
   * props other than `children` (`{props.footer}`, a destructured `{footer}`,
   * or a const alias of either), not shadowed by a row binding. Decided once
   * in Phase 1 from the binding. The caller may pass a JSX element at that
   * prop, which reaches the client as a `bfMarkup()` value or a `__slot()`
   * marker, so the client writes the row slot as markup, exactly like the
   * same read outside a loop. A row's own data (the item, a preamble local)
   * is never flagged and stays escaped text.
   */
  loopRowPropRead?: true
  /**
   * A child-position read of one of the component's own props, bare
   * (`{children}`, `{footer}`, `{props.footer}`, a const alias of any, a
   * `?? ''` fallback on `children`), not shadowed by a loop row or callback
   * binding: the caller key of that prop (`'children'`, `'footer'`). The
   * caller may pass a JSX element at it, so the read is a place where that
   * prop's content lands. Decided once in Phase 1 from the binding
   * (`attachSlotReads`); the scope-unit pass (`scope-units.ts`) reads it to
   * record in which unit each slot renders (`IRMetadata.scopeUnits`).
   */
  slotRead?: string
  /**
   * Set on a conditional branch that contains a call and reads a value the
   * component's caller supplied that may be, or may build, a live element:
   * anything reached from the props other than a prop whose declared type
   * holds data only (`caller-value-reach.ts` has the full rule). The read
   * can be the callee (`props.renderNode(n)`, `props['renderNode'](n)`), an
   * argument (`apply(props.renderNode, n)`), or a component declaration
   * that reads one (`const draw = n => props.renderNode(n)`). Decided once
   * in Phase 1 from the component's own declarations and the props type.
   *
   * Such a branch may hold an element the caller built
   * (`renderNode={(n) => <Pill id={n.id} />}`), which owns its own state.
   * A loop row keeps the element it got when the branch was mounted rather
   * than evaluating the branch again each time the row's item changes, so
   * the client gives this branch no update effect.
   */
  readsCallerValue?: true
  /** When true, expression calls signal getters or memos (has reactive `foo()` pattern). */
  callsReactiveGetters?: boolean
  /** When true, expression contains function call(s) — any `identifier()` pattern (computed from AST). */
  hasFunctionCalls?: boolean
  /**
   * Staged-IR origin info (#1138). Mandatory as of #1248: every
   * expression-bearing IR node carries `origin` and downstream emit
   * passes (relocate, decideWrapFromAstFlags) read it as the single
   * source of truth for free-reference / reactivity classification.
   */
  origin: OriginInfo
  /**
   * Slot unification Step B (`spec/slot-unification.md` §3(b), §5 Step B):
   * true when this slot's `<!--bf:sN-->…<!--/-->` marker pair can be safely
   * omitted from BOTH SSR and CSR output, because `elidedPath` already gives
   * every claimer a real compile-time DOM path to the slot's position.
   * Decided EXACTLY ONCE, by `client-only-elision.ts`, before either
   * `adapter.generate()` (SSR) or `generateClientJs()` (CSR) run — every one
   * of the nine SSR adapters' `renderExpression` and the CSR template
   * emitters (`html-template.ts`) read this single flag and must never
   * re-derive their own elision decision. Unset/false is always safe
   * (keeps markers, today's behavior); only the compiler pass above may
   * ever set it true.
   */
  markerless?: boolean
  /**
   * Root-relative child-index path to this slot's position (parent index
   * chain, LAST element = the index of the slot itself within its parent's
   * `childNodes`). Valid, and required, only when `markerless` is true —
   * see `SlotSpec.markerless` in `@barefootjs/client/runtime/claim-slots.ts`
   * for the claim-time resolve-or-create semantics this path feeds.
   */
  elidedPath?: readonly number[]
}

export interface IRConditional {
  type: 'conditional'
  condition: JsSourceText
  /** Pre-transformed condition with destructured prop refs rewritten to _p.xxx. */
  templateCondition?: string
  /**
   * Structured parse of `condition` (`parseExpression(condition.trim())`),
   * attached during IR construction so adapters lower the condition from the
   * tree instead of re-parsing the string. Optional/best-effort — see
   * `IRExpression.parsed`; consumers fall back to parsing `condition`.
   */
  parsedCondition?: ParsedExpr
  conditionType: TypeInfo | null
  reactive: boolean
  whenTrue: IRNode
  whenFalse: IRNode
  slotId: string | null
  loc: SourceLocation
  /** When true, condition should be evaluated on client side only */
  clientOnly?: boolean
  /** When true, condition calls signal getters or memos (has reactive `foo()` pattern). */
  callsReactiveGetters?: boolean
  /** When true, condition contains function call(s) — any `identifier()` pattern (computed from AST). */
  hasFunctionCalls?: boolean
  /**
   * Staged-IR origin info — same semantics as `IRExpression.origin`,
   * mandatory as of #1248. The condition expression's classification
   * and free-reference resolution live here; consumers
   * (`isReactiveOrigin`, relocate) read from here instead of running
   * their own walks.
   */
  origin: OriginInfo
}

/**
 * Child component info for loop rendering with createComponent()
 */
export interface IRLoopChildComponent {
  name: string
  slotId: string | null // Slot ID for querySelector targeting
  props: Array<{
    name: string
    value: AttrValue
    isEventHandler: boolean
  }>
  children: IRNode[] // Child nodes for nested component rendering
  loopDepth?: number // 0 = direct child of outer loop, 1+ = inside nested inner loops
  innerLoopArray?: string // Array expression of the innermost enclosing loop (for disambiguation)
  // True when this component sits inside a `conditional` / `if-statement` branch
  // below the enclosing loop body. Such components are initialized by the
  // conditional's `insert()` bindEvents at runtime; emitting them again from
  // the outer initializer would double-wire event handlers (#929).
  insideConditional?: boolean
}

export interface IRLoop {
  type: 'loop'
  /**
   * Array iteration method. Defaults to `'map'`. When `'flatMap'`, emitters
   * use `.flatMap()` instead of `.map()` and children may represent the
   * per-element fragments of the flattened result.
   *
   * For complex flatMap callbacks (block bodies with conditional returns,
   * variable-assigned JSX, etc.) that can't be decomposed into `children`,
   * `flatMapCallback` carries the full callback body with JSX compiled
   * inline via placeholder substitution — see `FlatMapCallback`.
   */
  method?: 'flatMap'
  array: JsSourceText
  /**
   * Structured parse of `array` (`parseExpression(array.trim())`), attached
   * during IR construction so adapters lower the loop's array from the tree
   * instead of re-parsing the string (e.g. the Go adapter's scalar-literal
   * loop typing). Optional/best-effort — mirrors `IRExpression.parsed`;
   * consumers fall back to parsing `array`.
   */
  arrayParsed?: ParsedExpr
  /** Pre-transformed array expr with destructured prop refs rewritten to _p.xxx. */
  templateArray?: string
  arrayType: TypeInfo | null
  itemType: TypeInfo | null
  param: string
  index: string | null
  key: JsSourceText | null
  /** `key` reads this loop's `index` binding, so rebuilding it needs the index. */
  keyReadsIndex?: boolean
  children: IRNode[]
  slotId: string | null
  /**
   * Unique id for this loop's `<!--bf-loop:<id>--> ... <!--bf-/loop:<id>-->`
   * marker pair (#1087). Lets sibling `.map()` calls under the same parent
   * disambiguate their reconciliation range — without this, `findLoopMarkers`
   * returned the last pair to every consumer, so the second loop overwrote
   * the first into the same DOM range.
   */
  markerId: string
  /**
   * The list is written directly in a child component's `children`, so the
   * element that holds it is decided by that component: the client finds it
   * by this loop's marker inside the scope the caller declared around its
   * children (`IRComponent.childrenDeclareScope`).
   */
  passedAsChildren?: true
  loc: SourceLocation

  /**
   * True when the array needs no reconciliation (literal arrays, local consts
   * without prop/signal origin). False for signal arrays, function-call arrays,
   * and direct prop arrays — all of which compile to mapArray.
   */
  isStaticArray: boolean

  /**
   * True when the array is a direct prop reference promoted to mapArray
   * (#1586) — including one reached only through a bare `const x = y`
   * alias-hop chain (`isArrayExprDirectPropRef`, jsx-to-ir.ts, #2724).
   * Adapters use this to include the array in JSON serialization (bf-p)
   * even though isStaticArray is false — the client's mapArray needs the
   * initial data for hydration, unlike signal-backed arrays.
   */
  isPropDerivedArray?: boolean

  /**
   * When true, array expression calls signal getters or memos (computed from AST).
   * Derived Phase 1 so debug tooling (#944) can classify the wrap decision
   * without re-deriving reactivity from the expression string.
   */
  callsReactiveGetters?: boolean
  /**
   * When true, array expression contains any `identifier()` pattern (computed from AST).
   * Combined with `callsReactiveGetters` this distinguishes reactive loops
   * (`items().map(...)` where `items` is a signal) from fallback-wrapped loops
   * (`getItems().map(...)` where `getItems` is an opaque call).
   */
  hasFunctionCalls?: boolean

  /**
   * When the loop body is a single component, store its info here
   * for createComponent-based rendering instead of template strings.
   * This enables proper parent-to-child prop passing (including event handlers).
   */
  childComponent?: IRLoopChildComponent

  /**
   * When the loop body contains nested components (wrapped in elements),
   * store their info here for static array hydration.
   * This enables initializing components that are not direct children of the loop.
   */
  nestedComponents?: IRLoopChildComponent[]

  /**
   * Filter predicate for filter().map() pattern.
   * When present, the loop renders with an if-condition wrapping each iteration.
   * Example: todos.filter(t => !t.done).map(...) stores { param: 't', predicate: ParsedExpr, raw: '!t.done' }
   *
   * Block-body filters like
   *   filter(t => { const f = filter(); if (f === 'active') return !t.done; return true })
   * are normalized to a single boolean `predicate` expression at IR-build time
   * (#2040, `foldBlockToExpr` + `predicateTernaryToLogical` in `jsx-to-ir`), so
   * adapters only ever see the unified expression form — there is no separate
   * block-statement shape to lower.
   */
  filterPredicate?: {
    param: string
    predicate?: ParsedExpr        // Boolean predicate expression (folded from any block body)
    raw: string  // Original string for error messages
    /**
     * `raw` with each destructured-prop read rewritten to its live `_p.<key>`
     * read, the predicate's `templateArray` twin (#3845). The client
     * template runs at module scope, where the component's destructured
     * locals don't exist, so its `.filter(...)` reads this text. Decided in
     * Phase 1 against the binding scope at the predicate (the predicate's
     * own parameter and any enclosing row binding shadow a prop of the same
     * name). Unset when the predicate reads no destructured prop.
     */
    templateRaw?: string
  }

  /**
   * Sort comparator for sort().map() / toSorted().map() pattern.
   * When present, the loop array is sorted before iteration.
   * Example: todos.sort((a, b) => a.priority - b.priority).map(...)
   *
   * The {@link IRLoopSort} struct carries the generic comparator `arrow`
   * (params + body) the SSR adapter serializes to the runtime evaluator
   * (eval-first; `sortComparatorFromArrow` fallback for `localeCompare`), plus
   * the param names + raw body for the client JS round-trip. Lifted off the
   * `.sort()` callback during `jsx-to-ir.ts` chain detection — see
   * `extractSortComparator`. (#2018 P5)
   */
  sortComparator?: IRLoopSort

  /**
   * When both filter and sort are chained, indicates the order of operations.
   * 'filter-sort': filter first, then sort (e.g., filter().sort().map())
   * 'sort-filter': sort first, then filter (e.g., sort().filter().map())
   */
  chainOrder?: 'filter-sort' | 'sort-filter'

  /**
   * Pre-`.map()` iteration shape (#1448 Tier B).
   *
   * When the user writes `arr.entries().map(([i, v]) => ...)`,
   * `arr.keys().map(i => ...)`, or `arr.values().map(v => ...)`,
   * the chain-detection in `transformMapCall` strips the iterator
   * method and records the shape here so adapters can emit the
   * right loop variable bindings:
   *
   *   - `'entries'` → both index and value are bound
   *     (Go: `$i, $v`; Mojo: `$i` + `$v = $arr->[$i]`)
   *   - `'keys'` → only the index is bound
   *     (Go: `$i, $_ :=`; Mojo: `$i` with no per-item lookup)
   *   - `undefined` / `'values'` → standard iteration (value only)
   *
   * The chain detection also synthesises proper `param` / `index`
   * from the `.entries()` destructure pattern so the BF104
   * destructure-param refusal doesn't fire.
   */
  iterationShape?: 'entries' | 'keys'

  /**
   * A `'keys'` loop whose client rows are walked over `array` itself, so the
   * client JS binds `param` as the row's position, not the element. Read by
   * the client-JS collectors only; template output keeps the `keys()` shape.
   */
  keysRowIsPosition?: true

  /**
   * Pre-`.map()` object iteration (#2168 object-entries-map). Distinct
   * from {@link iterationShape}, which is scoped ENTIRELY to an array's
   * own zero-arg `.entries()`/`.keys()`/`.values()` methods — those
   * synthesize a real numeric index off the array's position, and every
   * adapter's consumption of `iterationShape` assumes an actual
   * array/slice underneath.
   *
   * `objectIteration` instead records the STATIC `Object.entries(x)` /
   * `Object.keys(x)` / `Object.values(x)` call form, where `x` is a
   * plain object/Record (not an array): the "index" bound for `'entries'`
   * is a STRING KEY, not a numeric position, and the collection an
   * adapter must iterate is its native map/dict/hash type, not an
   * array/slice. `transformMapCall` strips the `Object.<method>(...)`
   * wrapper the same way it strips `arr.entries()` — `array`/`arrayParsed`
   * end up holding just `x` — and records the shape here so each
   * adapter's loop renderer picks the right native construct:
   *
   *   - `'entries'` → both `index` (bound to the KEY) and `param` (bound
   *     to the VALUE), synthesized from the 2-element destructure the
   *     same way `iterationShape: 'entries'` is (see `jsx-to-ir.ts`'s
   *     `transformMapCall`) — e.g. Jinja `for k, v in x.items()`.
   *   - `'keys'` → `param` bound to the key only — e.g. Jinja
   *     `for k in x.keys()`.
   *   - `'values'` → `param` bound to the value only — e.g. Jinja
   *     `for v in x.values()`. Unlike the array case, `'values'` is NOT
   *     a no-op here: `Object.values(x)` genuinely differs from
   *     iterating `x` itself (`x` isn't iterable at all as a plain
   *     object), so it must be recorded.
   *
   * Iteration ORDER is native-map-dependent: Python `dict`/PHP
   * array-object/Ruby `Hash` preserve the source object's insertion
   * order (matching JS `Object.entries()` semantics exactly), so Jinja,
   * Twig, Blade, and ERB lower directly to their native map/dict/hash
   * iteration. Go's `map[string]T`, Rust's `BTreeMap` (deliberate design,
   * see `num.rs`), and Perl's hash (Xslate/Mojolicious) have NO
   * order-preserving native map type, so those four instead lower to a
   * DETERMINISTIC SORTED-BY-KEY iteration — Go's `{{range}}` (the
   * stdlib's own `fmtsort`), minijinja's `BTreeMap` (already sorted),
   * Kolon's `.kv()`/`.keys()`/`.values()` (verified empirically sorted),
   * and Mojolicious's explicit `sort keys %$hash` (mirroring the
   * existing `spread_attrs`/`_style_to_css` convention in
   * `BarefootJS.pm`). This is a documented, permanent known limitation
   * relative to JS's insertion-order guarantee (not a follow-up TODO) —
   * true insertion order is physically unrecoverable from those
   * languages' native map types once constructed, so sorted order is the
   * best available deterministic approximation, not an interim refusal.
   *
   * Only the OUTERMOST, unchained `Object.<method>(x).map(cb)` shape is
   * recognized — mirroring `iterationShape`'s own scope, chaining
   * (`Object.entries(x).filter(pred).map(cb)`) is not (yet) recognized
   * either, same as the array case.
   */
  objectIteration?: 'entries' | 'keys' | 'values'

  /**
   * Count of enclosing `.map()` loops (0 = outermost, 1 = nested one
   * level deep, ...). Adapters use this to derive the loop body's
   * `key`/`data-key` attribute suffix — `depth > 0 ? 'data-key-' +
   * depth : 'data-key'` — matching `keyAttrName()` in
   * `ir-to-client-js/utils.ts`, which the CSR path and the Hono SSR
   * adapter each already derive independently (a recursion counter and
   * a push/pop stack respectively). Before this field, the 8 template
   * (non-JS) adapters had no depth awareness at all and always emitted
   * plain `data-key` on nested-loop items (#2168 nested-loop-outer-binding).
   */
  depth: number

  /**
   * When true, loop should be evaluated on client side only.
   * SSR adapters should skip rendering and output placeholder markers.
   */
  clientOnly?: boolean

  /**
   * True when the loop body's top-level shape is a JSX Fragment carrying
   * two or more sibling elements (or any non-fragment children whose count
   * exceeds one). Drives per-item marker emission and multi-root template
   * cloning in the client JS / SSR (#1212). Single-root bodies set this to
   * false (the common case) and keep their existing emission verbatim.
   */
  bodyIsMultiRoot?: boolean

  /**
   * True when the loop body is a single whole-item conditional whose at
   * least one branch renders no element (`arr.map(t => cond && <li/>)` or
   * `cond ? <li/> : null`), so an item renders 0-or-1 element per pass
   * (#1665). Drives anchored emission: per-item `<!--bf-loop-i:KEY-->`
   * anchors in the template and a `mapArrayAnchored` call whose renderItem
   * lets `insert()` own the (possibly empty) content. Single-element bodies
   * and both-branch-element ternaries set this false and keep the legacy
   * `mapArray` emission.
   */
  bodyIsItemConditional?: boolean

  /** Type annotation for loop param (e.g., 'Desk'), preserved for .tsx output */
  paramType?: string
  /** Type annotation for loop index param (e.g., 'number'), preserved for .tsx output */
  indexType?: string
  /**
   * Structured pre-return statements of a block-body `.map()` callback
   * (Stage 3 root cure, spec/callback-fidelity.md). Replaces the former
   * `mapPreamble` / `templateMapPreamble` / `typedMapPreamble` string carriers
   * and `preambleFragments`: mixed content (JS text + JSX leaves) is carried as
   * a segment list, never as a sentinel-bearing string, so an emitter that
   * lacks preamble support cannot accidentally interpolate it — rendering goes
   * through `renderPreamble()` (html-template.ts) or not at all.
   */
  preamble?: MapCallbackPreamble

  /**
   * Expression children of the loop body whose free identifiers intersect
   * `preamble.declaredNames` (#2389, patch-on-update follow-up to the Stage 3
   * root cure) — e.g. `{cells}` in `arr.map(t => { const cells = []; ...;
   * return <tr>{cells}<td>{t.name}</td></tr> })`. `mapArray` reuses the same
   * DOM node on a same-key item update via per-item `setItem`, re-running
   * only the wired text/attr slots — a preamble-derived child has NEITHER
   * (it's a bare interpolation, `joinArrayChild` array-join or otherwise),
   * so without this it freezes at its mount-time value forever. Each entry's
   * `slotId` is emitted as the usual `<!--bf:sN-->...<!--/-->` marker pair
   * (same door as a reactive text slot — `irToHtmlTemplate` / Hono's
   * `renderExpression` key off `slotId` alone), but the CLIENT wiring is a
   * distinct claimed 'markup'-slot region-patch effect (`preambleRegions`
   * in the client-JS loop plan), NOT a `reactiveTexts` entry — patching via
   * `.textContent` would escape markup that a `joinArrayChild` region must
   * render raw. `collectLoopChildReactiveTexts` excludes any node collected
   * here (`IRExpression.preambleRegion`) so a qualifying expression is never
   * double-wired. Populated only when `preamble` is set and the loop is NOT
   * `isStaticArray` — a static array's SSR-rendered items are never
   * recreated via signals, so there is nothing to patch.
   */
  preambleRegions?: PreambleRegionSource[]

  /**
   * When `.map(callback)` destructures its item parameter (array or object
   * pattern), this captures each destructured binding's name and the
   * accessor path into the item. The client-JS emitter rewrites binding
   * references to `__bfItem().path` so fine-grained effects read the
   * per-item signal accessor instead of a once-captured local (#951).
   *
   * Example: `.map(([, cfg]) => ...)` produces `[{ name: 'cfg', path: '[1]' }]`.
   * Example: `.map(({ user: { name } }) => ...)` produces `[{ name: 'name', path: '.user.name' }]`.
   *
   * Absent when the param is a simple identifier or when the pattern
   * contains unsupported shapes (rest element, computed property key) —
   * those cases raise `BF025` at Phase 1.
   */
  paramBindings?: LoopParamBinding[]
  /**
   * Pre-computed free identifiers referenced by the `array` expression
   * (#1267). Populated during `transformMapCall` from the originating AST
   * node so downstream callers can ask `arrayFreeIdentifiers.has(name)`
   * instead of running word-boundary regex against `array`.
   */
  arrayFreeIdentifiers?: ReadonlySet<string>

  /**
   * For flatMap callbacks whose body can't be decomposed into simple
   * `children` (block bodies with conditional returns, variable-assigned
   * JSX, etc.). Carries the body as structured segments (JS text +
   * compiled JSX-leaf IR) rendered through `renderPreamble()`, plus the
   * raw TSX for JSX-runtime SSR adapters.
   *
   * When present, `children` is empty — emitters use this field instead.
   */
  flatMapCallback?: FlatMapCallback
}

/**
 * A compiled flatMap callback body, carried as structured segments (the same
 * shape as {@link MapCallbackPreamble}, rendered through the same
 * `renderPreamble()` door) — never as a sentinel-bearing string. JSX-runtime
 * SSR adapters emit `rawBody` (real TSX, branded) instead.
 */
export interface FlatMapCallback {
  /** Callback parameters text, e.g. `"(frame, i)"` */
  params: string
  /** Callback body as js-text / compiled-JSX-leaf segments. */
  segments: PreambleSegment[]
  /** Original callback body text (JSX intact) for JSX-runtime SSR adapters. */
  rawBody: TsxSourceText
}

/**
 * Raw TSX source text (types + JSX intact), branded so it is only assignable
 * where a JSX-runtime SSR adapter emits real TSX (Hono / TestAdapter). Plain
 * strings destined for the client bundle cannot satisfy this type, and this
 * type must never be spliced into plain-JS emission — the write-side twin of
 * the "never parse JS with regex" rule: raw source crossing into an emitted
 * artifact is tagged with its only legal destination.
 */
export type TsxSourceText = string & { readonly __tsxSourceBrand: unique symbol }

/** Constructor for {@link TsxSourceText} — the single place the brand is applied. */
export function tsxSourceText(raw: string): TsxSourceText {
  return raw as TsxSourceText
}

export interface ModuleWriteStatement {
  /** A binding declaration required by a write. Its scope is the module. */
  moduleDeclaration?: true
  /** Use the structured declaration at the same source position when available. */
  preferStructured?: boolean
  loc: SourceLocation
  tsx: TsxSourceText
  untypedTsx: TsxSourceText
}

/**
 * One segment of a `.map()` callback preamble. Mixed content is structured,
 * never a sentinel-bearing string: `js` segments carry JSX-free JS source text
 * (types stripped; `templateText` set when the destructured-prop rewrite
 * differs), `jsx` segments carry the compiled IR of one JSX leaf. Segments
 * concatenate in source order with no separators (they are sub-statement
 * spans).
 */
export type PreambleSegment =
  | {
      kind: 'js'
      /** Type-stripped JS text for the client bundle. */
      text: string
      /** `text` with destructured prop refs rewritten to `_p.xxx`, when different. */
      templateText?: string
    }
  | { kind: 'jsx'; ir: IRNode }

/**
 * The structured pre-return statements of a block-body `.map()` callback
 * (Stage 3 root cure, spec/callback-fidelity.md). Client emission renders
 * `segments` via `renderPreamble()` (html-template.ts) — the only door; a
 * consumer that can't call it has no way to splice the preamble, so a missing
 * wire-up is a type error or an explicit refusal, never a silent leak.
 * JSX-runtime SSR adapters emit `ssrText` (real TSX) instead.
 */
export interface MapCallbackPreamble {
  segments: PreambleSegment[]
  /** Raw preamble source (types + JSX intact) for JSX-runtime SSR adapters. */
  ssrText: TsxSourceText
  /** const/let/function names the preamble declares (D5 key-derivability guard). */
  declaredNames: string[]
  /**
   * The whole preamble as backend-neutral value declarations — set only when
   * EVERY statement is one (#2447). This is the DSL SSR carrier: a template
   * language cannot execute `segments` (that is JS text, for the client bundle
   * and for JS-runtime SSR), but it CAN declare a per-row local, and each
   * declaration's initializer is a {@link ParsedExpr} every adapter already
   * knows how to emit in its own syntax — the same door `arrayParsed` /
   * `filterPredicate.predicate` / `sortComparator` go through.
   *
   * All-or-nothing on purpose. A preamble is a statement SEQUENCE with
   * order-dependent scope; lowering the declarable prefix and dropping the rest
   * would leave later statements' effects missing with no diagnostic — the
   * silent divergence #2447 was. So one non-declaration statement (an
   * assignment, a loop, a call for side effects) or one initializer the
   * expression subset cannot model leaves this `undefined`, and the Phase-1
   * DSL gate refuses the whole loop with `/* @client *\/` guidance.
   *
   * ONE exception (#2797): a declaration whose initializer is a function
   * literal is ELIDED (contributes no entry here) rather than refusing the
   * preamble, when EVERY read of that name outside its own binding sits
   * inside an event-handler `JsxAttribute` (`/^on[A-Z]/`) value position —
   * see `neutralPreambleDeclarations`'s `everyReadIsEventHandlerPropValue`
   * check. Every DSL adapter's own SSR component-prop builder already skips
   * an event-handler prop outright, so a name read only that way never needs
   * an SSR representation; the client-JS preamble (`segments`) still carries
   * the real closure. This can leave `declarations` a legally EMPTY array
   * (all-declared names elided) rather than `undefined` — the Phase-1 gate
   * checks falsiness, and `[]` is truthy, so an empty array reads as "fully
   * declared, nothing to emit," not a refusal.
   *
   * Declarations appear in source order and may read earlier ones; adapters
   * emit them in order, so an earlier local is in scope for a later
   * initializer, exactly as in the source.
   */
  declarations?: PreambleValueDeclaration[]
  /**
   * The subset of {@link declaredNames} that accumulate JSX leaves — the
   * `push`/`unshift` targets of a `jsx` segment and the declaration targets of
   * a leaf-bearing initializer (`const out = xs.map(x => <td/>)`). Only these
   * get the `{out}` array-join child emission; a value-only local (`{label}`)
   * keeps the plain interpolation it always had.
   */
  builderNames: string[]
  /**
   * The subset of {@link declaredNames} whose OWN initializer is itself
   * reactive — reads a signal / memo / reactive prop, directly or
   * transitively through an earlier preamble declaration (#2596). `undefined`
   * (never an empty array) when the preamble contributes no such name, or
   * when it isn't a value-only declaration sequence this analysis covers
   * (see `preambleFromValueStatements`'s caller — a JSX-building preamble
   * doesn't compute this and leaves it unset).
   *
   * Used to decide whether a loop-body CONDITIONAL whose condition
   * bare-references a preamble local should carry the IR `reactive` flag
   * (`markPreambleConditionalReactivity`, jsx-to-ir.ts). Deliberately NOT the
   * same test `collectPreambleRegions`/`markPreambleAttrSlots` use for
   * text/attr positions — those mark ANY reference to `declaredNames`
   * reactive because their region-patch effect re-runs the whole preamble
   * unconditionally on row update, and ordinary signal auto-tracking inside
   * that effect picks up genuine dependencies regardless of the IR flag. A
   * conditional instead swaps whole DOM subtrees via `insert()`, so it stays
   * unwrapped unless the local it reads is proven to depend on an actual
   * external signal — a bare `item.title`-derived local needs no such wrap.
   */
  reactiveNames?: string[]
}

/**
 * One `const`/`let` value declaration from a `.map()` callback preamble, in
 * backend-neutral form (#2447 — see {@link MapCallbackPreamble.declarations}).
 * `name` is always a simple identifier: a destructuring binding declares
 * several names from one initializer, which no adapter has a single per-row
 * local form for, so that shape refuses instead of being carried here.
 */
export interface PreambleValueDeclaration {
  /** Declared local name (simple identifier binding). */
  name: string
  /** Initializer, structured for per-adapter emission. */
  valueParsed: ParsedExpr
  /**
   * Initializer source text, for a diagnostic that needs to quote it. Never an
   * emission input — emission goes through `valueParsed`.
   */
  raw: string
}

/**
 * One loop-body expression child classified as a preamble-patched region
 * (#2389 — see `IRLoop.preambleRegions`). `expr` is the raw (unwrapped)
 * expression text, exactly as carried on the source `IRExpression` node;
 * emitters wrap it with the loop-param accessor at codegen time, matching
 * every other loop-body expression. `joinArrayChild` mirrors the
 * `IRExpression` field of the same name — the client-JS plan builder uses it
 * to decide between the array-join value expression and a plain (escaped)
 * text value, keeping the region's re-render byte-identical to the row
 * template's own `irToHtmlTemplate` rendering of the same node.
 */
export interface PreambleRegionSource {
  slotId: string
  expr: JsSourceText
  joinArrayChild?: boolean
}

/**
 * The preamble's JS text (js segments only, concatenated), for read-side
 * analysis — free-identifier scans, reachability edges, rest-misuse checks.
 * JSX-leaf interiors are compiled IR and are analyzed through their own IR
 * walks, exactly as the former placeholder carrier excluded them. NEVER use
 * this for emission — emission goes through `renderPreamble()`.
 */
export function preambleAnalysisText(p: Pick<MapCallbackPreamble, 'segments'>): string {
  let out = ''
  for (const seg of p.segments) if (seg.kind === 'js') out += seg.text
  return out
}

/**
 * Template-context variant of {@link preambleAnalysisText} (destructured prop
 * refs rewritten). Read-side analysis only.
 */
export function preambleAnalysisTemplateText(p: Pick<MapCallbackPreamble, 'segments'>): string {
  let out = ''
  for (const seg of p.segments) if (seg.kind === 'js') out += seg.templateText ?? seg.text
  return out
}

/**
 * A property key destructured at a `.map()` callback's item parameter, with
 * its `IdentifierName` classification pre-computed at IR-build time. The
 * emitter uses `isIdent` to decide between unquoted (`foo: ...`) and quoted
 * (`"data-foo": ...`) destructure-pattern forms without re-running an
 * identifier regex of its own — single source of truth for the
 * classification (#1244 pattern F).
 */
export interface RestExcludeKey {
  /** Raw key text, as it appeared in the source destructure pattern. */
  key: string
  /** True when `key` parses as a JS `IdentifierName` (`ts.isIdentifierText`). */
  isIdent: boolean
}

/**
 * Structured, non-string form of a `.map()` callback destructure accessor
 * step — one entry per `.foo` / `["a-b"]` / `[0]` step folded into
 * {@link LoopParamBinding.path}. Adapters that need to build their own
 * accessor expression (rather than splice `path` in as a JS suffix) walk
 * `segments` instead of parsing `path` with a regex (repo rule: never parse
 * JS/TS syntax with regex or string matching).
 *
 * - `{ kind: 'field', key, isIdent }`: an object-property step. `isIdent`
 *   uses the same `ts.isIdentifierStart`/`isIdentifierPart` classification
 *   as {@link RestExcludeKey.isIdent} — an adapter choosing between a native
 *   `.foo` accessor and a quoted/bracketed one (`["data-priority"]`, a
 *   quoted map key, ...) reads this instead of re-deriving the identifier
 *   rule itself.
 * - `{ kind: 'index', index }`: an array-position step (`[0]`, `[1]`, ...).
 */
export type LoopBindingPathSegment =
  | { kind: 'field'; key: string; isIdent: boolean }
  | { kind: 'index'; index: number }

/**
 * Destructured binding extracted from a `.map()` callback's item parameter.
 *
 * For *fixed* bindings (plain identifier, alias, nested access), `path` is a
 * JS accessor suffix (starts with `.` or `[`) appended to the synthetic
 * `__bfItem()` call. References to the binding compile to
 * `__bfItem()${path}`.
 *
 * When `rest` is set, the binding is a rest element. `path` is the parent
 * accessor (`''` at the loop root, `.rows` etc. when nested):
 *
 * - `kind: 'object'`: references compile to an IIFE that destructures the
 *   parent and returns the residual object — `__bfItem()${path}` minus the
 *   sibling keys listed in `exclude`. Each entry is already classified as
 *   identifier-or-not by the IR builder.
 * - `kind: 'array'`: references compile to `__bfItem()${path}.slice(from)`.
 *
 * Computed property keys can't be expressed in any of these forms and still
 * raise `BF025` at Phase 1.
 */
export interface LoopParamBinding {
  name: string
  path: string
  rest?:
    | { kind: 'object'; exclude: readonly RestExcludeKey[] }
    | { kind: 'array'; from: number }
  /**
   * Structured form of `path` (see {@link LoopBindingPathSegment}).
   *
   * - Fixed bindings (`rest` unset): the full accessor from the loop item to
   *   this binding, one segment per `path` step. Always non-empty — a fixed
   *   binding always has at least one accessor step.
   * - Rest bindings (`rest` set): the structured form of the PARENT prefix
   *   (i.e. of `path`, which for rest bindings holds the parent prefix, not
   *   an accessor to the rest binding itself) — possibly empty when the
   *   rest sits at the loop root (`({ ...rest }) => …` / `([...rest]) => …`).
   *
   * Optional only so older/foreign IR (built before this field existed)
   * still type-checks; `extractLoopParamBindings` always populates it now.
   * Downstream gates (`isLowerableLoopDestructure`) treat a missing
   * `segments` as "unknown shape" and refuse conservatively rather than
   * reading it as "binding at the loop root".
   */
  segments?: readonly LoopBindingPathSegment[]
  /**
   * Set on a `length` binding when the type checker proves that the value it
   * is destructured from is a string or an array: JS then reads their own
   * `.length`, which is no field of the row. Unset for an object's `length`
   * field, and for a value the types leave open (`any`, a nullable one).
   */
  ownLength?: true
  /**
   * Client JS only: the row accessor call this binding reads through
   * (`__bfItem_l0()`), set on the bindings of a nested destructured `.map()`
   * row so its render callback does not shadow an enclosing row's
   * `__bfItem` (#3397). Absent for a top-level row, which reads `__bfItem()`.
   */
  accessor?: string
}

export interface IRComponent {
  type: 'component'
  name: string
  props: IRProp[]
  propsType: TypeInfo | null
  children: IRNode[]
  template: string // Reference to partial
  slotId: string | null // For components with event handlers
  /**
   * True when `name` is a dynamic-tag local (`const Tag = children.tag`)
   * rather than a real component reference. Such a "component" has no
   * registrable template — it is a runtime-chosen tag. Consumed ONLY by
   * the Go template adapter, which lowers it to a children passthrough so
   * the dead branch registers cleanly (Hono/CSR/Mojo ignore this flag).
   * Omitted (undefined) for ordinary components to keep IR diffs minimal.
   */
  dynamicTag?: boolean
  /**
   * `children` hold a list (`IRLoop.passedAsChildren`), so every backend
   * writes them between `<!--bf-children:<scope>-->` and its end comment,
   * where `<scope>` is the scope id of the component making this call
   * (spec/children-scope.md).
   */
  childrenDeclareScope?: true
  /**
   * True when this component is a DIRECT member of an `IRLoop.children`
   * array (the loop's row-root component, e.g. `{rows().map(r => <Row/>)}`).
   * Such a component owns its own per-row identity and gets a freshly
   * randomized `bf-s` — it does NOT derive its scope id from the parent
   * scope + mount slot the way an ordinarily-slotted child does.
   *
   * A component nested *below* the row root (e.g. `<li><Badge/></li>` where
   * `<li>` is the loop row root) is NOT marked — it derives its scope id
   * from parent scope + slot like any other slotted child. See
   * `derivesScopeFromSlot` in `./adapters/child-scope.ts`, which is the one
   * predicate every backend must consult instead of re-deriving this fact.
   */
  loopItemRoot?: boolean
  /**
   * True when this component IS the entire render root of a client-
   * interactive component (`'use client'`, or otherwise needing client
   * init) — no wrapping element of its own. Such a root has no DOM node
   * to hang `bf-s`/`bf-p` on, so the adapter must wrap its rendered
   * output in a comment-based scope marker pair instead, mirroring
   * `IRFragment.needsScopeComment` (which handles the analogous
   * multi-element-fragment-root case). Computed once, in `compiler.ts`
   * (`decideComponentRootScopeComment`) right after `metadata.clientAnalysis`
   * becomes available — NOT in `jsx-to-ir.ts`'s per-node transform, since
   * "is this component client-interactive" isn't known until then. Every
   * adapter renders the pair from this ONE flag (#3141) instead of each
   * re-deriving the "root is a component" check locally.
   */
  needsScopeComment?: boolean
  /**
   * The unit this call opens: it carries `data-bf-permanent` (spec/scope-ids.md
   * "Units"). The instance, and everything the call renders, belongs to that
   * unit. Set by the scope-unit pass (`scope-units.ts`); absent for a call that
   * opens none.
   */
  opens?: IRScopeUnit
  /**
   * The innermost unit, opened strictly below this component's own root
   * element, that the call is written inside (a `<Region>` or a
   * `data-bf-permanent` element around it) and below the nearest call it is an
   * argument of (`passedVia`): a unit written around that call is its link's
   * `outer`. The component's own host instance is not in that unit, so the call
   * crosses a unit boundary; a unit the root element itself opens
   * (`IRMetadata.scopeUnits.root`) is the host's own and is not listed. Absent
   * when no unit is between the call and that boundary (or the host's root).
   * Excludes the call's own `opens`.
   */
  inUnit?: IRScopeUnit
  /**
   * The component calls this call is an argument of, innermost first: it is
   * written in their children (slot `children`) or in a JSX-valued prop
   * (slot = the prop name). It renders where the callee places that slot, which
   * only the callee's own source shows (`IRMetadata.scopeUnits.slots`), so the
   * call may land in a different unit from its host: `resolveCallUnit` combines
   * the two, in the order the units nest in the rendered DOM. Absent when the
   * call is no argument of another component call.
   */
  passedVia?: IRPlacedVia[]
  /**
   * The loops around the call in this component's body, outermost first: what
   * the call's row path is built from (spec/scope-ids.md "Positions"). The path
   * starts at the nearest instance that minted its own id, so the loops of an
   * enclosing component's caller are appended by whoever mints (at render).
   * Absent outside loops.
   */
  rowPath?: IRRowPathStep[]
  /**
   * Set only on a marked call (`opens`, `inUnit` or `passedVia` present): the
   * props whose values cannot reach an independent root, because they are a
   * function, a signal or a memo, or read a signal or memo
   * (`unsendable-props.ts`). An independent root takes serializable props only
   * (spec/scope-ids.md "Ownership across units"), so the render-time check
   * runs here and nowhere else. Absent when no prop is such.
   */
  unsendableProps?: IRUnsendableProp[]
  loc: SourceLocation
}

/**
 * A unit a component call or element lexically opens or sits in
 * (spec/scope-ids.md "Units"). A fragment is declared at render time, never
 * written in a component, so it is not here.
 */
export type IRScopeUnit =
  | { kind: 'region'; id: string }
  | { kind: 'permanent'; key: IRPermanentKey }

/**
 * The key of a `data-bf-permanent` node, as the router reads it: the
 * attribute's value, else the node's `id`. `literal` is a string written in
 * the source. `dynamic` is evaluated at render, where the call is: `value` is
 * the attribute (or `id`) value, lowered like any other attribute value, and
 * the unit tag comes from the evaluated string.
 */
export type IRPermanentKey =
  | { kind: 'literal'; value: string }
  | {
      kind: 'dynamic'
      value: AttrValue
      /**
       * The node's `id` value, used as the key when `value` evaluates to an
       * empty string (the router's fallback). Absent when the node has no `id`:
       * an empty `value` then makes the node ordinary content, not a unit.
       */
      fallback?: AttrValue
    }

/** One link of a `passedVia` chain: a component call and the slot the argument is written in. */
export interface IRPlacedVia {
  component: string
  /** `'children'`, or the name of the JSX-valued prop. */
  slot: string
  /**
   * The innermost unit written around that call, below the argument boundary
   * of the next link (or below the root element when this is the last link):
   * the unit the content continues in once it leaves what the callee places it
   * in. A unit inside the argument itself is not here but on the call
   * (`inUnit`) or the read (`IRSlotPlacement.unit`), which are deeper.
   */
  outer?: IRScopeUnit
}

/** One loop around a call: the key of its row, else the row index. */
export interface IRRowPathStep {
  /** The row key expression (`IRLoop.key`), evaluated in the row's scope. */
  key: JsSourceText | null
  /** `key`, parsed. */
  keyParsed?: ParsedExpr
  /** The loop's index binding, the row index when `key` is null. */
  index: string | null
}

/** A prop an independent root cannot take, with the reason. */
export interface IRUnsendableProp {
  name: string
  why: 'function' | 'signal' | 'memo' | 'reactive-read'
}

/**
 * What a component says about units, for the calls that render it
 * (`IRMetadata.scopeUnits`; spec/compiler.md "Scope units").
 */
export interface IRScopeUnits {
  /**
   * The unit the root element itself opens (`data-bf-permanent` on the
   * element, or `<Region asChild>` as the root). The instance belongs to it, and
   * so does the whole body.
   */
  root?: IRScopeUnit
  /**
   * The rendered root elements do not agree: some open a unit and others do
   * not, or they open different ones (a component with several returns). `root`
   * is then absent and only a render knows the unit of the instance.
   */
  rootVaries?: true
  /** Every place the body renders a received slot (`children`, a JSX-valued prop). */
  slots: IRSlotPlacement[]
}

/**
 * One read of a received slot in the component's body: where its content
 * lands.
 */
export interface IRSlotPlacement {
  /** `'children'`, or the caller key of the prop. */
  slot: string
  /**
   * The innermost unit around the read, below the root element (the root's own
   * is `IRScopeUnits.root`) and below the nearest call the read is an argument
   * of (`via`). Absent: no unit between the read and that boundary.
   */
  unit?: IRScopeUnit
  /**
   * The unit the root element the read is under opens: a read with nothing
   * deeper around it renders in it. Kept per read, since the root differs from
   * one returned branch to the next.
   */
  root?: IRScopeUnit
  /** The component calls the read is an argument of, innermost first: the content continues to the slot they place it in. */
  via?: IRPlacedVia[]
}

export interface IRSlot {
  type: 'slot'
  name: string
  loc: SourceLocation
}

export interface IRFragment {
  type: 'fragment'
  children: IRNode[]
  /** When true, this fragment just passes through children (Context Provider pattern) */
  transparent?: boolean
  /** When true, emit a comment-based scope marker instead of bf-s attributes on children */
  needsScopeComment?: boolean
  loc: SourceLocation
}

export interface IRProvider {
  type: 'provider'
  contextName: string   // "MenuContext" (extracted from X.Provider)
  valueProp: IRProp     // The 'value' prop expression
  /** Data fields and getter bodies evaluated by a template provider snapshot. */
  serverValueReads?: ParsedExpr[]
  /** Provider members declared as callbacks by the createContext type. */
  callbackKeys?: readonly string[]
  children: IRNode[]
  loc: SourceLocation
}

/**
 * Async streaming boundary node for out-of-order SSR.
 *
 * Maps to `<Async fallback={...}>children</Async>` in JSX.
 * Adapters translate this to their native streaming mechanism:
 *   - Hono: `<Suspense fallback={...}>` (native streaming)
 *   - Go: `bfAsyncBoundary()` + OOS resolve chunks
 */
export interface IRAsync {
  type: 'async'
  /** Unique boundary ID (e.g., "a0", "a1") — assigned by the compiler */
  id: string
  /** Fallback content shown while loading (e.g., skeleton UI) */
  fallback: IRNode
  /** Resolved content rendered after data loads */
  children: IRNode[]
  loc: SourceLocation
}

/**
 * If statement node for component-level conditional returns.
 * Preserves if-else structure from source code (early returns).
 */
export interface IRIfStatement {
  type: 'if-statement'
  /** The condition expression (e.g., "name === 'github'") */
  condition: JsSourceText
  /** Pre-transformed condition with destructured prop refs rewritten to _p.xxx. */
  templateCondition?: string
  /**
   * Structured parse of `condition` (`parseExpression(condition.trim())`),
   * attached during IR construction so adapters lower the condition from the
   * tree instead of re-parsing the string. Optional/best-effort — see
   * `IRExpression.parsed`; consumers fall back to parsing `condition`.
   */
  parsedCondition?: ParsedExpr
  /** The JSX return in the then branch */
  consequent: IRNode
  /** The else branch: either another IRIfStatement (else if) or IRNode (final else) */
  alternate: IRNode | null
  /**
   * Variables declared in the if block scope. `initializer` is the
   * de-typed JS source used by client-emit; `typedInitializer` (when
   * present) is the source-verbatim form including any `as <T>` casts —
   * preserved so SSR `.tsx` emit can keep the original type information,
   * which downstream tsc relies on for narrowing (#1453: a
   * `const Tag = children.tag as any` collapsing to `children.tag` makes
   * the JSX `<Tag/>` raise TS2604 because `unknown` has no call signature).
   */
  scopeVariables: Array<{
    name: string
    initializer: string
    templateInitializer?: string
    typedInitializer?: string
  }>
  loc: SourceLocation
}

// =============================================================================
// IR Attributes & Events
// =============================================================================

export type IRTemplatePart =
  | { type: 'string'; value: string }
  | { type: 'expression'; expr: JsSourceText; templateExpr?: JsSourceText; parsed: ParsedExpr }
  | { type: 'ternary'; condition: string; templateCondition?: string; parsedCondition?: ParsedExpr; whenTrue: string; whenFalse: string }
  /**
   * `${MAP[KEY]}` indexed lookup against a `Record<T, string>` literal
   * (e.g. `${variantClasses[variant]}` where `variantClasses` is a
   * const Record). Resolved at IR construction time:
   *   - `cases` carries the literal `{ default: '...', secondary: '...' }` body
   *   - `key` is the JS expression used as the index (typically a prop / param name)
   *   - `templateKey` is the prop-rewritten variant (e.g. `_p.variant`)
   * Adapters that don't run JS at SSR time use `cases` + `key` to emit
   * a switch/conditional. Adapters that do (Hono) can ignore the part
   * structure and re-render the original JS.
   */
  | { type: 'lookup'; cases: Record<string, string>; key: string; templateKey?: string }

/**
 * Discriminated union for attribute / component-prop values (#1264).
 *
 * Replaces the legacy `value: string | IRTemplateLiteral | null` plus
 * sibling `dynamic` / `isLiteral` boolean flags. Every adapter switches on
 * `value.kind` exhaustively, so adding a new shape becomes a type error
 * at every emit site instead of a silent fallthrough.
 *
 * Variants:
 * - `literal`  — value came from a string-literal attribute (`<X y="z" />`).
 * - `expression` — value came from a JSX expression (`<X y={e} />`).
 *   Carries the optional `templateExpr` (prop-rewritten form for SSR
 *   template inlining) and `presenceOrUndefined` (the `expr || undefined`
 *   peel result for boolean-presence attrs).
 * - `boolean-attr` — bare attribute on an intrinsic element
 *   (`<button disabled />`). Element-only.
 * - `boolean-shorthand` — bare attribute on a component (`<X disabled />`),
 *   which becomes `disabled={true}` at the call site. Component-only.
 * - `template` — structured template literal with ternaries / Record-lookups
 *   (the shape previously called `IRTemplateLiteral`). Adapters that can
 *   run JS at SSR re-emit the JS; adapters that can't (Go-template) walk
 *   the parts.
 * - `spread` — JSX spread (`<X {...rest} />`). The IR attribute / prop
 *   keeps `name === '...'` as a companion marker but `kind === 'spread'`
 *   is the authoritative discriminator.
 * - `jsx-children` — a component prop whose value is JSX
 *   (`<X header={<h1/>} />`). Component-only.
 */
export type AttrValue =
  | LiteralAttr
  | ExpressionAttr
  | BooleanAttr
  | BooleanShorthandAttr
  | TemplateAttr
  | SpreadAttr
  | JsxChildrenAttr

export interface LiteralAttr {
  kind: 'literal'
  /** Raw string from the source. Emitted unquoted into HTML attribute body,
   *  JSON.stringify'd when re-rendered as a component prop. */
  value: string
}

export interface ExpressionAttr {
  kind: 'expression'
  /** Source-level JS expression text (e.g. `count()`, `props.checked`). */
  expr: JsSourceText
  /** `expr` with destructured prop refs rewritten to `_p.xxx`, for SSR
   *  template inlining. Absent when no rewrite was needed. */
  templateExpr?: JsSourceText
  /**
   * Structured parse of `expr` (`parseExpression(expr.trim())`), attached
   * during IR construction so adapters lower the attribute value from the tree
   * instead of re-parsing the string (often several times per attribute).
   * Optional/best-effort — see `IRExpression.parsed`; consumers fall back to
   * parsing `expr`.
   */
  parsed?: ParsedExpr
  /** Set when the producer peeled an `expr || undefined` boolean-presence
   *  pattern; adapters fold this back into `(expr) || undefined` at emit. */
  presenceOrUndefined?: boolean
  /**
   * Set on the guard Phase 1 builds from a literal attribute
   * (`IRAttribute.spreadOverridable`): the text prints as written whatever the
   * attribute's name, so a boolean attribute (`disabled=""`, `hidden="false"`)
   * is not read for the truthiness of its text.
   */
  literalText?: true
  /**
   * Carries the parsed parts when the producer collapses a structured
   * template literal back into a JS expression (component-prop path —
   * `jsx-to-ir.ts` collapses `template` → `expression` because component
   * props are runtime values). Template-based SSR adapters (Mojo, Go)
   * read this to recover the structured form and emit a per-part
   * lookup / ternary; JS-runtime adapters (Hono) ignore it and keep
   * using `expr`. This is a transitional shape until #1264-style lift
   * surfaces template parts as a first-class IR variant on component
   * props.
   */
  parts?: IRTemplatePart[]
  /**
   * The author's source for `expr` with its TypeScript syntax intact
   * (`store as never`, `value!`, `(v: string) => …`), for adapters that emit
   * type-checked TSX (`preserveTypes`). Set only when `expr` came from a
   * type-stripped read of the source and the two texts differ. `forExpr` is
   * the `expr` it was captured beside: a later rewrite of `expr` makes them
   * differ, and the adapter then falls back to `expr`.
   */
  typed?: TypedExprSource
  /**
   * Set on a component prop whose value is a bare read of a const holding a
   * fully static array or object literal (`<Kid xs={QS} />` beside
   * `const QS = ['a', 'b']`): that literal, as source text and parsed tree.
   * A template receives the props, not the module's or the component's
   * consts, so a template adapter passes the literal, as if the source had
   * written it in place (`templatePropValue`). JS-runtime consumers (Hono,
   * the client JS) keep `expr`, so the child receives the const's own value
   * and its identity.
   */
  staticConstLiteral?: { expr: JsSourceText; parsed: ParsedExpr }
}

/** See {@link ExpressionAttr.typed}. */
export interface TypedExprSource {
  tsx: TsxSourceText
  forExpr: JsSourceText
}

export interface BooleanAttr {
  kind: 'boolean-attr'
}

export interface BooleanShorthandAttr {
  kind: 'boolean-shorthand'
}

export interface TemplateAttr {
  kind: 'template'
  parts: IRTemplatePart[]
}

export interface SpreadAttr {
  kind: 'spread'
  expr: JsSourceText
  templateExpr?: string
  /**
   * Structured parse of `expr` (`parseExpression(expr.trim())`), attached
   * during IR construction so adapters lower the spread bag from the tree
   * instead of re-parsing the string with `ts.createSourceFile`. Optional /
   * best-effort — mirrors `ExpressionAttr.parsed`: it may be absent (a node the
   * attach walk misses, or an empty `expr`), and parsing may yield
   * `{ kind: 'unsupported' }`, which adapters treat as unlowerable and handle
   * via their existing non-conditional spread paths (or BF101).
   */
  parsed?: ParsedExpr
  /**
   * Component-scoped, stable slot ID assigned at IR-build time for
   * adapters that need to plumb the spread bag through a structured
   * data path (Go template's `.Spread_N`, future Mojo `$bf_spread_n`).
   * Hono ignores it. Only populated when the spread reaches the
   * bag-emitting branch — closed-type rest spreads short-circuit to
   * per-key expansion earlier and leave this unset (#1407).
   */
  slotId?: string
  /**
   * Set on a child-component call's spread (`<Child {...props} />`) whose
   * source is the component's own props object, through any alias hop
   * (`resolveRestSpreadOriginCore` → `'props'`). Such a spread carries
   * exactly the keys the caller passed, so the client JS merges it with the
   * call's explicit props in source order, as JS does (#3688). Unset for
   * any other spread, including a `{...rest}` bag.
   */
  propsObject?: true
  /**
   * Which of the caller's own prop bags this spread forwards whole: `'props'`
   * for the component's props object, `'rest'` for its destructured
   * `...rest` binding, through any alias hop (`resolveRestSpreadOriginCore`).
   * Decided once in Phase 1, where a name an enclosing loop row or callback
   * binds is that binding, not the bag. Unset for any other spread, and never
   * set on a closed-type rest spread (that one unrolls per key). The client
   * reads every key of such a spread off `_p`, so the hydration payload must
   * carry the caller's whole bag (`ClientAnalysis.readsCallerBag`, #3845).
   */
  callerBag?: 'props' | 'rest'
  /**
   * The caller keys a `callerBag: 'rest'` spread leaves out: the keys the
   * component destructured before the rest element, as the caller spells
   * them (`{ title: t, ...rest }` omits `title`), from the signature or
   * from a body destructure of the props object (`restBagOmittedKeys`).
   * The client holds the rest bag as the caller's whole props object
   * (`_p`), so every reader of the bag (the child props object, the
   * registration template, `applyRestAttrs`) takes these keys out
   * (#3714). Set exactly when `callerBag` is `'rest'`.
   */
  restOmittedKeys?: readonly string[]
  /**
   * Set when the spread's identifier is spelled like the component's props
   * object but a loop row, callback parameter, destructured field or
   * preamble local binds that name at the spread (`rows.map((props) => <li
   * {...props} />)`, #3727). It spreads that binding, not the props object, so
   * `spreadsPropsObject` is false for it. Decided once in Phase 1; unset for
   * every other spread.
   */
  shadowsPropsObject?: true
}

export interface JsxChildrenAttr {
  kind: 'jsx-children'
  children: IRNode[]
}

/**
 * Constructors for `AttrValue` variants. Centralised so the producer
 * (`jsx-to-ir.ts`) and any future hand-built IR fixture share the same
 * canonical shape — and so optional fields (`templateExpr`, `presenceOrUndefined`)
 * are only set when present.
 */
export const AttrValueOf = {
  literal(value: string): LiteralAttr {
    return { kind: 'literal', value }
  },
  expression(
    expr: string,
    opts?: {
      templateExpr?: string
      presenceOrUndefined?: boolean
      parts?: IRTemplatePart[]
      typed?: TypedExprSource
    },
  ): ExpressionAttr {
    return {
      kind: 'expression',
      expr,
      ...(opts?.templateExpr !== undefined && { templateExpr: opts.templateExpr }),
      ...(opts?.presenceOrUndefined !== undefined && { presenceOrUndefined: opts.presenceOrUndefined }),
      ...(opts?.parts !== undefined && { parts: opts.parts }),
      ...(opts?.typed !== undefined && { typed: opts.typed }),
    }
  },
  booleanAttr(): BooleanAttr {
    return { kind: 'boolean-attr' }
  },
  booleanShorthand(): BooleanShorthandAttr {
    return { kind: 'boolean-shorthand' }
  },
  template(parts: IRTemplatePart[]): TemplateAttr {
    return { kind: 'template', parts }
  },
  spread(expr: string, templateExpr?: string, slotId?: string): SpreadAttr {
    return {
      kind: 'spread',
      expr,
      ...(templateExpr !== undefined && { templateExpr }),
      ...(slotId !== undefined && { slotId }),
    }
  },
  jsxChildren(children: IRNode[]): JsxChildrenAttr {
    return { kind: 'jsx-children', children }
  },
} as const

/**
 * Attribute metadata shared by `IRAttribute` / `IRProp` and the emit-time
 * collection types (`ReactiveAttribute`, `ReactiveChildProp`,
 * `LoopChildReactiveAttr`, `ConditionalBranchReactiveAttr`,
 * `ArmReactiveAttr`). Adding a field here propagates it through the entire
 * pipeline.
 *
 * Note: on `IRAttribute` / `IRProp` the `presenceOrUndefined` flag is
 * never populated directly — the canonical location is
 * `ExpressionAttr.presenceOrUndefined` on the `value` field. The field
 * is retained on `AttrMeta` so the emit-time accumulators can carry it
 * forward through their pipeline without inventing a parallel type.
 */
export interface AttrMeta {
  /** True when the producer peeled an `expr || undefined` boolean-presence
   *  pattern. Emit-time accumulators read this; on `IRAttribute` / `IRProp`
   *  consult `value.kind === 'expression' && value.presenceOrUndefined`. */
  presenceOrUndefined?: boolean
  /**
   * Pre-computed free identifiers referenced by the attribute's expression
   * (#1267). Populated during IR build by walking the originating AST node.
   * Optional so downstream IR consumers (adapters) remain compatible.
   */
  freeIdentifiers?: ReadonlySet<string>
  /**
   * A client write of this attribute is skipped when the element already holds
   * the value, because assigning it loads the resource again (#4209). Set in
   * Phase 1 only where the element is shown to have no load/error listener that
   * would depend on the reload.
   */
  skipSameValueWrite?: boolean
}

/**
 * Whether the element's own JSX may be waiting for a load: a load/error handler,
 * or a `ref` that can attach one. Such an element is always written (#4209).
 */
export function mayAwaitLoad(events: readonly { name: string }[], ref: unknown): boolean {
  return ref !== null || events.some(e => /^(load|error)(capture)?$/i.test(e.name))
}

/**
 * Copy all AttrMeta fields from a source object.
 * Use this at every propagation point so new fields are automatically included.
 */
export function pickAttrMeta(src: AttrMeta): AttrMeta {
  return {
    ...(src.presenceOrUndefined !== undefined && { presenceOrUndefined: src.presenceOrUndefined }),
    ...(src.freeIdentifiers !== undefined && { freeIdentifiers: src.freeIdentifiers }),
    ...(src.skipSameValueWrite !== undefined && { skipSameValueWrite: src.skipSameValueWrite }),
  }
}

/**
 * Pull the `AttrMeta` slice from an `IRAttribute` / `IRProp`. Unlike
 * `pickAttrMeta`, which reads from a parent extending `AttrMeta`, this
 * helper resolves `presenceOrUndefined` from the underlying `AttrValue`
 * variant (only `ExpressionAttr` carries it).
 */
export function pickAttrMetaFromIR(
  src: { value: AttrValue } & Pick<AttrMeta, 'freeIdentifiers' | 'skipSameValueWrite'>,
): AttrMeta {
  const presenceOrUndefined = src.value.kind === 'expression' ? src.value.presenceOrUndefined : undefined
  return {
    ...(presenceOrUndefined !== undefined && { presenceOrUndefined }),
    ...(src.freeIdentifiers !== undefined && { freeIdentifiers: src.freeIdentifiers }),
    ...(src.skipSameValueWrite !== undefined && { skipSameValueWrite: src.skipSameValueWrite }),
  }
}

export interface IRAttribute extends AttrMeta {
  name: string
  value: AttrValue
  loc: SourceLocation
  /** When true, attr expression calls signal getters or memos (computed from AST). (#940 DRY consolidation) */
  callsReactiveGetters?: boolean
  /** When true, attr expression contains any `identifier()` pattern (computed from AST). (#940 DRY consolidation) */
  hasFunctionCalls?: boolean
  /**
   * Set when the JSX initializer carries a leading `/* @client *\/`
   * comment. `html-template.ts`'s template generators omit the
   * attribute from the SSR output; `collect-elements.ts` pushes the
   * value into `reactiveAttrs` (top-level, conditional-branch, and
   * loop-child paths) so a `createEffect` binding applies it at
   * hydrate. Mirrors the existing JSX-child `clientOnly` semantic —
   * same opt-out, applied to element-attribute position.
   */
  clientOnly?: boolean
  /**
   * Set with `clientOnly` when the compiler itself deferred the attribute:
   * the form-control lowering moves a `<textarea>` / `<select>` `value`
   * into SSR content and leaves the attribute to the client. The author
   * wrote no `/* @client *\/`, so a check that refuses the marker (BF006)
   * skips it.
   */
  formValueLowered?: true
  /**
   * Set when this attribute entry was produced by statically expanding a
   * closed-type `{...rest}` spread onto one of its known keys
   * (`expandSpreadAttribute`'s per-key branch, jsx-to-ir.ts) — #3057. The
   * expanded value (`<restName>.<key>`) reads the destructured rest
   * OBJECT, a one-time snapshot built at component-init time, so Phase 2's
   * string-level reactivity heuristics (`needsEffectWrapper`) never
   * recognize it as reading a live prop the way a bare destructured
   * parameter does — `rest` isn't itself a tracked prop name, and neither
   * is the expanded key. Without this flag the attribute is silently
   * treated as static: it renders once from SSR/the initial client
   * construction and never updates again, even though the value the child
   * forwards is exactly as live as any other prop.
   *
   * `collectElements` reads this to unconditionally push the attribute
   * into `ctx.reactiveAttrs`, rewriting its expression onto a live
   * `_p.<key>` read instead of the snapshot `<restName>.<key>` — the same
   * write shape `emitAttrUpdate` already produces for a developer-authored
   * reactive attribute, so a forwarded rest key updates reactively end to
   * end (undefined → present, present → absent → present again) exactly
   * like SSR / hydrated / csr-mount agree it should.
   */
  restExpandedKey?: boolean
  /**
   * With `restExpandedKey`: the value an earlier attribute gave the same key
   * (`<p title="fixed" {...rest}>`), which the key keeps when the caller
   * omits it (#3851, `closedRestFallbacks` in jsx-to-ir.ts). Client-template
   * source text (destructured props spelled `_p.xxx`), so `collectElements`
   * binds `_p.<key> ?? (restFallback)` instead of a bare `_p.<key>` that
   * would remove the attribute SSR rendered.
   */
  restFallback?: JsSourceText
  /**
   * With `restFallback`: the rest key's own read (`rest.title`). Marks the
   * expanded key a later open spread's guard covers
   * (`markAttrsOverridableBySpread`): a later bag that writes the attribute
   * replaces both the rest's value and the fallback.
   */
  restRead?: JsSourceText
  /**
   * Set on a literal or bare boolean attribute that a later open spread
   * (`<p title="a" {...rest}>`) may carry the same key of. JS lets the later
   * write win, so the attribute renders once, from the spread. The spread's
   * keys are only known at render time, so a template adapter cannot drop the
   * attribute ahead of time; it renders THIS value in its place: the
   * attribute's own value when every such spread lacks the key
   * (`rest.title == null ? "a" : undefined`), no attribute otherwise, and the
   * spread supplies it. {@link renderElementAttributes} is the one place that
   * reads it. JS-runtime consumers (Hono, the client JS) keep `value`, whose
   * JSX attribute order already gives the spread the last word for a key
   * spelled the same; `spreadAliasOverriders` covers the other spellings.
   *
   * A key the bag holds with an explicit `null` / `undefined` reads as absent,
   * as everywhere a template tests whether a spread carries a key
   * (the rule `restKeyWithFallback` in jsx-to-ir.ts states): the attribute renders where JS
   * omits it.
   */
  spreadOverridable?: ExpressionAttr
  /**
   * The part of the `spreadOverridable` decision a JSX runtime cannot make
   * by itself: each later open spread whose bag may write this attribute
   * under a key other than the one the runtime writes it under
   * (`jsxAttrKey`), with those keys. `tabIndex` and `tabindex` are two keys
   * of the props object but one attribute to a browser
   * (`foldAttrName`), as `htmlFor` and `for` are where the reference
   * renames the bag key, so the runtime renders both and the browser keeps
   * the literal. A JSX-runtime adapter renders the literal only when every
   * listed bag lacks every listed key. Absent when no spread may.
   */
  spreadAliasOverriders?: SpreadAliasOverrider[]
  /**
   * The twin of `spreadAliasOverriders` for an attribute written AFTER an
   * open spread (`<label {...rest} htmlFor="y">`): the bag keys an earlier
   * spread may write this attribute under other than the key a JSX runtime
   * writes it under (`jsxAttrKey`), such as `htmlFor` for `for`. JS keeps
   * the last write, so the attribute renders once, with this value; a
   * JSX-runtime adapter clears those keys after writing it, so its props
   * object does not render the bag's value beside it. Absent when no
   * earlier spread may.
   */
  spreadAliasShadows?: readonly string[]
}

/** One open spread of {@link IRAttribute.spreadAliasOverriders}. */
export interface SpreadAliasOverrider {
  /** The spread's bag, as the spread attribute's `expr` reads it. */
  bag: JsSourceText
  /** The bag keys that write the attribute under another key than the JSX runtime's own. */
  keys: readonly string[]
}

export interface IREvent {
  name: string // 'click', 'input', 'keydown'
  originalAttr?: string // Original JSX attribute name: 'onClick', 'onKeyDown'
  /**
   * JS expression: '() => setCount(n => n + 1)'. Always a single expression
   * (a comma sequence arrives parenthesized), passed verbatim as the
   * listener argument.
   */
  handler: JsSourceText
  loc: SourceLocation
}

export interface IRProp extends AttrMeta {
  name: string
  value: AttrValue
  loc: SourceLocation
  /** When true, prop expression calls signal getters or memos (computed from AST). (#942 DRY consolidation) */
  callsReactiveGetters?: boolean
  /** When true, prop expression contains any `identifier()` pattern (computed from AST). (#942 DRY consolidation) */
  hasFunctionCalls?: boolean
  /**
   * Set when the JSX initializer carries a leading `/* @client *\/`
   * comment. `html-template.ts`'s template generators omit the prop
   * from the `renderChild` arguments in the SSR output;
   * `initChild`'s `propsExpr` getters (built in `collect-elements.ts`)
   * still evaluate in init scope, so the value reaches the child
   * component once init runs. Mirrors the JSX-child / element-
   * attribute `clientOnly` semantic.
   */
  clientOnly?: boolean
  /** A bare, non-literal local const whose value this child call cannot read during SSR. */
  unreadInTemplate?: boolean
  /**
   * Set when the value is a bare read of one of the component's own props
   * (`sidebar={sidebar}`, `header={props.header}`): the caller key of that
   * prop (`'children'`, `'sidebar'`), as `IRExpression.slotRead` decides it.
   * The component forwards that slot's content to the callee's prop, so the
   * content lands where the callee renders that prop.
   */
  forwardsSlot?: string
}

// =============================================================================
// Metadata
// =============================================================================

/** How a signal's initial value reads a prop (`SignalInfo.propSeed`). */
export interface SignalPropSeed {
  /** The prop read: the first property after the props object, or the destructured binding. */
  propName: string
  via: 'member' | 'binding'
  /** True when the read goes past the prop (`props.row.count`, `props.items[0]`). */
  nested: boolean
  /** Whether `propName` is one of the component's declared props (`propsParams`). */
  declared: boolean
  fallback: { op: '??' | '||'; expr: ParsedExpr } | null
}

export interface SignalInfo {
  getter: string
  setter: string | null
  initialValue: JsSourceText
  /**
   * `initialValue` parsed into a structured tree (Roadmap A). Attached
   * best-effort by the analyzer so adapters can lower a literal initial value
   * (e.g. `useState(['a', 'b'])`) from structure instead of re-parsing the
   * string with `ts.createSourceFile`. Absent when the shape isn't supported;
   * consumers fall back to parsing `initialValue`.
   */
  parsed?: ParsedExpr
  /**
   * The parse of `initialValue` when `parsed` leaves it out and it is, at its
   * root, an operator no template lowers (`createSignal(typeof props.x)`, an
   * `unsupported` node with an `operator`). Read only by the server-read
   * refusal of such operators (`checkUnsupportedOperators`).
   */
  unparsedValue?: ParsedExpr
  /**
   * Set when `initialValue` is a read of one prop, bare or with a single
   * `??` / `||` fallback (`props.checked`, `checked ?? false`,
   * `props.value || ''`, `props.row.count`), recorded by the analyzer from
   * `parsed`. `via` is
   * how the prop is read: a member of the props object, or a binding a props
   * destructure introduced. The CSR init body asks this field, not the text,
   * whether the signal seeds from a prop and what default it keeps (#3508).
   */
  propSeed?: SignalPropSeed
  /** Initial value with TypeScript type annotations preserved, for .tsx output */
  typedInitialValue?: string
  /**
   * `initialValue` with bare destructured prop references rewritten to
   * `_p.<name>` (#2265), for the CSR `template:` arrow's module-scope
   * SSR-string fallback — mirrors the `templateExpr`/`templateArray`/
   * `templateCondition` fields on other IR positions. Destructured mode
   * only (`propsObjectName === null`); undefined when no rewrite was
   * needed (no destructured prop referenced) or the component is in
   * object-props mode (there, `rewritePropsObjectRef` handles `props.x` →
   * `_p.x` on the final joined/substituted string instead, since a bare
   * `props.x` textual match works without an AST-level pre-rewrite).
   */
  templateInitialValue?: string
  /**
   * True for the getter-elided declaration form `const [, setX] =
   * createSignal(...)`. `getter` then holds a synthesized internal name
   * (`__bfGet_<setter>`) that no expression ever references — it exists so
   * getter-keyed consumers (substitution env, SSR seeding) stay total.
   * Emit reproduces the source's `[, setter]` hole instead of introducing
   * the synthesized name into output.
   */
  getterElided?: boolean
  type: TypeInfo
  loc: SourceLocation
  /**
   * Free identifiers in `initialValue`, computed at analysis time. Drives
   * the CSR-substitution propagation in `ir-to-client-js` (#1277): when an
   * expression references `getter()` and the substitution expands it to
   * `(initialValue)`, the post-substitution free-id set must add these
   * names so the unsafe-name check stays exact instead of regex-scanning
   * the final string.
   */
  initialFreeIdentifiers?: ReadonlySet<string>
  /**
   * When set, this signal was declared inside an early-return `if`-block
   * and only the marked branch reaches its `createSignal(...)` call. Emit
   * picks the conditional shape:
   *
   *     let getter, setter
   *     if (<branchCondition>) [getter, setter] = createSignal(<initialValue>)
   *
   * Closures and event handlers hoisted to outer init scope close over the
   * `let` binding, so their references resolve regardless of branch. The
   * value is the raw JS condition text (already destructured-prop-aware
   * if applicable) — emitters substitute it verbatim. See #1414 cell #8.
   */
  branchCondition?: string
  /**
   * When true, declared at module level under a `/* @client *​/` directive.
   * The signal is emitted at module scope in the client bundle and skipped
   * in the SSR template. Component-body references are treated as implicit
   * `@client` expressions (placeholder at SSR, live read at hydrate).
   */
  isModule?: boolean
  /** When true, the declaration carries an `export` keyword. */
  isExported?: boolean
  /**
   * Request-scoped environment-signal key when this signal was produced by an
   * env-signal factory (`createSearchParams()` → `'search'`), rather than by
   * `createSignal`. Set structurally by the analyzer (#2057) — the getter is a
   * normal reactive getter (so it lands in the fold purity oracle for free, no
   * name allow-list), but its *value* is a request-scoped reader with methods
   * (`.get(key)`), which adapters lower to their per-request reader object
   * instead of a plain template field. This flag is how adapters recognise an
   * env signal from structure instead of matching the import name.
   */
  envReader?: string
  /**
   * For an env signal (`envReader` set), the exact callee text of its factory
   * call as written — `'createSearchParams'`, an alias (`'csp'` for
   * `import { createSearchParams as csp }`), or a namespace access
   * (`'bf.createSearchParams'`). Backends that re-emit the declaration (client
   * JS, JSX/Hono SSR) emit `<envFactory>()` so the call resolves to the binding
   * actually in scope, not a hardcoded canonical name (#2057).
   */
  envFactory?: string
  /**
   * Set when this signal is the value half of an async reactive factory
   * (`const [posts, action] = createQuery(fn, options)`, #3165) rather than
   * `createSignal`. The getter is a normal reactive getter (so it seeds,
   * substitutes and folds like any signal), and `initialValue` is the
   * `options.initial` expression — the literal `undefined` when the call has
   * no `initial`. `setter` is always `null`: the second tuple binding is
   * the factory's action, recorded here, never a setter.
   */
  factory?: SignalFactoryCall
  /**
   * How evaluating the initial value uses each name it mentions (`classifyValueUses`,
   * `value-uses.ts`): held, copied, read into a primitive, called, or only
   * captured by a function it creates. Unset when no AST was at hand: a
   * consumer then treats every mention as an opaque eager use.
   */
  valueUses?: Map<string, Set<ValueUse>>
}

/**
 * True for the value-elided form of an async reactive factory declaration
 * (`const [, save] = createMutation(...)`, #3245): `signal.getter` then
 * holds the synthesized internal name (`__bfGet_<action>`, see
 * `SignalInfo.getterElided`'s docstring) that nothing in the source ever
 * references. Every consumer that would otherwise re-emit or seed that name
 * into caller-facing output (an SSR getter stub, a props struct/constructor
 * field, an SSR-defaults manifest entry, an SSR seed-plan step) checks this
 * first and skips it — see `bf debug graph`'s `debug.ts` precedent (#3227)
 * this generalizes.
 *
 * A plain `createSignal` getter-elided form (`const [, setX] =
 * createSignal(0)`) is NOT covered by this predicate, even though
 * `analyzer.ts`'s synthesis and `SignalInfo.getterElided`'s own docstring
 * make clear its getter is *equally* synthesized and unreferenced — it
 * leaks `__bfGet_<setter>` through the exact same sites today. #3245 scoped
 * this fix to the `factory` case only; widening this predicate to plain
 * `getterElided` (dropping the `factory` restriction) would close that gap
 * too, but is left for a separate follow-up rather than folded in here.
 */
export function isElidedFactoryGetter(signal: Pick<SignalInfo, 'factory' | 'getterElided'>): boolean {
  return Boolean(signal.factory && signal.getterElided)
}

/**
 * Whether a props param binds the component's own `children` prop. Keyed by
 * the caller-facing key (`sourceName ?? name`), so a binding renamed in the
 * destructure (`{ children: kids }`) is the children prop exactly as
 * `{ children }` is (#3572). The one answer for every site that sets the
 * children prop apart from the data props: it is content the parent
 * renders, not a reactive value, a client-side prop read or hydration data.
 */
export function isChildrenPropParam(p: Pick<ParamInfo, 'name' | 'sourceName'>): boolean {
  return (p.sourceName ?? p.name) === 'children'
}

/**
 * The async reactive factory call a signal's value comes from (#3165). Every
 * backend that re-emits the declaration reads this instead of assuming
 * `createSignal`: client JS re-emits `<callee>(<argsText>)` (the request
 * function is never evaluated on the server), and SSR seeds the value from
 * `initialValue` like any other signal.
 */
export interface SignalFactoryCall {
  /** Which factory: `createQuery` (#3165) or `createMutation` (#3210). */
  kind: 'query' | 'mutation'
  /** The callee as written: `createQuery` / `createMutation`, an alias, or `bf.createQuery`. */
  callee: string
  /**
   * The call's argument list as JS (type annotations stripped), emitted
   * verbatim into the client `init` body, where the props-rewrite passes turn
   * prop reads into live `_p` reads like any effect body.
   */
  argsText: string
  /**
   * The request function alone (the first argument, type annotations
   * stripped) and its free identifiers — `''` / empty when the call has no
   * argument. Kept apart from `argsText` because only the request function is
   * tracked: `options` (`initial`, `ttl`, `invalidates`) is read once, at
   * creation, so a signal read there re-sends nothing (`bf debug graph`, #3167).
   */
  requestText: string
  requestFreeIdentifiers: ReadonlySet<string>
  /** The action binding (the second tuple element), or `null` when it isn't destructured. */
  action: string | null
}

export interface MemoInfo {
  name: string
  computation: JsSourceText
  /**
   * The expression the memo evaluates to, read from the callback node at
   * analysis time (#3510): the body of a zero-parameter arrow or `function`
   * expression (`() => e`, `() => { return e }`, `function () { return e }`),
   * or a call of the whole callback (`(() => { … })()`) for any other shape.
   * Type-stripped. Consumers substitute it for `memo()` instead of matching
   * `computation` against `() =>`. Unset only when `createMemo` has no
   * argument.
   */
  bodyExpr?: string
  /**
   * Set when `bodyExpr` is a call of the whole callback rather than the
   * expression the callback returns — a multi-statement body, or a callback
   * that is not a plain zero-parameter function.
   */
  bodyExprIsCall?: boolean
  /**
   * `bodyExpr` with bare destructured-prop refs rewritten to `_p.X` —
   * the memo twin of `SignalInfo.templateInitialValue` (#2265). Consumed by
   * `buildSignalMemoEnv` when the memo body is inlined into the module-scope
   * CSR `template:` arrow, which is not a closure over init's destructured
   * extractions (#2468). Only set for destructured-arg components that
   * actually reference a prop.
   */
  templateBodyExpr?: string
  /** Computation with TypeScript type annotations preserved, for .tsx output */
  typedComputation?: string
  /**
   * Structured parse of the memo's BODY as a single value expression, computed
   * once at analysis time. Lets adapters pattern-match the memo's shape on the
   * structured tree instead of re-parsing `computation` with their own AST walks
   * / regexes.
   *
   * Set for an expression-bodied arrow (`() => <body>`) whose body
   * `parseExpression` supports, AND — since #2040 — for a block-bodied memo
   * (`() => { … }`) whose statements `foldBlockToExpr` can normalize to one
   * expression (`let`-inline + value `if` / early `return` → ternary). A block
   * the fold refuses (imperative residue) or a shape `parseExpression` can't
   * represent leaves `parsed` undefined, so consumers must still fall back to
   * `parsedBlock` / `computation` when it's missing. NOTE: a present `parsed`
   * therefore no longer implies an expression-bodied arrow.
   */
  parsed?: ParsedExpr
  /**
   * The parse of the value the memo returns when `parsed` leaves it out: an
   * object-literal expression body (`() => ({ kind: typeof props.x })`), or
   * an operator no template lowers at the root of an expression body or of a
   * block body's single `return` (`() => { return typeof props.x }`). Read
   * only by the server-read refusal of such operators
   * (`checkUnsupportedOperators`); never lowered.
   */
  unparsedValue?: ParsedExpr
  /**
   * Whether the memo's effective body is a template literal (`() => `…`` or a
   * block body whose first `return` is one), classified once at analysis time
   * from the real arrow AST. Lets the Go adapter pick the `string` field type
   * without re-parsing `computation` with `ts.createSourceFile`. A template
   * literal — including a no-substitution `` `plain` `` — folds to a plain
   * string `ParsedExpr` literal, losing the backtick distinction, so this is a
   * dedicated flag rather than a `parsed.kind` check.
   */
  bodyIsTemplateLiteral?: boolean
  /**
   * A block-bodied memo's statements, parsed best-effort (tolerant: a statement
   * the parser can't represent is omitted). Lets the Go adapter pattern-match
   * block-body memo shapes — e.g. the `const k = getter(); if (!k) return CONST`
   * guard — on the structured statements instead of re-parsing `computation`
   * with `ts.createSourceFile`. Absent for expression-bodied memos (those carry
   * `parsed` instead) and when the arrow has no block body.
   */
  parsedBlock?: ParsedStatement[]
  /**
   * Whether {@link parsedBlock} represents EVERY statement of the block (true)
   * or the tolerant parser omitted at least one it couldn't represent (false).
   * A consumer that must reason about the whole block — e.g. one that bails on
   * any statement it doesn't recognise (the template-literal memo lowering) —
   * reads this and falls back when it's `false`, since omitted statements are
   * otherwise invisible. Consumers that scan for a recognised prefix and ignore
   * the rest (the guard-and-return-const lowering) can disregard it. Only set
   * when `parsedBlock` is.
   */
  parsedBlockComplete?: boolean
  type: TypeInfo
  deps: string[]
  loc: SourceLocation
  /**
   * Free identifiers in `computation`, computed at analysis time. Same role
   * as `SignalInfo.initialFreeIdentifiers` — feeds the CSR-substitution
   * propagation in `ir-to-client-js` (#1277).
   */
  computationFreeIdentifiers?: ReadonlySet<string>
  /**
   * The names evaluating the computation reads: `computationFreeIdentifiers`
   * less those read only inside a nested function it creates and never calls
   * (`extractEvaluatedFreeIdentifiers`). Read by the server-read refusal of an
   * operator no template lowers, for a memo with no tree to walk.
   */
  evaluatedFreeIdentifiers?: ReadonlySet<string>
  /** Same semantics as `SignalInfo.isModule`. */
  isModule?: boolean
  /** When true, the declaration carries an `export` keyword. */
  isExported?: boolean
  /**
   * How evaluating the computation uses each name it mentions (`classifyValueUses`,
   * `value-uses.ts`): held, copied, read into a primitive, called, or only
   * captured by a function it creates. Unset when no AST was at hand: a
   * consumer then treats every mention as an opaque eager use.
   */
  valueUses?: Map<string, Set<ValueUse>>
}

export interface EffectInfo {
  body: JsSourceText
  deps: string[]
  /**
   * When set, the effect was captured as `const <captureName> = createEffect(...)`
   * (Solid-style disposer capture). Emission wraps the canonical `createEffect`
   * call in a `const` binding so user code referencing the captured name keeps
   * working.
   */
  captureName?: string
  loc: SourceLocation
}

export interface OnMountInfo {
  body: JsSourceText
  loc: SourceLocation
}

/**
 * A bare imperative statement at the top level of a component body that is
 * not otherwise captured (i.e., not a signal/memo/constant declaration,
 * effect/onMount call, JSX return, or conditional return).
 *
 * Emitted verbatim inside the component's init function in source order,
 * after signal/memo/constant declarations so they can legally reference
 * component-scope names. Typical examples: a `typeof window !== 'undefined'`
 * guard that attaches a window event listener, a `console.log`, or a
 * `try/catch` around `localStorage.getItem`.
 */
export interface InitStatementInfo {
  /** Raw JS source of the statement (TypeScript types already stripped). */
  body: JsSourceText
  loc: SourceLocation
  /**
   * Free identifier references used by this statement. Used by the emitter
   * to decide which module-level declarations must be preserved (#933) and
   * to flag writes to undeclared globals.
   */
  freeIdentifiers?: Set<string>
  /**
   * Identifiers this statement assigns to (LHS of `=`, compound assignments,
   * `++`, `--`). A subset of `freeIdentifiers` that must resolve to an
   * actual declaration, otherwise ESM strict mode throws a ReferenceError
   * at runtime.
   */
  assignedIdentifiers?: Set<string>
  /**
   * Identifiers mutated IN PLACE by this statement — a property/element
   * write (`config[k] = …`), a known mutating method call
   * (`items.push(...)`), or `Object.assign(target, …)` — as opposed to
   * `assignedIdentifiers`, which tracks reassignment of the binding
   * itself. Read by `markMutatedConstants` (analyzer.ts) to flag the
   * matching `ConstantInfo.mutatedAfterDeclaration` (#2910): a `const`
   * whose value is later mutated this way can no longer be treated as
   * equal to its declaration-time initializer text.
   */
  mutatedIdentifiers?: Set<string>
  /**
   * For each of `mutatedIdentifiers`, the members directly under it the
   * statement writes when every write names one (`props.items.push('z')`
   * and `props.items = []` both write `items`), or `null` for a write to
   * the binding as a whole or to a member no name stands for
   * (`root.push(x)`, `root[k] = v`, `Object.assign(root, …)`). A reader of
   * another member does not observe the write (`checkStatementWrites`).
   */
  mutatedMembers?: Map<string, Set<string> | null>
  /**
   * Those of `mutatedIdentifiers` for which the object the statement changes
   * is not the binding's own value but one it holds (`root.a.b = v`,
   * `root.items.push(x)`). A shallow copy of the binding made before the
   * statement shares that object, so it observes the write
   * (`checkStatementWrites`).
   */
  deeplyMutatedIdentifiers?: Set<string>
  /**
   * When true, the emitted statement must be prefixed with `;` to defeat
   * ASI fusion with the previous line. Tracked in IR rather than recovered
   * by emit-time text inspection — losing this is the failure mode behind
   * the leading-`;` ASI hazards documented in #1138.
   */
  needsLeadingSemi?: boolean
  /** Staged-IR origin info (#1138). */
  origin?: OriginInfo
}

export interface ImportInfo {
  source: string
  specifiers: ImportSpecifier[]
  isTypeOnly: boolean
  loc: SourceLocation
}

/** Module-level `export { A, B as C } [from './path']` specifier block. */
export interface NamedExportInfo {
  /** When non-null, this is `export { ... } from 'source'`. */
  source: string | null
  specifiers: NamedExportSpecifier[]
  isTypeOnly: boolean
}

export interface NamedExportSpecifier {
  /** Local binding being exported (or imported binding for `export ... from`). */
  name: string
  /** External alias if `export { name as alias }`, else null. */
  alias: string | null
  /** True for `export { type X }` per-specifier type-only. */
  isTypeOnly: boolean
}

/** One identifier occurrence in a factory body that call-site inlining may
 *  rename (#2341 BUG-1). Offsets are relative to ReactiveFactoryInfo.bodySource. */
export interface FactoryRenameSite {
  name: string
  start: number
  end: number
  /** 'shorthand' = the identifier is simultaneously a property key and a
   *  value/binding reference ({ name } literal, or { name } object-pattern
   *  element). Renaming it must EXPAND to `name: <replacement>` to preserve
   *  the key. 'plain' = ordinary reference or declaration name. */
  form: 'plain' | 'shorthand'
}

/**
 * Reactive factory helper metadata (#931). Collected when a same-file
 * function matches the factory shape: exactly one top-level `return` whose
 * argument is an array literal of identifiers, and at least one reactive
 * primitive call (`createSignal`, `createMemo`, `createEffect`, etc.) in
 * the body.
 *
 * When a component calls the factory in a tuple-destructure context, the
 * body is inlined at the call site so downstream signal/memo collection
 * sees an ordinary `createSignal(...)` declaration.
 */
export interface ReactiveFactoryInfo {
  /** Parameter names, in declaration order. */
  params: string[]
  /**
   * Raw JS source of the factory body block *without braces* and with the
   * return tuple removed. Identifiers are renamed at the call site.
   */
  bodySource: string
  /** Ordered return binding names (tuple elements or object shorthand property names). */
  returnTupleIdentifiers: string[]
  /** Return shape: `[a, b] as const` (tuple) or `{ a, b }` shorthand object (#2325). */
  returnKind: 'tuple' | 'object'
  /**
   * Names declared anywhere in the factory body (local bindings). Used by
   * the call-site inliner to apply unique-suffix renaming and keep
   * identifiers hygienic across repeat calls of the same factory.
   */
  localBindings: string[]
  loc: SourceLocation
  /**
   * Absolute path of the defining file when the factory was resolved from a
   * relative import (#2325). Undefined for same-file factories. Diagnostic
   * detail only — name-collision precedence is enforced at merge time
   * (local factories win), not by consulting this field.
   */
  sourceFilePath?: string
  /**
   * Imports to re-provision into the component file when this cross-file
   * factory is inlined (#2332). Absent/empty for same-file factories and
   * for factories whose body references no helper-file import. Entries
   * already satisfied by an identical top-level import in the component
   * file are dropped at prescan time.
   */
  requiredImports?: RequiredFactoryImport[]
  /**
   * Identifier occurrences within `bodySource` that call-site inlining may
   * rename (#2341 BUG-1) — collected by the same AST walk that produces
   * `bodySource`, so offsets stay in lockstep with the serialized text.
   * Same-file and cross-file factories both get this (both flow through
   * `detectReactiveFactory`).
   */
  renameSites: FactoryRenameSite[]
}

/**
 * An import the helper file holds that an inlined factory body references
 * (#2332, type-only refs added #2350). Not a BF112 capture: the component
 * file can import the same binding itself. Collected at prescan with the
 * specifier ALREADY rewritten relative to the component file (or unchanged
 * for bare/npm specifiers); the source rewriter injects one deduped import
 * statement per (specifier, isTypeOnly) pair.
 */
export interface RequiredFactoryImport {
  /** Local binding name as referenced inside the factory body. */
  localName: string
  /** Name exported by the target module (`import { exportedName as localName }`). */
  exportedName: string
  /** Component-file-relative specifier (`../lib/mathmod`), or the unchanged bare specifier. */
  specifier: string
  /** True when the factory body only ever references this in type position —
   *  re-provisioned as `import type { ... }` instead of a value import. */
  isTypeOnly?: boolean
}

/**
 * A helper that was recognized as a would-be reactive factory but declined
 * for inlining (#2325). Recorded so validateReactiveFactoryCalls can emit
 * the specific diagnostic (BF111 rename / BF112 module-scope capture /
 * BF113 re-provisioned-import name collision) at the call site instead of
 * the generic BF110.
 */
export interface DeclinedReactiveFactory {
  code: 'BF111' | 'BF112' | 'BF113' | 'BF114'
  /** Detail spliced into the call-site message (e.g. offending identifier list). */
  detail: string
  /** Definition site (in the helper file for cross-file declines). */
  loc: SourceLocation
}

export interface ImportSpecifier {
  name: string
  alias: string | null
  isDefault: boolean
  isNamespace: boolean
  /**
   * Per-specifier type-only import (`import { type Foo } from '...'`). Distinct
   * from `ImportInfo.isTypeOnly` (the whole `import type { ... }` statement).
   * A type-only specifier introduces no runtime/value binding, so consumers
   * enforcing a value import (e.g. the `<Async>`/`<Region>` built-ins, #1915)
   * must ignore it. Absent/false for value specifiers and for default /
   * namespace imports (which cannot be per-specifier type-only).
   */
  isTypeOnly?: boolean
}

/**
 * What one IR source text reads, recorded in Phase 1 from the AST it was
 * printed from (`source-facts.ts`).
 */
export interface SourceFacts {
  /** Identifiers the text reads from an enclosing scope (parameters, member names and keys excluded). */
  free: string[]
  /** Every `object.name` read whose object is an identifier, as `[object, name]`. */
  members: Array<[string, string]>
}

export interface FunctionInfo {
  name: string
  params: ParamInfo[]
  body: JsSourceText
  /** Body with TypeScript type annotations preserved, for .tsx output */
  typedBody?: string
  /**
   * Parameter list source text WITH type annotations, defaults, and rest
   * markers — i.e., everything between the function's `(…)` exactly as the
   * user wrote it. Preserved for `.tsx` emit so type predicates like
   * `function isValidElement(element: unknown): element is {…}` keep their
   * parameter annotations (a predicate requires its parameter to have a
   * type, otherwise tsc raises TS7006). The reconstructed
   * `formatParamWithType(params)` form strips explicit `:unknown` (because
   * it cannot distinguish it from "no annotation" — both surface as
   * `kind: 'unknown', raw: 'unknown'` in `ParamInfo`).
   */
  typedParams?: string
  /**
   * Return-type annotation source text (the JS source between `)` and `{`,
   * minus the leading `:` and surrounding whitespace). Preserved so the
   * emit can re-attach predicates like `: element is { tag: unknown; … }`.
   * The existing `returnType` field is structured for analysis; this is
   * the verbatim source for emit.
   */
  typedReturnType?: string
  returnType: TypeInfo | null
  containsJsx: boolean
  isExported?: boolean
  /** When true, the source `function` declaration carries the `async` modifier (#1130). */
  isAsync?: boolean
  /** When true, the source declaration is a generator (`function*`). */
  isGenerator?: boolean
  /**
   * Original source declaration form. Lets emit decide whether to keep
   * `function f() {}` or rewrite to `const f = () => {}` without losing
   * modifiers in the process (#1130 was the symptom of recovering this
   * from text after the rewrite). Optional during the staged-IR
   * migration; legacy emit paths default to inferring from `body`.
   */
  declarationKind?: 'function' | 'arrow' | 'function-expression'
  /**
   * Free identifiers of the function (parameters excluded), computed from the
   * AST: what its body reads when it is called.
   */
  freeIdentifiers?: ReadonlySet<string>
  /**
   * The names the function body assigns (`=`, compound assignment, `++` / `--`),
   * a subset of `freeIdentifiers`. Read for a module function that writes a
   * module `let` (`moduleScopeView`).
   */
  assignedIdentifiers?: ReadonlySet<string>
  /** When true, declared at module level (outside the component function). */
  isModule?: boolean
  /**
   * When true, the declaration sits inside the component function's body. A
   * `function` declaration there is collected with `isModule` set too (the
   * module walk is the one that reaches it, and client-JS scope placement
   * demotes it later), so this is what says where its body's names resolve.
   */
  inComponentBody?: boolean
  /**
   * What a call with no arguments returns, for a function that takes no
   * parameters and whose body is a single `return <expr>`: the returned
   * expression's tree. A template inlines such a call (`value()` → `1`)
   * where it reads the function (`localCallBodies`).
   */
  returnParsed?: ParsedExpr
  /** When true, this function returns JSX and is inlined at call sites (#569). */
  isJsxFunction?: boolean
  /**
   * When true, this is a module-level multi-return JSX helper reclassified
   * from the component path (#932). The body is preserved verbatim for the
   * SSR marked template but MUST be skipped from client-JS emission — the
   * body contains actual JSX syntax, not just JSX-like string literals.
   */
  isMultiReturnJsxHelper?: boolean
  loc: SourceLocation
}

/** A method shorthand or getter of an object literal ({@link ConstantInfo.objectAccessors}). */
export interface ObjectAccessor {
  name: string
  kind: 'method' | 'getter'
  /** The returned expression, when the body is a single `return <expr>`. */
  returns?: ParsedExpr
}

export interface ConstantInfo {
  name: string
  value?: JsSourceText
  /**
   * `value` parsed into a structured tree (Roadmap A). Attached best-effort by
   * the analyzer (parsed from the parenthesised value so a bare object literal
   * — which TS reads as a block at statement position — resolves to an
   * `object-literal` rather than failing). Lets adapters lower a constant value
   * (e.g. a module-scope record's `{ … }`) from structure instead of
   * re-parsing the string with `ts.createSourceFile`. Absent when the constant
   * has no `value` string (e.g. an inlined-JSX const) or when the analyzer
   * couldn't structure it (best-effort — consumers fall back to the string).
   */
  parsed?: ParsedExpr
  /** A literal or refusal for an initializer that needs static render evaluation. */
  renderValue?: ParsedExpr
  /** Value with TypeScript type annotations preserved, for .tsx output */
  typedValue?: string
  /**
   * The declaration's explicit type annotation, verbatim from source
   * (`node.type.getText()`), when the author wrote one. Distinct from
   * `type`, which is also populated by inference from the initializer —
   * emitters must only print THIS field, never an inferred type, onto a
   * declaration (#2589).
   */
  typeAnnotation?: string
  valueBranches?: string[]
  declarationKind: 'const' | 'let' | 'using' | 'await using'
  /**
   * The method shorthands and getters of a component-scope const whose
   * initializer is an object literal, which {@link ConstantInfo.parsed} does
   * not carry. A read of one runs a body no template has. Computed from the
   * AST (`objectAccessors`, `analyzer.ts`); unset when there are none.
   */
  objectAccessors?: ObjectAccessor[]
  isExported?: boolean
  /** When true, declared at module level (outside the component function). */
  isModule?: boolean
  type: TypeInfo | null
  loc: SourceLocation
  /** Pre-computed free identifier references in the value expression (computed at analysis time). */
  freeIdentifiers?: Set<string>
  /**
   * How evaluating the initializer uses each name it mentions (`classifyValueUses`,
   * `value-uses.ts`): held, copied, read into a primitive, called, or only
   * captured by a function it creates. Unset when no AST was at hand: a
   * consumer then treats every mention as an opaque eager use.
   */
  valueUses?: Map<string, Set<ValueUse>>
  /** When true, the initializer is JSX that is inlined into the IR tree at usage sites (#547). */
  isJsx?: boolean
  /** When true, the initializer is a JSX-returning function inlined at call sites (#569). */
  isJsxFunction?: boolean
  /** When true, the initializer contains an arrow function or function expression (computed from AST). */
  containsArrow?: boolean
  /**
   * When true, the initializer's own expression (parentheses and type wrappers
   * removed) is a binary, conditional, arrow or `yield` expression, so it must
   * be parenthesised as the operand of `??` (`var X = X ?? <value>`).
   */
  needsOperandGrouping?: boolean
  /**
   * Set when this const is a binding of a body destructure of the props
   * object (`const { label = 'Default' } = props`), recorded by the analyzer
   * from the binding pattern itself. `sourceKey` is the prop it reads (the
   * property key, which differs from `name` for a renamed binding). Its
   * `value` text (`props.label ?? 'Default'`) is the same as a hand-written
   * `const label = props.label ?? 'Default'`, so consumers ask this field,
   * not the text, whether the const IS the prop (#3501).
   */
  propsDestructure?: { sourceKey: string }
  /**
   * When true, the initializer IS an arrow function or function expression
   * (`const status = () => …`), so reading the constant yields a function and
   * only calling it evaluates the body. Computed from the AST.
   */
  isFunctionValue?: boolean
  /**
   * When true, evaluating the recorded initializer calls a function literal
   * where it stands, at any depth (`(() => { return x })()`, `((a) => …)(v)`,
   * `c ? (() => 1)() : 2`), which the analyzer could not record as the body
   * it returns (`repeatableAppliedArrowValue`). No template evaluates the
   * call. Computed from the AST (`callsFunctionLiteralInPlace`).
   */
  callsFunctionLiteral?: boolean
  /**
   * When true, a same-scope statement (a `for`/`while` body, or any other
   * imperative statement) mutates this binding's value AFTER its
   * declaration — in place (`config[k] = …`, `items.push(...)`) or by
   * reassigning the binding itself (`let`, later `x = …`) — so `value`
   * (the declaration's initializer text) no longer reflects what the
   * binding actually holds by the time the rest of the component runs
   * (#2910). Set by `markMutatedConstants` (analyzer.ts) from
   * `InitStatementInfo.mutatedIdentifiers`/`assignedIdentifiers`, and for
   * a binding a markup expression writes during render (`{++nextId}`, a
   * `.map()` callback that increments a counter) — not an event handler,
   * which runs after render.
   *
   * Every consumer that would otherwise re-inline `value` verbatim in
   * place of a bare reference to `name` — `expandDynamicPropValue`,
   * `expandConstantForReactivity`, CSR template inlining
   * (`compute-inlinability.ts`), and `hasInitScopeOnlyConstant` — must
   * check this first and fall back to a live reference to the binding
   * instead. Skipping this check re-embeds a snapshot of the value from
   * BEFORE the mutation ran, silently dropping everything the mutation
   * was supposed to do.
   */
  mutatedAfterDeclaration?: boolean
  /**
   * When true, the initializer creates a new value each time it is evaluated
   * (an object or array literal, `new X()`, a call, a function expression)
   * and reads nothing reactive (no signal, memo, prop or `Reactive<T>`
   * brand), so every read must see the one value the declaration created. A
   * read site references the binding; it never re-evaluates the initializer
   * in its place, which would hand each read a different object (#3868).
   * Set by `markIdentityBoundConstants` (`const-identity.ts`). Consumed by
   * `expandDynamicPropValue`, which builds a child component's prop getters.
   */
  identityBound?: boolean
  /**
   * When true, two evaluations of the initializer can give different values:
   * it evaluates an allocating expression somewhere (an object or array
   * literal, `new X()`, a call, a function expression; `initializerMayDiffer`),
   * whatever it reads. Evaluating it twice gives two objects (`{ k: 'v' }`,
   * `mk()`), or two samples (`'x' + Math.random()`). Set by
   * `recordIdentityCandidate` (`const-identity.ts`). The CSR template binds
   * such a const once per template evaluation instead of splicing the
   * initializer at each read (#4021); unlike `identityBound` it ignores
   * reactive reads, because one template evaluation reads each signal, memo
   * and prop at one value anyway.
   */
  freshPerEvaluation?: boolean
  /**
   * When true, this module-level const is shadowed inside the component: a
   * destructured prop, the props object, or a component-scope const,
   * function, signal or memo binds the same name, so a read of the name in
   * the component is that binding, never this const. Set by
   * `buildMetadata`; a compile-time lookup of a module const's value must
   * check it before resolving a read.
   */
  shadowedInComponent?: boolean
  /**
   * Set when the component writes the binding anywhere in its body, event
   * handlers and other callbacks included — the same fact
   * `ParamInfo.reassigned` records for a destructured prop, from the same
   * pass (`markWrittenBindings`, analyzer.ts). Explicitly false for a
   * component-local let with no assignments left after source folding (and
   * no writes through the value of an aggregate let). A written binding fails
   * `keepsDeclaredValue` (props-binding.ts), the one rule for whether a
   * binding may be read as the prop it was destructured from.
   */
  reassigned?: boolean
  /** Whether a module let is reassigned or its literal aggregate is written anywhere, including deferred callbacks. */
  moduleReassigned?: boolean
  /** Preserve declaration-level refusals for bindings assigned by module control-flow statements. */
  moduleReassignedInControlFlow?: true
  /** The kind of system construct, if the initializer is createContext() or new WeakMap(). */
  systemConstructKind?: 'createContext' | 'weakMap'
  /** Value with destructured prop refs rewritten to _p.propName, for template inlining. */
  templateValue?: string
  /**
   * Staged-IR origin info (#1138). For locals declared in a component
   * body, `origin.scope` is `init` (or `sub-init` for nested-arrow
   * declarations). For module-level constants, `origin.scope` is
   * `module`. Optional during the staged-IR migration.
   */
  origin?: OriginInfo
}

export interface TypeDefinition {
  kind: 'interface' | 'type'
  name: string
  definition: string // Original TypeScript definition
  /** Declared type of an alias without its own object members. */
  aliasType?: TypeInfo
  hasCallSignatures?: true
  generic?: true
  /**
   * Structured fields for object/interface shapes, so adapters can consume the
   * field set (names + types) without re-parsing `definition`. Absent for
   * type aliases that aren't object types (e.g. string-literal unions).
   */
  properties?: PropertyInfo[]
  /**
   * The types this definition inherits members from: the `extends` list of
   * an interface (`interface Props extends Base`), or the constituents of an
   * intersection alias (`type Props = Base & { label: string }`), in source
   * order. A named constituent is `{ kind: 'interface', raw }` (resolve it
   * through `typeDefinitions`); an inline literal is `{ kind: 'object' }`
   * carrying its own `properties`. `properties` stays the type's OWN members
   * only, so consumers that emit one field per declared member are
   * unaffected; type-evidence consumers walk `inherits` through
   * `derefNamedType`. Absent when the definition inherits nothing.
   */
  inherits?: TypeInfo[]
  /**
   * How `inherits` combines with `properties`: `'extends'` (an interface's
   * `extends` list: an own member overrides a base member of the same name)
   * or `'intersection'` (an alias `A & B`: a member's type is the
   * intersection of the constituents' member types, independent of order).
   * Present exactly when `inherits` is.
   */
  inheritance?: 'extends' | 'intersection'
  /**
   * The members of a type alias whose type is a string literal or a union of
   * string literals only (`type Mode = 'light' | 'dark'`, in any quoting or
   * layout). Absent for every other definition, a union mixing in a
   * non-string member included, so adapters need not re-read `definition`.
   */
  stringLiteralUnion?: string[]
  /**
   * Set when `properties` (with `inherits`) is not the definition's whole,
   * concrete key set: it declares a member other than a plain property (an
   * index signature, a method, a call or construct signature), or it has
   * type parameters, whose members' types depend on the arguments. Absent
   * otherwise.
   */
  openMembers?: true
  loc: SourceLocation
}

export interface DestructureDefaultWrite {
  name: string
  initializerName: string
  initializerUses: ReadonlyMap<string, ReadonlySet<ValueUse>>
  /** Source order of the local declarations emitted from a body pattern. */
  bodyBindings?: readonly string[]
  loc: SourceLocation
  /** Start of a body pattern whose split defaults can lose this binding's original value. */
  bodyPatternStart?: SourceLocation
}

export interface IRMetadata {
  componentName: string
  hasDefaultExport: boolean
  /** Whether this component has an `export` keyword in the source */
  isExported: boolean
  /** Whether this component is from a "use client" file */
  isClientComponent: boolean
  typeDefinitions: TypeDefinition[]
  propsType: TypeInfo | null
  /**
   * The component function's own generic type parameter list, verbatim
   * from source (each `node.getText()`, joined and wrapped in `<...>`),
   * e.g. `<NodeType extends NodeBase = NodeBase, EdgeType extends
   * EdgeBase = EdgeBase>`. `null` when the component isn't generic.
   *
   * A generic function component's props type (and often its body) keeps
   * referencing these names verbatim in emitted output (e.g. `props:
   * FlowComponentProps<NodeType, EdgeType>`, `createFlowStore<NodeType,
   * EdgeType>(props)`) — without the function's own declaration also
   * carrying the type parameters, those references are unresolved names
   * in the emitted `.tsx` (TS2304). Emitters that print a `function
   * <name>(...)` signature for the component must splice this verbatim
   * between the name and the parameter list. Optional (rather than
   * required) so the many hand-built `IRMetadata` test fixtures across
   * the suite don't need updating for a field that is `null` for the
   * overwhelming majority of (non-generic) components.
   */
  typeParameters?: string | null
  propsParams: ParamInfo[]
  /** Name of the props object parameter (e.g., 'props' in `function Component(props: Props)`) */
  propsObjectName: string | null
  /**
   * Whether the component reads its props object as a whole (`{...props}`,
   * `Object.keys(props)`, `props[key]`, passing `props` on), so a key its
   * props type does not declare can still reach the output. Undefined on
   * hand-built metadata, which reads as false.
   */
  propsObjectObservedWhole?: boolean
  restPropsName: string | null
  /** Keys statically expanded from rest props via type analysis (closed type only) */
  restPropsExpandedKeys: string[]
  /**
   * Set when `restPropsName` is bound by a component-body destructure of the
   * props object (`function C(props) { const { label, ...rest } = props }`)
   * rather than by the signature: the caller keys that destructure takes
   * before its rest element. A backend that runs the component body as JS
   * declares the binding from the props object without them. Absent (or
   * null) for a signature rest and on hand-built metadata.
   */
  restPropsOmittedKeys?: string[] | null
  signals: SignalInfo[]
  memos: MemoInfo[]
  effects: EffectInfo[]
  onMounts: OnMountInfo[]
  /**
   * Bare imperative statements at the top of the component body that are
   * not one of the recognized reactive primitives or a JSX return.
   * Emitted verbatim inside init() after signal/memo declarations (#930).
   */
  initStatements: InitStatementInfo[]
  /** Writes to earlier bindings that run when a destructured prop's default applies. */
  destructureDefaultWrites?: readonly DestructureDefaultWrite[]
  /** Module initialization writes kept in source order by JSX-runtime SSR. */
  moduleWriteStatements?: ModuleWriteStatement[]
  imports: ImportInfo[]
  /** Imports filtered for template use (client-side packages stripped).
   *  Computed by the compiler — adapters should use this instead of `imports`. */
  templateImports: ImportInfo[]
  /** Module-level `export { ... } [from '...']` specifier blocks. */
  namedExports: NamedExportInfo[]
  localFunctions: FunctionInfo[]
  localConstants: ConstantInfo[]
  /** Pre-computed client JS analysis for adapter use */
  clientAnalysis?: ClientAnalysis
  /**
   * Units the component opens and where it renders what it receives; set by
   * the scope-unit pass (`scope-units.ts`). Absent when the component opens
   * no unit and reads no slot.
   */
  scopeUnits?: IRScopeUnits
  /**
   * Relative import sources that resolve to a file exporting `@client`
   * signals/memos. Used by `collectExternalImports` to rewrite the
   * import path from `./state` → `./state.client.js` so the browser
   * resolves the compiled module rather than the source `.tsx`.
   */
  clientSignalImportSources?: Set<string>
  /**
   * Backend-neutral seed classification in declaration order, with the base
   * scope. `buildMetadata` attaches the plan, the compiler settles it on the
   * live render IR, and template adapters use it to choose what to emit.
   */
  ssrSeedPlan?: SsrSeedPlan
  /**
   * What each IR source text reads (free identifiers and member reads), keyed
   * by the text, recorded in Phase 1 for the client reference graph. A text
   * Phase 2 builds itself (a template, a rewritten handler) has no entry.
   */
  sourceFacts?: Record<string, SourceFacts>
  /**
   * The authored `__bf_` identifiers and legacy `_p` spelling
   * (`generatedPrefixSpellings`), sorted. Phase 2 picks fresh names outside
   * this set to keep source bindings from capturing generated reads.
   */
  generatedNameSpellings?: string[]
}

// =============================================================================
// Client Analysis (references graph + derived facts)
// =============================================================================

/**
 * Where a reference appears in the emitted client JS. The emitter's rule
 * set is expressed as graph queries parameterised by this tag, so the
 * "whack-a-mole" pattern — a new rule landing as a new `if` inside
 * `generate-init.ts` — is replaced by typed edge-context matching.
 *
 * See issue #1021 for the full rationale.
 */
export type ReferenceContext =
  /**
   * Reference appears in a declaration body that runs at `init()` time:
   * signal initial value, memo body, effect body, onMount body, constant
   * initializer, function body, or any reachable transitive reference
   * from these. Default context for declaration-to-declaration edges.
   */
  | 'init-body'
  /**
   * Reference is a function name used as an event handler on a DOM
   * element (e.g. `onClick={handleAdd}`). Distinct tag so the emitter
   * can treat handler references separately from body references
   * (e.g. the handler itself is always reachable; its body is a
   * descendant init-body edge).
   */
  | 'event-handler'
  /**
   * Reference appears in a string the SSR / CSR template closure reads:
   * loop template HTML, conditional branch HTML, dynamic-text
   * expression, reactive-attribute expression, reactive prop binding.
   * These references survive into the template and therefore need
   * their referents at module scope (or safely inlined).
   */
  | 'template-closure'
  /**
   * Reference appears in a bare imperative top-of-component statement
   * (#930). Distinct from `init-body` because the statement may have
   * side effects on declarations (assignment-target edges) and because
   * `InitStatementInfo.freeIdentifiers` already isolates these from
   * ordinary declaration bodies.
   */
  | 'init-statement'
  /**
   * LHS of an assignment inside an init-statement (#933). A subset of
   * `init-statement` edges where the target must resolve to a real
   * declaration, otherwise ESM strict mode throws a ReferenceError.
   * Triggers module-scope routing for the target in Stage C.
   */
  | 'assignment-target'

/**
 * The declaration a reference edge originates from. `null` when the
 * edge is rooted at a structural position with no backing named
 * declaration (template closure, event handler body, effect body,
 * onMount body, init statement, provider setup, etc.).
 *
 * Only the four declaration kinds below are queryable by source —
 * those are the ones the sort / fixpoint / reachability queries need
 * to identify. Other structural positions share a single `null`
 * source because no query distinguishes them on read.
 */
export interface ReferenceSource {
  kind: 'constant' | 'function' | 'signal' | 'memo'
  name: string
}

export interface ReferenceEdge {
  from: ReferenceSource | null
  to: string
  context: ReferenceContext
}

/**
 * Name-level reference graph for a component. Populated once by the
 * analyzer; queried by the emitter. Replaces `collectUsedIdentifiers` /
 * `collectUsedFunctions` / `collectIdentifiersFromIRTree`, the function
 * fixpoint, and the duplicated prop-reachability loop in
 * `analyzeClientNeeds` — all of which are derivable from `edges`.
 *
 * See issue #1021 for the target shape.
 */
export interface ReferencesGraph {
  edges: ReferenceEdge[]
  /**
   * Names declared by this component — all constants, functions, signal
   * getters/setters, memos, props, and the props object (if present).
   * Edges with `to` outside this set are references to external names
   * (imports, builtins, loop params) and should not be followed during
   * reachability queries on declarations.
   */
  declaredNames: Set<string>
  /** Prop names (propsParams plus `propsObjectName` when present). */
  propNames: Set<string>
}

/**
 * Emission scope for a local declaration (constant / function). Stage C
 * of issue #1021 replaces the cascade of `if (c.systemConstructKind) ...`
 * / `if (c.isModule && assigned) ...` branches in `generate-init.ts`
 * with a single lookup keyed by this enum.
 *
 * - `module` — emitted at module level, OUTSIDE the init function.
 *   Required for `createContext()` / `new WeakMap()` (unique identity
 *   for cross-component sharing), for declarations that init-statements
 *   assign to (#933, ESM strict-mode ReferenceError avoidance), and for
 *   module-level functions whose bodies do NOT reference init-scope
 *   names.
 * - `init` — emitted INSIDE the init function body. This is the default
 *   for signals, memos, and any declaration that transitively reads
 *   reactive values or per-instance props.
 * - `skip` — not emitted at all. Covers JSX inlined at IR level (#547),
 *   JSX-returning helpers inlined at call sites (#569), multi-return
 *   JSX helpers preserved only for the SSR marked template (#932), and
 *   declarations that are simply unused by the emitted client JS.
 */
export type DeclarationScope = 'module' | 'init' | 'skip'

/**
 * How a prop identifier is accessed somewhere the emitter scans. Used
 * by `emitPropsExtraction` to pick the right default for the prop's
 * destructure: `.xxx` access needs `{}` (to avoid "cannot read
 *  properties of undefined"), `[…]` access likewise.
 */
export type PropAccessKind = 'property' | 'index'

export interface PropUsage {
  propName: string
  /** Every access kind observed across the sources the emitter scans. */
  accessKinds: ReadonlySet<PropAccessKind>
  /** True when the prop is consumed as a loop's array expression
   *  (`<loop>.array`). Triggers the `[]` default in the destructure. */
  usedAsLoopArray: boolean
}

export interface ClientAnalysis {
  needsInit: boolean
  /** Bindings available to init when a destructuring default writes a binding. */
  defaultWriteInit?: {
    order: string[]
    usedNames: ReadonlySet<string>
    declarations: ReadonlyMap<string, ClientInitDeclaration>
  }
  usedProps: string[]
  /**
   * Caller keys of a closed-type `...rest` (`restPropsExpandedKeys`) the
   * client reads as `_p.<key>`. They are not `propsParams`, so `usedProps`
   * never lists them, but the hydration payload must carry them (#3845).
   */
  usedRestKeys: string[]
  /**
   * The client reads one of the caller's prop bags whole (a spread whose
   * `SpreadAttr.callerBag` is set): every key the caller passed reaches the
   * client through `_p`, so the hydration payload carries the caller's whole
   * bag, not only the named props (#3845).
   */
  readsCallerBag: boolean
  /**
   * The subset of `usedProps` whose declared type is a function — the client
   * code CALLS these, so they cannot arrive as JSON. Keyed by caller-facing
   * name (the `bf-p` blob key), valued by the declared type's printable
   * text. See `computeLiveOnlyProps` (`ir-to-client-js/index.ts`).
   */
  liveOnlyProps: Record<string, string>
}

export interface ClientInitDeclaration {
  callable: boolean
  references: ReadonlySet<string>
  eagerReferences?: ReadonlySet<string>
}

// =============================================================================
// Component IR (Complete Output)
// =============================================================================

export interface ComponentIR {
  version: '0.1'
  metadata: IRMetadata
  root: IRNode
  errors: CompilerError[]
}

// =============================================================================
// Error Types
// =============================================================================

export type ErrorSeverity = 'error' | 'warning' | 'info'

export interface CompilerError {
  code: string // 'BF001', 'BF003', etc.
  severity: ErrorSeverity
  message: string
  loc: SourceLocation
  suggestion?: ErrorSuggestion
}

/**
 * The kind of escape available from a refusal — the way a user gets their
 * legitimate, in-subset JSX to compile on an adapter that cannot host it
 * (#2613).
 *
 * Lives here, next to `ErrorSuggestion`, because both halves of the
 * "loud-or-escapable" contract must speak the SAME enum: the diagnostic
 * CLAIMS kinds (`ErrorSuggestion.escape`) and a conformance fixture
 * DEMONSTRATES them (`JSXFixture.escapes`, which re-exports this type —
 * `@barefootjs/adapter-tests` depends on this package, not the reverse).
 * `escape-coverage.test.ts` then checks claims are a subset of what the
 * twins prove, which is only meaningful while the two share one union.
 */
export type EscapeKind = 'client-directive' | 'prop-precompute' | 'rewrite'

/**
 * What an escape costs at SSR. `'none'` — full server render, the result
 * is present in the server HTML. `'client-render'` — the region is EMPTY
 * in server HTML until hydration.
 *
 * Output-equivalence is explicitly NOT the bar for an escape (#2613): a
 * `/* @client *\/` region is definitionally not equivalent, and that is a
 * legitimate trade the user chooses. Making the cost typed and visible is
 * the honest substitute for pretending it doesn't exist — every renderer
 * that surfaces an escape surfaces its cost from THIS map, so the trade
 * can never be quietly dropped on the way to a user.
 */
export type EscapeSsrCost = 'none' | 'client-render'

export const ESCAPE_SSR_COST: Record<EscapeKind, EscapeSsrCost> = {
  // `/* @client */` — compiles and hydrates correctly, renders nothing at SSR.
  'client-directive': 'client-render',
  // The refused computation moves to an already-computed prop.
  'prop-precompute': 'none',
  // The source is restructured into an equivalent in-subset shape.
  rewrite: 'none',
}

export interface ErrorSuggestion {
  message: string
  replacement?: string
  /**
   * The escape kinds this diagnostic CLAIMS are available, structured
   * (#2613 increment 3). Additive and one-way: `message` stays
   * authoritative for humans — several sites have genuinely good
   * site-specific prose no enum should flatten — while this field is
   * authoritative for machines (`bf compat`'s legend, the docs matrix,
   * claim verification). New and edited refusal sites populate it; older
   * sites migrate opportunistically, so ABSENT means "not yet declared",
   * never "no escape exists".
   *
   * Order carries the recommendation: list a `ssrCost: 'none'` escape
   * before a `'client-render'` one, matching the prose rule that a
   * full-SSR way out is offered first.
   */
  escape?: ReadonlyArray<{ kind: EscapeKind }>
}

/**
 * A diagnostic an adapter intentionally emits for a shared conformance
 * fixture (packages/adapter-tests) instead of lowering it — the adapter's
 * machine-readable known-limitations declaration. Consumed by the adapter's
 * own conformance test (as `expectedDiagnostics`) and by `bf compat`
 * (limitation attribution). Every pin cites the registry entry that
 * defines the limitation it is an instance of:
 * `packages/adapter-tests/limitations/<id>.ts` (see that package's
 * `src/limitations.ts` for the entry format). The registry, not a label or
 * an issue tracker, is the source of truth for what is limited and why.
 */
export interface ConformancePin {
  /** Diagnostic code, e.g. 'BF101'. */
  code: string
  severity: 'error' | 'warning'
  /**
   * The registry id (`packages/adapter-tests/limitations/<id>.ts`) of the
   * limitation this refusal is an instance of. Required: a pin with no
   * definition behind it is a gap nobody can read about. The join test
   * (`packages/compat/src/__tests__/limitations-join.test.ts`) fails on an
   * id that has no entry, and on an entry whose `fixtures` do not list this
   * pin's fixture.
   */
  limitation: string
  /**
   * Present when THIS adapter has no verified escape yet for this
   * refusal — the per-adapter half of the "loud-or-escapable" floor
   * (`packages/compat/src/__tests__/escape-coverage.test.ts`).
   *
   * Declared here, next to the refusal it qualifies, so an adapter's own
   * package is the sole place that states what it knows about its own
   * refusal — no central cross-adapter ledger to keep in sync (that was
   * the architectural defect the floor's first increment shipped with: a
   * `packages/compat` test hardcoding every adapter's id, which made
   * adapters non-additive).
   *
   * Absent means the adapter believes an escape is owed here — either
   * already satisfied (the refused fixture's `escapes` twin compiles
   * clean, unpinned, non-divergent, and not CSR-skipped on THIS adapter)
   * or a pending gap the floor test won't let merge silently.
   *
   * Shrink-only, same discipline `KNOWN_HOLES` established: once a
   * working twin exists here, a lingering `unescapable` becomes a STALE
   * declaration and the floor test fails loudly on it, naming this pin.
   * The set of pins still carrying it is the "escape twins still to
   * author" work list — derived, never tracked elsewhere.
   */
  unescapable?: true
  /**
   * A fragment the diagnostic's message must contain. The conformance
   * runner matches a pin on code and severity alone, so a fixture that
   * is refused for two reasons with the same code needs this on each pin:
   * without it one diagnostic satisfies both, and removing either refusal
   * goes unnoticed.
   */
  messageIncludes?: string
}
/** Keyed by shared-fixture id (`JSXFixture.id`). */
export type ConformancePins = Record<string, ReadonlyArray<ConformancePin>>

/**
 * Render-level divergences an adapter declares against the shared
 * conformance corpus (packages/adapter-tests): fixtures that COMPILE
 * clean but whose rendered output diverges from the Hono reference on
 * the adapter's real backend. The machine-readable sibling of
 * `ConformancePins` (which covers compile-time refusals): consumed by
 * the adapter's own conformance test (as its `skipJsx` set — the test
 * file derives the skip list from this object so the two can't drift)
 * and by `packages/compat` (the fixture-divergences section of
 * `ui/compat.lock.json`, rendered on the docs compatibility-matrix
 * page). Keyed by shared-fixture id; the value cites the registry entry
 * (`packages/adapter-tests/limitations/<id>.ts`, kind `silent`) that
 * defines the divergence — what the reference renders, what this
 * adapter renders instead.
 */
export type RenderDivergences = Record<string, { limitation: string }>

// =============================================================================
// Compile Options & Results
// =============================================================================

export interface CompileOptions {
  outputIR?: boolean // Output *.ir.json
  sourceMaps?: boolean
  /** CSS layer prefix for component classes.
   * When set, static class strings and class-related constants
   * are prefixed with `layer-{value}:` for CSS cascade priority.
   * Example: 'components' → classes prefixed with 'layer-components:'
   */
  cssLayerPrefix?: string
  /** Pre-built TypeScript program for type-based reactivity detection */
  program?: import('typescript').Program
  /** Import prefixes resolved at build time, not in browser (e.g., ['@/', '@ui/']) */
  localImportPrefixes?: string[]
  /**
   * Override for the script base name baked into the adapter's
   * `Scripts.Register` calls. Defaults to the component's identifier
   * (e.g. `Button`). When the build pipeline emits client bundles
   * under a path-based filename (e.g. `ui/button/index.client.js` for
   * a nested source like `components/ui/button/index.tsx`), passing
   * that path-without-extension here keeps the registered URL in sync
   * with the actual on-disk file. Used by the go-template adapter and
   * any other adapter that bakes the URL at codegen time.
   */
  scriptBaseName?: string
  /**
   * Caller guarantees that every sibling `.tsx` file's generated
   * template will be registered on the same template instance at
   * render time. Forwarded verbatim to `adapter.generate(...,
   * { siblingTemplatesRegistered })`; see that field's docstring
   * on `AdapterGenerateOptions` for the full semantics.
   */
  siblingTemplatesRegistered?: boolean
  /**
   * The project root the file scope is taken relative to. The file scope (the
   * `bf-region` ids and the private components' registry keys, and so the
   * scope ids that name a region) is a hash of the source path; given this
   * root it hashes the `/`-separated path from the root, so one source tree
   * compiles to the same bytes at any checkout path. A file outside the root
   * hashes its `..` path from it; without a root the path is hashed as given.
   * A build tool passes its own root (`@barefootjs/vite`: `config.root`).
   */
  projectRoot?: string
  /**
   * Relative-import rewriter applied to every `ImportInfo.source` (and
   * matching `export … from '…'` block source) the compiler hands to
   * adapters. The CLI build pipeline supplies this so source-authored
   * paths like `'../../../types'` resolve from the on-disk emit
   * position rather than the source position (#1453). Bare specifiers
   * (`@barefootjs/jsx`, `react`) are NOT passed through — only paths
   * starting with `.`.
   */
  rewriteRelativeImport?: (importPath: string) => string
  /**
   * Profile mode (#1690, SR3). When true, the client-JS codegen emits
   * IR-aligned `__bfId` arguments at reactive creation sites
   * (`createSignal`/`createMemo`/`createEffect`) so a profiling run can join
   * runtime events to IR nodes. Off by default — the emitted code is then
   * byte-for-byte unchanged (SR8). Dev/profiling builds only.
   */
  profile?: boolean
  /**
   * Forwarded verbatim to `adapter.generate(..., { scriptAssets })` — see
   * that field's docstring on `AdapterGenerateOptions` for the full
   * precedence rules (`skipScriptRegistration` still wins; `[]` means "no
   * scripts", distinct from `undefined`'s "use the adapter-computed path").
   *
   * This is plain resolved data (an ordered URL list), not a rewrite
   * callback — the caller (chiefly `@barefootjs/vite`) has already done all
   * the resolution (bundling, hashing, manifest lookup) before calling
   * `compileJSX`; the compiler only threads the list through to the
   * adapter unchanged.
   */
  scriptAssets?: string[]
  /**
   * Forwarded verbatim to `adapter.generate(..., { preloadAssets })` — see
   * that field's docstring on `AdapterGenerateOptions` for the full
   * precedence rules (`skipScriptRegistration` still wins; `[]` means
   * "resolved, nothing to preload", distinct from `undefined`'s "no
   * preload information").
   *
   * Same plain-resolved-data contract as `scriptAssets`: the caller
   * (`@barefootjs/vite`) has already walked the manifest; the compiler
   * only threads the list through unchanged.
   */
  preloadAssets?: string[]
}

export interface FileOutput {
  path: string
  content: string
  type: 'markedTemplate' | 'clientJs' | 'ir' | 'sourceMap' | 'types' | 'ssrDefaults'
  /**
   * The exported component this file was generated for. Set on
   * `markedTemplate` / `ssrDefaults` outputs so the build pipeline can pair
   * them per component without guessing from file basenames — a
   * single-component file's template is named after the SOURCE file
   * (`index.html.ep`), not the component, so the basename alone can't
   * recover the component name (#2132).
   */
  componentName?: string
}

export interface CompileResult {
  files: FileOutput[]
  errors: CompilerError[]
}
