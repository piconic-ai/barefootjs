/**
 * Shared ParsedExpr emitter (#1250 phase 1).
 *
 * Each adapter used to carry its own `renderParsedExpr` switch over
 * every `ParsedExpr.kind` (identifier, literal, call, member, binary,
 * unary, logical, conditional, template-literal, higher-order, …). Two
 * problems followed:
 *
 *  1. Drift: adding a new kind required editing every adapter's switch.
 *     The TS compiler couldn't enforce that every adapter handled it;
 *     a forgotten case fell through to a default branch and emitted
 *     placeholder garbage at runtime.
 *  2. Duplication: the recursive traversal — paren wrapping, child
 *     emission, kind-discrimination — was identical across adapters
 *     and rewritten each time.
 *
 * The fix is a single recursion in the compiler that dispatches each
 * kind to a method on an adapter-provided `ParsedExprEmitter`. Every
 * `ParsedExpr.kind` maps to exactly one interface method, so a new
 * kind becomes a TS compile error in every adapter that hasn't been
 * updated. Adapters keep ownership of the target-language details
 * (operator names, capitalisation, primitive registry) because those
 * are not shareable.
 *
 * Method receives:
 *   - The structured children directly (`left`, `right`, `args`, …),
 *     not pre-rendered strings — that lets an emitter inspect a child
 *     before emitting (e.g. Go's `find().prop` short-circuit).
 *   - An `emit` callback to recurse into a child node when it does
 *     want the default rendering. Passing `emit` (rather than letting
 *     emitters call a global) keeps the recursion in this module's
 *     control so future hooks (depth limits, source-map tracking) can
 *     be added in one place.
 */

import type { ParsedExpr, FlatDepth, TemplatePart, ObjectLiteralProperty } from '../expression-parser.ts'
import { asCallbackMethodCall, rewriteArrow } from '../expression-parser.ts'
import type { LoweringMatcher, LoweringNode } from '../lowering-registry.ts'
import { booleanValueSites, foldNegatedNumberLiteral, nilTestOperand, planPrimitive, planToString, refuseUnspelledNilTest, type NilTestHelper, type PrimitiveInputs, type PrimitivePlan } from './primitive-plan.ts'
import { rewriteNilReadings, rewriteNilReadingsDeep } from './nil-reading.ts'

export type HigherOrderMethod = 'filter' | 'every' | 'some' | 'find' | 'findIndex' | 'findLast' | 'findLastIndex'

/**
 * Non-higher-order array methods (#1443). One discriminator for the
 * full set of "value-builtin" method calls on arrays — extending it
 * adds a TS compile error in every adapter, mirroring the drift
 * defence used for `ParsedExpr.kind` itself. Per-call-site method
 * detection (matching `.join` inside an adapter's `call()` emitter)
 * doesn't scale: every new method would need a new branch in every
 * adapter. The IR-level discriminator keeps the lowering surface
 * type-driven and the dispatch in one place.
 *
 * `sort` and `toSorted` are NOT in this union — they get their own
 * `sortMethod()` dispatcher arm because they carry a structured
 * `SortComparator` (not a `ParsedExpr[]` args list), and conflating
 * the two would make `arrayMethod()` need a comparator-or-args
 * runtime check at every call site.
 */
export type ArrayMethod =
  | 'join'
  | 'includes'
  | 'indexOf'
  | 'lastIndexOf'
  | 'at'
  | 'concat'
  | 'slice'
  | 'reverse'
  | 'toReversed'
  | 'toLowerCase'
  | 'toUpperCase'
  | 'trim'
  | 'trimStart'
  | 'trimEnd'
  | 'toFixed'
  | 'split'
  | 'startsWith'
  | 'endsWith'
  | 'replace'
  | 'replaceAll'
  | 'repeat'
  | 'padStart'
  | 'padEnd'

/**
 * Method names handled by the dedicated `sortMethod()` dispatcher
 * (#1448 Tier B). Both shapes share the lowering — template SSR
 * context renders a snapshot, so the JS mutate-vs-new distinction
 * has no template-level meaning.
 */
export type SortMethod = 'sort' | 'toSorted'

// NB: there is no structured `reduce` / `reduceRight` emitter type here.
// #2018 P5 removed the folded `ReduceOp` form — a `.reduce(fn, init)` now
// arrives as a generic `call` whose reducer body + initial value serialize
// to the runtime evaluator, so no dedicated `reduceMethod()` dispatcher (or
// `ReduceMethod` type) exists.

export type LiteralType = 'string' | 'number' | 'boolean' | 'null'

/**
 * An adapter's registered-lowering seam for the shared `call` dispatch
 * (#2843). `matchers` are the same `ctx.state.loweringMatchers`-style list
 * every adapter already binds at init; `render` maps one matched neutral
 * node to this adapter's own template syntax (its body is typically what
 * used to live inline in the adapter's `call()` method before this seam
 * existed — see `renderLoweringNode` in the Go adapter's `url-builder.ts`
 * for the shape). Returning null for a `kind`/`helper` this adapter has no
 * mapping for lets the caller fall through to the ordinary `call()`
 * dispatch, same as an unmatched call.
 */
export interface LoweringEmitter {
  readonly matchers: readonly LoweringMatcher[]
  render(node: LoweringNode, emit: (e: ParsedExpr) => string): string | null
}

/**
 * Adapter-side ParsedExpr lowering surface. One method per
 * `ParsedExpr.kind`. The shared `emitParsedExpr` runner dispatches
 * here based on `expr.kind`.
 *
 * Each method receives the structured children (not pre-rendered) so
 * the emitter can inspect their kinds before deciding how to lower
 * them, plus an `emit` callback to recurse on any child it wants the
 * default rendering for.
 *
 * The primitive operations (`binary`, `unary`, `logical`, a `conditional`'s
 * test, `indexAccess`, a computed `member`, a number `literal`) also receive
 * their {@link PrimitivePlan} as the last parameter (#3824,
 * `spec/js-primitive-semantics.md` "How it reaches emitters"): native or
 * helper, decided once by `planPrimitive` from the emitter's
 * {@link ParsedExprEmitter.primitives}. `null` for a node that is not a
 * primitive operation (a non-number literal, a non-computed member, loose
 * `==`, …). Step 0: every emitter accepts the plan and keeps its own
 * spelling; the rollout makes each one spell the plan.
 */
export interface ParsedExprEmitter {
  /**
   * The inputs `planPrimitive` reads for this emitter: the operand typing at
   * the emission site (the component's `collectOperandTyping` through the
   * current `BindingScope`) and the target's `NativeSafeTable`.
   */
  readonly primitives: PrimitiveInputs
  identifier(name: string): string
  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string
  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string
  // Optional (#2843): when present, `emitParsedExpr`'s `call` case tries
  // every matcher FIRST — before `call()` itself, and before the
  // higher-order `callbackMethod` recognition — so a registered lowering
  // plugin's call is recognised no matter where in an expression tree it
  // sits (a ternary branch, a template-literal interpolation, a binary
  // operand, …), not only when the adapter's own top-level conversion entry
  // point happens to consult the registry directly. Omitted entirely by an
  // adapter that hasn't adopted the seam (e.g. Go, which still consults the
  // registry inline in its own `call()` per #2842) — behaviour is then
  // byte-identical to before this field existed.
  lowering?: LoweringEmitter
  /**
   * Spell a boolean-value plan (#3824 step 5): materialize `rendered`, a
   * boolean whose value leaves the expression, as the host's boolean.
   * {@link emitParsedValue} calls it only for a `helper` plan, so a target
   * whose `NativeSafeTable` claims `boolean-value` never needs it.
   */
  booleanValue?(rendered: string, plan: PrimitivePlan): string
  // `optional` is true for a `?.`-written access (`user?.name`); see the
  // `ParsedExpr` `member` variant's docstring in `expression-parser.ts`
  // for the single-hop caveat. Every adapter's `member()` implementation
  // that doesn't need it (its lowering is already null-safe) is free to
  // ignore the parameter.
  member(
    object: ParsedExpr,
    property: string,
    computed: boolean,
    optional: boolean,
    emit: (e: ParsedExpr) => string,
    plan: PrimitivePlan | null,
  ): string
  // Element access with a non-literal index (`arr[index]`). The index
  // is a full `ParsedExpr` (loop variable, arithmetic, etc.); the
  // adapter picks array vs hash deref per target language. #1897.
  indexAccess(
    object: ParsedExpr,
    index: ParsedExpr,
    emit: (e: ParsedExpr) => string,
    plan: PrimitivePlan | null,
  ): string
  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string
  /**
   * A nil-test plan (`spec/js-undefined-value.md`, "Decisions" (3) and (7)):
   * on a target that carries `undefined`, `x === null`, `x === undefined`
   * and the loose `x == null` plan as the runtime's `is_null`,
   * `is_undefined` and `is_nullish` over `operand` (the side that is not the
   * nil literal, {@link nilTestOperand}), `negated` for `!==` / `!=`. An
   * emitter without it refuses the plan ({@link refuseUnspelledNilTest});
   * only the emitter of a target that carries `undefined` receives one.
   */
  nilTest?(helper: NilTestHelper, negated: boolean, operand: ParsedExpr, emit: (e: ParsedExpr) => string): string
  unary(op: string, argument: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string
  logical(
    op: '&&' | '||' | '??',
    left: ParsedExpr,
    right: ParsedExpr,
    emit: (e: ParsedExpr) => string,
    plan: PrimitivePlan | null,
  ): string
  conditional(
    test: ParsedExpr,
    consequent: ParsedExpr,
    alternate: ParsedExpr,
    emit: (e: ParsedExpr) => string,
    plan: PrimitivePlan | null,
  ): string
  /**
   * `plans[i]` is the ToString plan of `parts[i]` (`planToString`, #3824
   * step 4) for an expression part, null for a string part: the part as it
   * is when native, through the runtime's `to_string` otherwise.
   */
  templateLiteral(parts: TemplatePart[], emit: (e: ParsedExpr) => string, plans: readonly (PrimitivePlan | null)[]): string
  // A higher-order callback method call (`<object>.<method>(<arrow>, …rest)`,
  // method ∈ `CALLBACK_METHODS`): `.filter`/`.find`/`.every`/`.some`/`.sort`/
  // `.reduce`/`.flatMap`/… (#2018 P5). The adapter serializes the `arrow` body
  // to the runtime evaluator (eval-first) and falls back to a structured
  // lowering when the body is outside the evaluator surface. `restArgs` carries
  // any trailing arguments (e.g. the `.reduce` init).
  callbackMethod(
    method: string,
    object: ParsedExpr,
    arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
    restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string
  // A standalone arrow / regex literal. These normally reach an adapter only as
  // a callback argument (handled by `callbackMethod`); emitted standalone they
  // have no template form, so adapters route them to their `unsupported` path.
  arrow(params: string[], body: ParsedExpr, emit: (e: ParsedExpr) => string): string
  regex(raw: string): string
  arrayLiteral(elements: ParsedExpr[], emit: (e: ParsedExpr) => string): string
  // Emit an object literal `{ a: 1, b: x, ...rest }` (#2696 Step 2 adds
  // spread entries — `properties` is ORDER-PRESERVING, so an adapter must
  // merge left-to-right, later entries winning, to match JS).
  objectLiteral(
    object: Extract<ParsedExpr, { kind: 'object-literal' }>,
    emit: (e: ParsedExpr) => string,
  ): string
  arrayMethod(
    method: ArrayMethod,
    object: ParsedExpr,
    args: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string
  // `.flat(depth?)` gets its own dispatcher arm (#1448 Tier C): it carries
  // a structured `FlatDepth` (the validated literal / `'infinity'`) rather
  // than a `ParsedExpr[]` args list. Non-callback, so it is NOT routed
  // through `callbackMethod`.
  //
  // `depth` is `FlatDepth` for the literal path (unchanged: adapters keep
  // their existing `bf_flat`-family emit exactly as before) or
  // `{ expr: ParsedExpr }` for a DYNAMIC depth (#2094) — an adapter renders
  // `expr` with the `emit` callback and passes the result to a SEPARATE
  // runtime helper that coerces it at render time (JS `ToIntegerOrInfinity`;
  // see the `depthExpr` doc on `ParsedExpr`'s `array-method`/`flat` variant
  // for why this must NOT be the same helper as the literal path — the
  // literal path's `-1` sentinel means "flatten fully", but a genuinely
  // dynamic `-1` means the opposite per JS). Every adapter emits its
  // `flat_dynamic`-family helper for the dynamic form, and every runtime
  // implements the coercion; parity is pinned by the `flat_dynamic`
  // golden helper vectors.
  flatMethod(
    object: ParsedExpr,
    depth: FlatDepth | { expr: ParsedExpr },
    emit: (e: ParsedExpr) => string,
  ): string
  unsupported(raw: string, reason: string): string
}

/**
 * The adapter's string typing of a name at the emission site (its
 * `BindingScope`): `componentProperty` when the read is `props.<name>`,
 * `path` when it is the member chain `name.<path…>` (`row.id`).
 */
export type StringNameTest = (name: string, componentProperty?: boolean, path?: readonly string[]) => boolean

/** `row.id.label` as its root name and field path; null for any other shape. */
function memberChain(expr: Extract<ParsedExpr, { kind: 'member' }>): { root: string; path: string[] } | null {
  const path: string[] = []
  let current: ParsedExpr = expr
  while (current.kind === 'member' && !current.computed) {
    path.unshift(current.property)
    current = current.object
  }
  return current.kind === 'identifier' ? { root: current.name, path } : null
}

/**
 * Whether an operand is string-typed, as far as the ParsedExpr tree can
 * tell: a string literal, a template literal, a zero-arg getter call /
 * `props.x` member whose name the adapter knows to be string-valued
 * (`isStringName`, from adapter state), or a `+` chain that is itself a
 * string concatenation. Promoted from the Mojo/Xslate adapters' local
 * copies (their file header marked it a shared candidate) and extended
 * with the template-literal and nested-`+` arms.
 *
 * Consumed by `===`/`!==` lowering on backends whose `==` is numeric
 * (Perl `eq`/`ne`) and by `isStringConcatBinary` below.
 */
export function isStringTypedOperand(expr: ParsedExpr, isStringName: StringNameTest): boolean {
  if (expr.kind === 'literal' && expr.literalType === 'string') return true
  if (expr.kind === 'template-literal') return true
  if (expr.kind === 'call' && expr.callee.kind === 'identifier' && expr.args.length === 0) {
    return isStringName(expr.callee.name)
  }
  if (expr.kind === 'member' && expr.object.kind === 'identifier' && expr.object.name === 'props') {
    return isStringName(expr.property, true)
  }
  // A field read (`row.id`, `row.meta.label`): string-typed when the
  // binding's declared type says the field is (#3762). A member of a
  // string-typed name is never itself a string (`label.length`), which also
  // keeps a test that types the name alone from typing its members.
  if (expr.kind === 'member') {
    const chain = memberChain(expr)
    return chain !== null && !isStringName(chain.root) && isStringName(chain.root, false, chain.path)
  }
  // A bare identifier (#2212): a destructured prop param or a same-file
  // local const, string-typed per the caller's `isStringName` set — each
  // adapter's `collectStringValueNames` already tracks `propsParams`, so a
  // component's own `{ a, b }: { a: string; b: string }` destructure was
  // only unreachable here for lack of this arm; extending
  // `collectStringValueNames` to also walk `ir.metadata.localConstants`
  // (adapter-side change) closes the "two same-file string consts" shape
  // the same way.
  if (expr.kind === 'identifier') return isStringName(expr.name)
  if (expr.kind === 'binary' && expr.op === '+') {
    return isStringTypedOperand(expr.left, isStringName) || isStringTypedOperand(expr.right, isStringName)
  }
  return false
}

/**
 * Whether a `binary` node is JS STRING concatenation rather than numeric
 * addition: `+` with at least one string-typed operand (#2176). JS `+`
 * overloads on operand type; backends whose `+` is numeric-only coerce
 * the strings — Perl renders `'Hello, ' + name` as 0, PHP fatals with
 * "Unsupported operand types" — so their emitters must pick the
 * language's concat operator (`.` / `~`) when this returns true. The
 * decision is shared-layer semantics; each adapter only maps true to
 * its own operator.
 */
export function isStringConcatBinary(
  op: string,
  left: ParsedExpr,
  right: ParsedExpr,
  isStringName: StringNameTest,
): boolean {
  return op === '+' && (isStringTypedOperand(left, isStringName) || isStringTypedOperand(right, isStringName))
}

/**
 * Whether a top-level expression yields a JS NUMBER from arithmetic: a
 * `-` / `*` / `/` / `%` binary, a `+` that is not string concatenation, or
 * a unary minus. Backends that print an output expression with the host
 * language's own number stringification (Perl's `%.15g`) route such a
 * result through their JS `Number::toString` helper instead (#3380).
 */
export function isNumericArithmeticResult(
  expr: ParsedExpr | null | undefined,
  isStringName: StringNameTest,
): boolean {
  if (!expr) return false
  if (expr.kind === 'unary') return expr.op === '-'
  if (expr.kind !== 'binary') return false
  if (expr.op === '+') return !isStringConcatBinary(expr.op, expr.left, expr.right, isStringName)
  return expr.op === '-' || expr.op === '*' || expr.op === '/' || expr.op === '%'
}

/** A runtime helper of the template-helper catalogue (`spec/template-helpers.md`)
 * that a binary arithmetic operator lowers to. */
export type ArithmeticHelper = 'mod' | 'div'

/**
 * The runtime helper a JS binary arithmetic operator lowers to on every
 * template backend, or `null` when the backend spells the operator itself
 * (#3474). The adapter only spells the call, in its own syntax
 * (`bf.mod(a, b)`, `$bf->mod(a, b)`, `bf_mod a b`), and the helper's name
 * where its runtime names it differently (Perl's `divide`), over operands
 * already coerced (`arithmeticOperandCoercion`) and grouped
 * ({@link groupBinaryOperand}). Where the adapter leaves the `null`
 * coercion unspelled because the engine's native operator reads nil as `0`
 * (PHP, Perl), the helper reads nil as `0` too.
 *
 * `%` is JS's truncated remainder: the result takes the dividend's sign
 * (`-7 % 2` is `-1`, `7 % -2` is `1`), keeps a fraction (`7.5 % 2` is `1.5`),
 * and is `NaN` for a zero divisor or a `NaN` / infinite dividend. No
 * engine's native operator computes it: Ruby, Python and Perl floor the
 * quotient (`-7 % 2` is `1`), MiniJinja takes the Euclidean remainder, PHP,
 * Perl and Kolon convert the operands to integers first (`NaN % 2` is `0`),
 * and an integer zero divisor raises in Java, PHP and MiniJinja (#3574).
 *
 * `/` is IEEE division: the quotient keeps its fraction (`7 / 2` is `3.5`),
 * and a zero divisor gives an infinity signed by both operands (`1 / -0` is
 * `-Infinity`) or `NaN` (`0 / 0`). Ruby's `/` on two integers truncates, and
 * Python's and PHP's raise on a zero divisor.
 */
export function arithmeticHelper(op: string): ArithmeticHelper | null {
  if (op === '%') return 'mod'
  if (op === '/') return 'div'
  return null
}

/**
 * Wrap an emitted binary/logical/ternary OPERAND in parentheses so the
 * source grouping the `ParsedExpr` tree encodes survives infix
 * re-emission (#2173). `(count() + 2) * 3` parses as
 * `binary{*, binary{+}, 3}` — the tree is unambiguous, but an emitter
 * that joins operands textually (`${l} ${op} ${r}`) re-exposes the
 * text to the TARGET language's precedence, silently computing
 * `count + 2 * 3`. Grouping is decided here, in the shared layer
 * (the semantics), so adapters just call this on each operand — no
 * per-language precedence table needed: parenthesizing a compound
 * operand is universally valid, and leaf operands (identifiers,
 * literals, calls, members) stay unwrapped so simple emissions remain
 * byte-identical.
 */
export function groupBinaryOperand(operand: ParsedExpr, emitted: string): string {
  return operand.kind === 'binary' || operand.kind === 'logical' || operand.kind === 'conditional'
    ? `(${emitted})`
    : emitted
}

/**
 * Wrap an emitted unary-minus OPERAND in parentheses where the target's
 * prefix `-` would otherwise bind to only part of it (#3474): a compound
 * operand for the reason {@link groupBinaryOperand} gives (`-(a + b)`
 * re-emitted as `-a + b`), and a nested unary operand, since `--x` is a
 * decrement in PHP and Perl. A leaf operand stays unwrapped.
 */
export function groupUnaryOperand(operand: ParsedExpr, emitted: string): string {
  return operand.kind === 'unary' ? `(${emitted})` : groupBinaryOperand(operand, emitted)
}

/**
 * Split an `object-literal`'s (order-preserving) `properties` into rendered
 * SEGMENTS an adapter's `objectLiteral()` folds with its own merge idiom
 * (#2696 Step 2): each maximal run of consecutive `prop` entries collapses
 * into ONE literal (via `literalOf`), and each `spread` entry becomes its
 * own segment (its emitted source expression) — so `{ a: 1, b: 2, ...t, c: 3
 * }` yields `[literal({a,b}), emit(t), literal({c})]`, in source order.
 *
 * A caller with NO spread entries at all should keep its pre-#2696 single
 * `literalOf(properties)` call instead of this (this always returns at
 * least one segment, but a caller folding 1-segment output through a merge
 * call — `array_merge(x)`, `{}.merge(x)` — would be needlessly indirect
 * for the common spread-free case).
 *
 * Shared here (not duplicated per adapter) because the grouping itself is
 * backend-neutral structure — only `literalOf` (the target language's
 * literal syntax) and the fold (the target language's merge idiom) are
 * adapter-specific.
 */
export function groupObjectLiteralSegments(
  properties: readonly ObjectLiteralProperty[],
  literalOf: (run: ReadonlyArray<Extract<ObjectLiteralProperty, { kind: 'prop' }>>) => string,
  emit: (e: ParsedExpr) => string,
): string[] {
  const segments: string[] = []
  let run: Extract<ObjectLiteralProperty, { kind: 'prop' }>[] = []
  const flushRun = () => {
    if (run.length > 0) {
      segments.push(literalOf(run))
      run = []
    }
  }
  for (const p of properties) {
    if (p.kind === 'spread') {
      flushRun()
      segments.push(emit(p.expr))
    } else {
      run.push(p)
    }
  }
  flushRun()
  return segments
}

/**
 * The receiver of a zero-arg, non-optional `recv.toString()` call, which
 * stringifies as `String(recv)` does; `null` for any other expression. A
 * radix argument (`n.toString(16)`) and an optional call (`x?.toString()`,
 * `undefined` for a nullish receiver where `String` gives `'undefined'`)
 * are not this shape.
 */
export function asToStringCall(expr: ParsedExpr): ParsedExpr | null {
  if (expr.kind !== 'call' || expr.args.length !== 0) return null
  const callee = expr.callee
  if (callee.kind !== 'member' || callee.computed || callee.optional || callee.property !== 'toString') return null
  return callee.object
}

/**
 * The plan `emitParsedExpr` hands an emitter method for `expr`: decided by
 * `planPrimitive` from the emitter's own typing and native-safe table.
 */
export function primitivePlanFor(expr: ParsedExpr, emitter: Pick<ParsedExprEmitter, 'primitives'>): PrimitivePlan | null {
  // The two kinds that are mostly not primitive operations skip the typing.
  if (expr.kind === 'literal' && expr.literalType !== 'number') return null
  if (expr.kind === 'member' && !expr.computed) return null
  return planPrimitive(expr, emitter.primitives.typing(), emitter.primitives.nativeSafe)
}

/**
 * Single point of dispatch from `ParsedExpr.kind` to the adapter's
 * method. Adapters call this once at their entry point; the recursion
 * threads the `emit` callback for child nodes.
 *
 * The `assertNever` default arm makes adding a new `ParsedExpr.kind`
 * a TS compile error here — and, transitively, in every adapter that
 * hasn't extended its `ParsedExprEmitter` implementation.
 */
export function emitParsedExpr(
  expr: ParsedExpr,
  emitter: ParsedExprEmitter,
  sites?: ReadonlyMap<ParsedExpr, PrimitivePlan>,
): string {
  const rendered = dispatchParsedExpr(expr, emitter, sites)
  const plan = sites?.get(expr)
  return plan?.mode === 'helper' && emitter.booleanValue ? emitter.booleanValue(rendered, plan) : rendered
}

/**
 * {@link emitParsedExpr} for `expr` read as a value that leaves the
 * expression (a child prop, a stored seed, a `JSON.stringify` argument, a
 * displayed text child): every boolean its value can be is spelled through
 * the boolean-value plan `booleanValueSites` decides (#3824 step 5).
 */
export function emitParsedValue(expr: ParsedExpr, emitter: ParsedExprEmitter): string {
  return emitParsedExpr(expr, emitter, booleanValueSites(expr, emitter.primitives.nativeSafe))
}

/**
 * The ToString plans of a template literal's parts, for
 * {@link ParsedExprEmitter.templateLiteral}: null for a string part.
 */
export function templatePartPlans(parts: readonly TemplatePart[], emitter: Pick<ParsedExprEmitter, 'primitives'>): (PrimitivePlan | null)[] {
  const typing = emitter.primitives.typing()
  return parts.map(p => (p.type === 'expression' ? planToString(p.expr, typing, emitter.primitives.nativeSafe) : null))
}

/**
 * `expr` with the nil-reading rewrite applied to its own operands
 * (`rewriteNilReadings`, #3824 step 4), in the emitter's scope. Only the
 * kinds whose coercion the rewrite reads take the typing.
 */
export function withNilReadings(expr: ParsedExpr, emitter: Pick<ParsedExprEmitter, 'primitives'>): ParsedExpr {
  if (expr.kind !== 'binary' && expr.kind !== 'unary' && expr.kind !== 'template-literal') return expr
  return rewriteNilReadings(expr, emitter.primitives.typing())
}

/**
 * A `binary` node. A nil test (a target that carries `undefined`) goes to
 * the emitter's `nilTest`; an emitter without one refuses it here, so no
 * emitter's own `==` lowering sees it.
 */
function dispatchBinary(
  expr: Extract<ParsedExpr, { kind: 'binary' }>,
  emitter: ParsedExprEmitter,
  emit: (e: ParsedExpr) => string,
): string {
  const plan = primitivePlanFor(expr, emitter)
  if (plan?.op === 'nil-test' && plan.mode === 'helper' && emitter.nilTest) {
    const operand = nilTestOperand(expr.left, expr.right, emitter.primitives.typing())
    return emitter.nilTest(plan.helper as NilTestHelper, expr.op === '!==' || expr.op === '!=', operand, emit)
  }
  refuseUnspelledNilTest(plan)
  return emitter.binary(expr.op, expr.left, expr.right, emit, plan)
}

/**
 * A callback's arrow with the nil-reading rewrite run over its whole body:
 * the body reaches the runtime evaluator (or the adapter's own predicate
 * form) without passing through {@link emitParsedExpr} node by node.
 */
function withNilReadingBody(
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
  emitter: Pick<ParsedExprEmitter, 'primitives'>,
): Extract<ParsedExpr, { kind: 'arrow' }> {
  const inner = emitter.primitives.typing().enterCallback(arrow.params)
  return rewriteArrow(arrow, child => rewriteNilReadingsDeep(child, inner))
}

function dispatchParsedExpr(
  original: ParsedExpr,
  emitter: ParsedExprEmitter,
  sites: ReadonlyMap<ParsedExpr, PrimitivePlan> | undefined,
): string {
  const emit = (child: ParsedExpr): string => emitParsedExpr(child, emitter, sites)
  // The nil-reading rewrite runs wherever the plan runs: each operand whose
  // nil Phase 1 can read is made non-nil before the node is planned.
  const expr = withNilReadings(original, emitter)
  switch (expr.kind) {
    case 'identifier':
      return emitter.identifier(expr.name)
    case 'literal':
      return emitter.literal(expr.value, expr.literalType, primitivePlanFor(expr, emitter))
    case 'call': {
      // #2843: a registered lowering plugin's call wins in EVERY value
      // position this dispatcher reaches, not only an adapter's own
      // top-level conversion entry point — see `LoweringEmitter`'s doc.
      // First-match-wins; a matched node whose `render` declines (helper id
      // this adapter has no mapping for) falls through to the ordinary
      // dispatch below, same as an unmatched call.
      if (emitter.lowering) {
        for (const matcher of emitter.lowering.matchers) {
          const node = matcher(expr.callee, expr.args)
          if (!node) continue
          const rendered = emitter.lowering.render(node, emit)
          if (rendered !== null) return rendered
          break
        }
      }
      // `x.toString()` is `String(x)` (#3621): every adapter registers the
      // `String` template primitive, while a zero-arg method call on a
      // non-global reaches `call()`'s getter fallback, which reads the
      // callee `x.toString` as a property and drops the call.
      const toStringReceiver = asToStringCall(expr)
      if (toStringReceiver) {
        return emitter.call({ kind: 'identifier', name: 'String' }, [toStringReceiver], emit)
      }
      // A higher-order callback call (`arr.filter(p)` / `arr.sort(cmp)` / …)
      // routes to the dedicated `callbackMethod` arm; any other call is generic.
      const cb = asCallbackMethodCall(expr)
      if (cb) {
        // A comparator-less sort of a name (`L.toSorted()`) also reads the
        // method as a member and drops the text: on a literal const that read
        // is refused (the prototype holds the key), and no template binds the
        // const in a loop source, which would otherwise render an empty list.
        // A longer chain is not read this way: emitting it twice would repeat
        // the statements some adapters hoist for it.
        if (expr.args.length === 0 && (cb.object.kind === 'identifier' || cb.object.kind === 'member')) {
          emit({ kind: 'member', object: cb.object, property: cb.method, computed: false, optional: false })
        }
        const emitOperand = arrayReceiverEmitter(cb.object, emitter, emit)
        return emitter.callbackMethod(cb.method, cb.object, withNilReadingBody(cb.arrow, emitter), cb.args, emitOperand)
      }
      return emitter.call(expr.callee, expr.args, emit)
    }
    case 'member':
      return emitter.member(expr.object, expr.property, expr.computed, expr.optional, emit, primitivePlanFor(expr, emitter))
    case 'index-access':
      return emitter.indexAccess(expr.object, expr.index, emit, primitivePlanFor(expr, emitter))
    case 'binary':
      return dispatchBinary(expr, emitter, emit)
    case 'unary': {
      // `-1.5` is the literal `-1.5` (#3824 step 6): a unary minus over a
      // non-zero number literal is spelled as the literal it folds into.
      const folded = foldNegatedNumberLiteral(expr)
      if (folded) return emitter.literal(folded.value, 'number', primitivePlanFor(folded, emitter))
      return emitter.unary(expr.op, expr.argument, emit, primitivePlanFor(expr, emitter))
    }
    case 'logical':
      return emitter.logical(expr.op, expr.left, expr.right, emit, primitivePlanFor(expr, emitter))
    case 'conditional':
      return emitter.conditional(expr.test, expr.consequent, expr.alternate, emit, primitivePlanFor(expr, emitter))
    case 'template-literal':
      return emitter.templateLiteral(expr.parts, emit, templatePartPlans(expr.parts, emitter))
    case 'arrow':
      return emitter.arrow(expr.params, expr.body, emit)
    case 'regex':
      return emitter.regex(expr.raw)
    case 'array-literal':
      return emitter.arrayLiteral(expr.elements, emit)
    case 'object-literal':
      return emitter.objectLiteral(expr, emit)
    case 'array-method':
      return dispatchArrayMethod(expr, emitter, emit)
    case 'unsupported':
      return emitter.unsupported(expr.raw, expr.reason)
    default: {
      const _exhaustive: never = expr
      throw new Error(
        `emitParsedExpr: unhandled ParsedExpr kind ${(_exhaustive as { kind: string }).kind}`,
      )
    }
  }
}

/** Preserve boolean elements, including those nested in a literal array. */
function arrayReceiverEmitter(
  receiver: ParsedExpr,
  emitter: ParsedExprEmitter,
  emit: (expr: ParsedExpr) => string,
): (expr: ParsedExpr) => string {
  if (receiver.kind !== 'array-literal') return emit
  // Record lists keep the adapter's existing field representation.
  if (receiver.elements.length > 0 && receiver.elements.every(element => element.kind === 'object-literal')) return emit
  return expr => emitParsedValue(expr, emitter)
}

function dispatchArrayMethod(
  expr: Extract<ParsedExpr, { kind: 'array-method' }>,
  emitter: ParsedExprEmitter,
  emit: (expr: ParsedExpr) => string,
): string {
  const emitOperand = arrayReceiverEmitter(expr.object, emitter, emit)
  if (expr.method === 'flat') {
    return emitter.flatMethod(
      expr.object,
      expr.depthExpr ? { expr: expr.depthExpr } : expr.flatDepth,
      emitOperand,
    )
  }
  return emitter.arrayMethod(expr.method, expr.object, expr.args, emitOperand)
}
