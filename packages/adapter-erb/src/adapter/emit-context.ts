/**
 * The contract the extracted expression-emitter modules depend on instead of
 * the concrete `ErbAdapter`.
 *
 * The ERB adapter's top-level expression lowering is mutually recursive with
 * the adapter's own const/record resolution and its filter-predicate emitter,
 * so the extracted `ErbTopLevelEmitter` still needs to call back into shared
 * per-compile state and recursive entry points. `ErbEmitContext` is that
 * seam: the emitter takes an `ErbEmitContext` built by the adapter's private
 * `emitCtx` getter (the adapter does NOT `implements` this interface, so the
 * wrapped members stay private and off its exported public type — matching
 * the Mojo/Go adapters' `emitCtx`). The emitter depends on this narrow
 * interface rather than the full adapter class, so the coupling is explicit
 * and it's unit-testable against a stub.
 *
 * Keep this surface minimal: add a member only when an extracted module
 * genuinely needs it, so the seam documents the real cross-module coupling
 * rather than re-exposing the whole adapter.
 */

import type { ParsedExpr, CompilerError, IRMetadata, LoweringMatcher, ArithmeticCoercion, ScopedOperandTyping } from '@barefootjs/jsx'

export interface ErbEmitContext {
  /**
   * Local binding names the request-scoped `searchParams()` env signal
   * is imported under. Non-empty enables the env-signal method-call lowering.
   */
  readonly _searchParamsLocals: Set<string>

  /** The undestructured props parameter's name (`props`), or `null` when the props are destructured. */
  readonly _propsObjectName: string | null
  /** Whether `name` read here is a JavaScript global (`ComputedConstContext.isGlobal`), #3505. */
  readonly _isGlobalName: (name: string) => boolean

  /**
   * Registered lowering-plugin matchers (#2057), bound to this component's
   * metadata at init. Read by `ErbTopLevelEmitter`'s `lowering` seam (#2843)
   * so a registered call — the built-in `queryHref`, or any userland plugin —
   * is recognised no matter where it sits in an expression tree (a ternary
   * branch, a template-literal interpolation, …), not only when it's the call
   * the adapter's own top-level conversion entry point
   * (`convertExpressionToRuby`) is asked to lower directly.
   */
  readonly _loweringMatchers: readonly LoweringMatcher[]

  /**
   * Inline a module-scope pure string-literal const by name as the resolved
   * literal value, or null when the name is not such a const.
   */
  resolveModuleStringConst(name: string): string | null

  /** Resolve a literal const (`const totalPages = 5`) to its Ruby value, or null. */
  resolveLiteralConst(name: string): string | null

  /**
   * Resolve a static property access on a module object-literal const
   * (`variantClasses.ghost`) to its Ruby value at compile time, or null.
   */
  resolveStaticRecordLiteral(objectName: string, key: string): string | null

  /**
   * The compile-time value of a literal const member read (`QS[0]`,
   * `QS.length`, `REC.k`, `NEST.a.c`; `undefined` for a key the literal
   * lacks), as a typed `ParsedExpr` the emitter spells in context, or null
   * (`lookupStaticConstMember`).
   */
  staticConstMember(object: ParsedExpr, key: string): ParsedExpr | null

  /**
   * Whether `name` currently names a bare Ruby local bound by an enclosing
   * loop/block (`todos().map(todo => ...)` → `|todo|`) — as opposed to a
   * prop / signal / memo / module const, which always resolves through the
   * `v[:name]` vars Hash. This is the ERB-specific branch point the Mojo/
   * Kolon adapters don't need: Perl's `$name` sigil resolves a lexical
   * loop var and a stash var identically, but ERB's two-locals variable
   * model (`bf`, `v`) requires the identifier emitter to choose between a
   * bare Ruby local and a `v[:name]` hash lookup.
   */
  isLoopBoundName(name: string): boolean

  /** Whether a getter/prop name resolves to a string-typed SSR value at the
   *  current binding scope. `componentProperty`: read as `props.<name>`. */
  _isStringValueName(name: string, componentProperty?: boolean, path?: readonly string[]): boolean
  /** The component's operand typing at the current emission site, for the primitive plans (#3824). */
  _operandTyping(): ScopedOperandTyping

  /**
   * #3144: whether `name` is a component-body local bound to an opaque
   * call (`const label = makeLabel()`) -- invoking it (`label()`) has no
   * ERB template lowering, unlike a genuine signal/memo getter. See
   * `isOpaqueLocalAccessorName` (`@barefootjs/jsx`).
   */
  _isOpaqueLocalAccessorCall(name: string): boolean
  /** How the emitter coerces an arithmetic operand over a nullish value
   * (`arithmeticOperandCoercion`, #3474): `'null'` reads nil as `0`,
   * `'undefined'` as the runtime's JS `Number()` gives it, `NaN`. `other` is
   * omitted for unary minus (#3533). */
  _arithmeticCoercion(op: string, operand: ParsedExpr, other?: ParsedExpr): ArithmeticCoercion

  /** Record a BF101 unsupported-expression diagnostic. */
  _recordExprBF101(message: string, reason?: string): void

  /** A predicate body as a test: rendered in the predicate's scope and spelled from its ToBoolean plan (#3824). */
  _renderRubyFilterTestPublic(expr: ParsedExpr, param: string): string
}

/**
 * The contract the extracted object-literal / conditional-spread lowering
 * (`spread/spread-codegen.ts`) depends on. The spread lowering recurses into
 * the core expression lowering and records its own BF101 diagnostics, so it
 * needs the recursive entry point plus the per-compile bookkeeping the
 * adapter owns. Declared separately from `ErbEmitContext` so each extracted
 * module's real coupling is documented precisely.
 */
export interface ErbSpreadContext {
  /** Component name, for diagnostic source locations. */
  readonly componentName: string

  /** Per-compile diagnostic list the spread lowering appends to. */
  readonly errors: CompilerError[]

  /** Local-constant metadata, for resolving `Record[key]` spread values. */
  readonly localConstants: IRMetadata['localConstants']

  /** Prop params, for classifying a bare-identifier index as a prop. */
  readonly propsParams: { name: string }[]

  /**
   * Lower a JS expression to its Ruby form (the core recursive entry).
   *
   * When the IR already carries a structured `ParsedExpr` tree, pass it as
   * `preParsed` so the converter threads it straight through instead of
   * re-parsing `expr` — mirrors go-template's
   * `convertExpressionToGo(jsExpr, out?, preParsed?)`. With `preParsed` set,
   * `expr` is unused for parsing (the converter derives any diagnostic text
   * from the tree), so callers may pass `''`.
   */
  convertExpressionToRuby(expr: string, preParsed?: ParsedExpr): string
}

/**
 * The contract the extracted in-template memo / context seeding
 * (`memo/seed.ts`) depends on. The seed lowering recurses into the core
 * expression lowering to compute a derived signal/memo value or a context
 * default; that recursive entry is its only adapter coupling.
 */
export interface ErbMemoContext {
  readonly errors: CompilerError[]
  /**
   * Lower a JS expression to its Ruby form (the core recursive entry).
   *
   * When the IR already carries a structured `ParsedExpr` tree, pass it as
   * `preParsed` so the converter threads it straight through instead of
   * re-parsing `expr` — mirrors go-template's
   * `convertExpressionToGo(jsExpr, out?, preParsed?)`. With `preParsed` set,
   * `expr` is unused for parsing (the converter derives any diagnostic text
   * from the tree), so callers may pass `''`. `pos` (default `'rendered'`)
   * must be `'value'` for a derived-seed RHS — an assignment, not a render —
   * so the internal support gate matches the `isSupportedValue`
   * classification the seed plan already used.
   */
  convertExpressionToRuby(expr: string, preParsed?: ParsedExpr, pos?: 'rendered' | 'value'): string
}
