/**
 * The contract the extracted expression-emitter modules depend on instead of
 * the concrete `MojoAdapter`.
 *
 * The Mojo adapter's top-level expression lowering is mutually recursive with
 * the adapter's own const/record resolution and its filter-predicate emitter,
 * so the extracted `MojoTopLevelEmitter` still needs to call back into shared
 * per-compile state and recursive entry points. `MojoEmitContext` is that
 * seam: the emitter takes a `MojoEmitContext` built by the adapter's private
 * `emitCtx` getter (the adapter does NOT `implements` this interface, so the
 * wrapped members stay private and off its exported public type — matching the
 * Go adapter's `emitCtx`). The emitter depends on this narrow interface rather
 * than the full ~3k-line class, so the coupling is explicit and it's
 * unit-testable against a stub.
 *
 * Keep this surface minimal: add a member only when an extracted module
 * genuinely needs it, so the seam documents the real cross-module coupling
 * rather than re-exposing the whole adapter.
 */

import type { ParsedExpr, CompilerError, IRMetadata, LoweringMatcher, ArithmeticCoercion, ScopedOperandTyping } from '@barefootjs/jsx'

export interface MojoEmitContext {
  /**
   * (#1922) Local binding names the request-scoped `searchParams()` env signal
   * is imported under. Non-empty enables the env-signal method-call lowering.
   */
  readonly _searchParamsLocals: Set<string>

  /** The undestructured props parameter's name (`props`), or `null` when the props are destructured. */
  readonly _propsObjectName: string | null
  /** Whether `name` read here is a JavaScript global (`ComputedConstContext.isGlobal`), #3505. */
  readonly _isGlobalName: (name: string) => boolean

  /**
   * Registered lowering-plugin matchers (#2057), bound to this component's
   * metadata at init. Read by `MojoTopLevelEmitter`'s `lowering` seam (#2843)
   * so a registered call — the built-in `queryHref`, or any userland plugin —
   * is recognised no matter where it sits in an expression tree (a ternary
   * branch, a template-literal interpolation, …), not only when it's the call
   * the adapter's own top-level conversion entry point
   * (`convertExpressionToPerl`) is asked to lower directly.
   */
  readonly _loweringMatchers: readonly LoweringMatcher[]

  /**
   * Inline a module-scope pure string-literal const by name as the resolved
   * literal value, or null when the name is not such a const.
   */
  resolveModuleStringConst(name: string): string | null

  /** Resolve a literal const (`const totalPages = 5`) to its Perl value, or null. */
  resolveLiteralConst(name: string): string | null

  /**
   * The template variable an explicit `props.<name>` read resolves to here:
   * its root alias while a loop binding shadows `name` (#3314), else `name`.
   */
  rootPropReadName(name: string): string

  /** Whether `expr` reads the component's props object here (`isRootPropsObject`, #3693). */
  isRootPropsObject(expr: ParsedExpr): boolean

  /**
   * Resolve a static property access on a module object-literal const
   * (`variantClasses.ghost`) to its Perl value at compile time, or null.
   */
  resolveStaticRecordLiteral(objectName: string, key: string): string | null

  /**
   * The compile-time value of a literal const member read (`QS[0]`,
   * `QS.length`, `REC.k`, `NEST.a.c`; `undefined` for a key the literal
   * lacks), as a typed `ParsedExpr` the emitter spells in context, or null
   * (`lookupStaticConstMember`).
   */
  staticConstMember(object: ParsedExpr, key: string): ParsedExpr | null

  /** Whether a getter/prop name resolves to a string-typed SSR value. */
  _isStringValueName(name: string, componentProperty?: boolean, path?: readonly string[]): boolean
  /** The component's operand typing at the current emission site, for the primitive plans (#3824). */
  _operandTyping(): ScopedOperandTyping
  /** Whether a name is declared `boolean` at this position (#3443). */
  _isBooleanValueName(name: string, componentProperty?: boolean): boolean
  /** Whether a name is declared `number` at this position (`emitPerlEquality`). */
  _isNumberValueName(name: string, componentProperty?: boolean): boolean
  /** `perl` wrapped in `bf->string` when `parsed` yields a number, which JS
   *  stringifies with `Number::toString` (#3711), or may yield a decoded
   *  JSON boolean, which Perl prints as `0` / `1` (#3783). */
  _jsStringOutput(parsed: ParsedExpr, perl: string): string
  /** How the emitter coerces an arithmetic operand over a nullish value
   * (`arithmeticOperandCoercion`, #3474): `'null'` reads nil as `0`,
   * `'undefined'` as the runtime's JS `Number()` gives it, `NaN`. `other` is
   * omitted for unary minus (#3533). */
  _arithmeticCoercion(op: string, operand: ParsedExpr, other?: ParsedExpr): ArithmeticCoercion

  /** Record a BF101 unsupported-expression diagnostic. */
  /**
   * #3144: whether `name` is a component-body local bound to an opaque
   * call (`const label = makeLabel()`) -- invoking it (`label()`) has no
   * Mojolicious template lowering, unlike a genuine signal/memo getter. See
   * `isOpaqueLocalAccessorName` (`@barefootjs/jsx`).
   */
  _isOpaqueLocalAccessorCall(name: string): boolean

  _recordExprBF101(message: string, reason?: string): void

  /** A predicate body as a test: rendered in the predicate's scope, bound to `param`, and spelled from its ToBoolean plan (#3824). */
  _renderPerlFilterTestPublic(expr: ParsedExpr, param: string): string
}

/**
 * The contract the extracted object-literal / conditional-spread lowering
 * (`spread/spread-codegen.ts`) depends on. The spread lowering recurses into
 * the core expression lowering and records its own BF101 diagnostics, so it
 * needs the recursive entry point plus the per-compile bookkeeping the
 * adapter owns. Declared separately from `MojoEmitContext` so each extracted
 * module's real coupling is documented precisely.
 */
export interface MojoSpreadContext {
  /** Component name, for diagnostic source locations. */
  readonly componentName: string

  /** Per-compile diagnostic list the spread lowering appends to. */
  readonly errors: CompilerError[]

  /** Local-constant metadata, for resolving `Record[key]` spread values. */
  readonly localConstants: IRMetadata['localConstants']

  /** Prop params, for classifying a bare-identifier index as a prop. */
  readonly propsParams: { name: string }[]

  /**
   * Lower a JS expression to its Perl form (the core recursive entry).
   *
   * When the IR already carries a structured `ParsedExpr` tree, pass it as
   * `preParsed` so the converter threads it straight through instead of
   * re-parsing `expr` — mirrors go-template's
   * `convertExpressionToGo(jsExpr, out?, preParsed?)`. With `preParsed` set,
   * `expr` is unused for parsing (the converter derives any diagnostic text
   * from the tree), so callers may pass `''`.
   */
  convertExpressionToPerl(expr: string, preParsed?: ParsedExpr): string

  /** Lower a JS test (a conditional spread's condition) to its Perl form, spelled from its ToBoolean plan (#3824). */
  convertTestToPerl(test: ParsedExpr): string
}

/**
 * The contract the extracted in-template memo / context seeding
 * (`memo/seed.ts`) depends on. The seed lowering recurses into the core
 * expression lowering to compute a derived signal/memo value or a context
 * default; that recursive entry is its only adapter coupling.
 */
export interface MojoMemoContext {
  readonly errors: CompilerError[]
  /**
   * Lower a JS expression to its Perl form (the core recursive entry).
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
  convertExpressionToPerl(expr: string, preParsed?: ParsedExpr, pos?: 'rendered' | 'value'): string
}
