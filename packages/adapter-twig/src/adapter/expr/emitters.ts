/**
 * ParsedExpr → Twig emitters for the Twig template adapter.
 *
 * Ported from `packages/adapter-jinja/src/adapter/expr/emitters.ts`
 * (`JinjaFilterEmitter` / `JinjaTopLevelEmitter`). Two `ParsedExprEmitter`
 * implementations:
 *
 *   - `TwigFilterEmitter` — filter/predicate context (loop param + local
 *     aliases + bare identifier signal fallback); self-contained, reads no
 *     adapter state.
 *   - `TwigTopLevelEmitter` — top-level / per-render-var context; depends on
 *     the adapter only through the narrow `TwigEmitContext` seam.
 *
 * Divergences from the Jinja port, documented at their definition site below:
 *
 *   1. **Symbolic ternary, not word-based `if`/`else`.** Twig has no
 *      `X if T else Y` inline-conditional form — `logical`'s `&&`/`||`
 *      lowering and `conditional`'s ternary lowering both emit `(T ? A : B)`
 *      instead of Jinja's `(A if T else B)`. The JS-truthy condition-TEST
 *      wrapping itself (divergence 2 below) is unaffected — only the
 *      surrounding punctuation changes.
 *   2. **JS-truthy condition wrapping** (`truthyTest`) — unchanged from the
 *      Jinja port: PHP truthiness diverges from JS (`'0'` is PHP-falsy,
 *      JS-truthy; empty arrays are PHP-falsy, JS-truthy for both `[]` and
 *      `{}`). Every condition-TEST position (`!x`, the left operand of
 *      `&&`/`||`, a ternary's test) routes through the shared
 *      `bf.truthy(...)` runtime helper unless the operand is structurally
 *      already boolean-shaped (the primitive plan's `boolean` proof, #3824). `&&`/`||` still
 *      return the ORIGINAL operand VALUE (not a coerced bool) on the taken
 *      branch — matching JS `a || b` returning `a` itself — only the BRANCH
 *      TEST uses `bf.truthy`. The runtime's `bf_js_or` / `bf_js_and` filters
 *      take the right operand as an arrow function (see `spellLogical`), so
 *      each operand is rendered and evaluated once (#3824).
 *   3. **`??` is the runtime's `bf_js_nullish` filter, never Twig's own
 *      `??`.** JS `undefined` is the runtime's `Barefoot\Undefined` object
 *      (`bf.undefined()`, #3848 U6), which Twig's `??` (an `isset` test)
 *      treats as set, so `l ?? r` is `(l)|bf_js_nullish((__bf_lazy) => r)`:
 *      `l` evaluated once, `r` called only when `l` is `null` or
 *      `undefined` (`nullishCoalesce`). Every other nil test a template makes
 *      goes through `bf.is_nullish` / `bf.is_null` / `bf.is_undefined`, never
 *      Twig's `is null` / `is defined` / `??`.
 *   4. **`===`/`!==` route through `bf.eq`/`bf.neq`, never Twig's own
 *      `==`/`!=`.** Twig's `==` compiles to PHP's loose `==` (`'1' == 1` is
 *      `true` — wrong for JS strict equality), and Twig's `is same as` test
 *      (PHP `===`) is ALSO wrong the other direction (`1 === 1.0` is
 *      `false` in PHP, but JS has one number type — `1 === 1.0` is `true`).
 *      `bf.eq`/`bf.neq` are the ONE shared JS-strict-equality
 *      implementation (mirrored by the Evaluator's `_strict_eq`), so binary
 *      `===`/`!==` ALWAYS lower to a function call here, unlike Jinja/Kolon
 *      where `==`/`!=` sufficed as an infix operator.
 *   5. **No Twig lambda for the predicate-callback fallback.** Same
 *      reasoning as the Jinja port: `TwigTopLevelEmitter` uses ONE mechanism
 *      for every higher-order callback (the evaluator-JSON `*_eval`
 *      payload). When `serializeParsedExpr` refuses the body, the call
 *      surfaces `BF101` instead of silently degrading — `.sort`/`.toSorted`
 *      is the one exception, whose non-lambda STRUCTURED fallback (`bf.sort`
 *      with a `{keys: […]}` descriptor) survives the port unchanged.
 *      `TwigFilterEmitter` (the loop `.filter().map()` INLINE predicate,
 *      rendered as a plain boolean expression, never a lambda) is otherwise
 *      unaffected and still used for that path plus the filter-predicate
 *      entry point `_renderTwigFilterExprPublic`.
 */

import {
  arithmeticHelper,
  groupBinaryOperand,
  groupUnaryOperand,
  literalMemberIndex,
  groupObjectLiteralSegments,
  type ParsedExprEmitter,
  type PrimitivePlan,
  type PrimitiveInputs,
  type NativeSafeTable,
  type OperandTyping,
  primitivesAt,
  spellTest,
  EMPTY_OPERAND_TYPING,
  BindingScope,
  type ArrayMethod,
  type LiteralType,
  type ParsedExpr,
  type ObjectLiteralProperty,
  type FlatDepth,
  type TemplatePart,
  identifierPath,
  matchSearchParamsMethodCall,
  type LoweringEmitter,
  type LoweringNode,
  queryHrefArgs,
  isValidHelperId,
  lowerCallbackMethod,
  emitCallbackEval,
  nestedCallbackRefusal,
  filterPredicateShapeRefusal,
  isUnloweredCall,
  isRootPropsObject,
  PROPS_OBJECT_IDENTIFIER,
  propsObjectIdentifier,
  unloweredCallRefusal,
  type CallbackLoweringOptions,
  type StringNameTest,
  type NilTestHelper,
  type ScopedOperandTyping,
  operandFacts,
  isNeverNil,
  isNativePlan,
  relationalHelper,
  strictEqSpelling,
  isNativeToNumber,
  numberLiteralSpelling,
  plusSpelling,
  needsToString,
  staticIndexKey,
} from '@barefootjs/jsx'

import type { TwigEmitContext } from '../emit-context.ts'
import { TWIG_TEMPLATE_PRIMITIVES } from '../lib/constants.ts'
import { twigIdent, twigStringLiteral, twigHashKey } from '../lib/twig-naming.ts'
import {
  renderArrayMethod,
  renderSortMethod,
  renderFlatMethod,
  EVAL_SPELLING,
} from './array-method.ts'

// The display name BF101 uses; a native predicate form does not exist here.
export const CALLBACK_LOWERING: CallbackLoweringOptions = { adapterName: 'Twig' }

/**
 * The (op, proof) pairs this adapter spells with its native operator
 * (`spec/js-primitive-semantics.md`; the plan's `NativeSafeTable`). Step 0
 * of #3824: filled so the plans describe today's output, not yet narrowed to
 * what the `primitives/` vectors pin. `primitive-plan-cross-adapter.test.ts`
 * holds every emission to it, with the positions that still decide on their
 * own listed there.
 */
export const NATIVE_SAFE: NativeSafeTable = {
  // The runtime carries JS `undefined` (`Barefoot\Undefined`,
  // `bf.undefined()`) apart from `null` (PHP `null`)
  // (spec/js-undefined-value.md). `Undefined` is a PHP object:
  // truthy under Twig's own `if` and "set" for Twig's `??` / `is null` /
  // `is defined`, so no emission tests a JS value natively: a test goes
  // through `bf.truthy` unless the operand is a proven boolean, and a nil
  // test, a `??` and an attribute omission through `bf.is_nullish` /
  // `is_null` / `is_undefined`.
  'to-boolean': ['boolean'],
  // A unary `+` is native only over a proven number, `to_number` otherwise
  // (#3824 step 3). Binary `-` / `*` are native over two proven numbers and
  // take the runtime's `sub` / `mul` otherwise (`spellNumericBinary`).
  'to-number': ['number-pair', 'number'],
  // A `+` is native over two proven numbers and over a proven string (the
  // host's concatenation, the other operand through `to_string`); anything
  // else takes the runtime's JS `+` (`plus`; #3824 step 4, pinned by the
  // `primitives/plus` vectors). Past 2^53 an integer `+` may differ from IEEE
  // double addition: an accepted gap ("Decisions" (5)).
  plus: ['number-pair', 'string'],
  // A template-literal part or concatenation operand is itself only when it
  // is a proven string; anything else takes `to_string` (#3824 step 4).
  'to-string': ['string'],
  // Always the runtime's `eq` / `neq`: the host's `==` is loose and its
  // `===` tells an integer from a float (#3824 step 8). Operands proven of
  // different types fold to a constant.
  'strict-eq': [],
  // Native only over two proven numbers; any other pair takes the runtime's
  // JS Abstract Relational Comparison (`lt` / `le` / `gt` / `ge`; #3824
  // step 3, pinned by the `primitives/lt` … `ge` vectors).
  relational: ['number-pair'],
  // A unary minus over a non-zero literal folds into the literal; any other
  // operand takes `neg`, which keeps the sign of zero. A literal is native
  // only as a safe integer; `number('<JS spelling>')` otherwise, and `-0` is
  // `neg(0)` (#3824 step 6, pinned by the `primitives/number` vectors).
  neg: [],
  'number-literal': ['safe-integer'],
  // Always the runtime's `bf_js_nullish` filter (#3839), which renders each
  // operand of a chain once. A `non-nil` proof does not fold `l ?? r` to `l`
  // here: a host that leaves a typed value unset (a dependent destructure
  // default over an omitted prop) still reaches the template as `UNDEF`.
  nullish: [],
  get: [],
  // A comparison, `!` and a boolean literal are host booleans already (#3824 step 5).
  'boolean-value': ['boolean'],
}

/**
 * Spell the ToBoolean plan of a condition-TEST position (#3824 step 1): the
 * rendered test as is when the plan is native (the operand is a proven
 * `boolean` and this adapter's `NATIVE_SAFE['to-boolean']` claims it),
 * through `bf.truthy(...)` otherwise. See the file header (divergence 2). The
 * `!`, `&&`, `||` and `?:` emitters below receive the plan from
 * `emitParsedExpr`; the adapter's IR-level `if` / loop-filter conditions
 * compute it with `planTest`.
 */
export function truthyTest(plan: PrimitivePlan | null, rendered: string): string {
  return spellTest(plan, rendered, (r) => `bf.truthy(${r})`)
}

/**
 * JS `l && r` / `l || r` in a value position, which yield one of their
 * operands (#3824). When the plan proves `l` a boolean, a ternary over `l`
 * itself (`l ? r : false`, `l ? true : r`; Twig's `and` / `or` yield a
 * boolean, not `r`). Otherwise the runtime's `bf_js_or` / `bf_js_and` filters
 * (`Barefoot\BarefootExtension`), which test `l` by JS truthiness and call the
 * arrow function holding `r` only when JS evaluates it. Twig compiles its own
 * `?:` / `??` to PHP that repeats the left operand, so a chain spelled through
 * them would grow exponentially; here each operand is rendered and evaluated
 * once. Filters rather than `bf` methods: Twig takes an arrow as a method
 * argument only since 3.15. A filter binds tighter than any operator, hence
 * the parentheses around `l`; the arrow comes from `lazyOperand`.
 */
function spellLogical(op: '&&' | '||', plan: PrimitivePlan | null, l: string, r: string): string {
  if (truthyTest(plan, l) === l) return op === '&&' ? `(${l} ? ${r} : false)` : `(${l} ? true : ${r})`
  return `((${l})|bf_js_${op === '&&' ? 'and' : 'or'}(${lazyOperand(r)}))`
}

/**
 * The right operand `r` (already Twig) as the arrow function a lazy filter
 * (`bf_js_or`, `bf_js_and`, `bf_js_nullish`) calls only when JS evaluates
 * `r`. Twig has no zero-parameter arrow, so the arrow takes one unused
 * parameter, and Twig binds that parameter over the context inside the body:
 * a parameter that shares a name with a variable `r` reads (a prop named
 * `__bf_lazy`) would replace it (#3839). The parameter is therefore the
 * first of `__bf_lazy`, `__bf_lazy_1`, … that does not occur anywhere in the
 * text of `r`. Every context variable the adapter's Twig reads is spelled
 * by its name in that text (it never builds a variable name at render
 * time), so a name absent from the text cannot be one `r` reads. The text is
 * the right thing to test rather than the source expression: a renamed
 * binding (`{ __bf_lazy: v }`) is written under its prop name.
 */
function lazyOperand(r: string): string {
  let param = '__bf_lazy'
  for (let i = 1; r.includes(param); i++) param = `__bf_lazy_${i}`
  return `(${param}) => ${r}`
}

/**
 * `props.x` on a bare-props-form component flattens to the bare context var
 * the SSR caller binds each prop to (props arrive as individual top-level
 * context entries, not a nested `props` hash). Single door for BOTH
 * `member()` emitters below (#2886) — `TwigFilterEmitter` lacked this
 * decision entirely (#2879's cross-adapter follow-up), silently reaching
 * `props.x`, where `props` is null in the predicate's context (silent —
 * every row is kept instead of filtered). Returns null for any other
 * receiver so callers fall through to their generic member lowering —
 * `props.a.b` flattens only the inner hop.
 */
function flattenPropsMember(
  object: ParsedExpr,
  property: string,
  isBound: (name: string) => boolean,
  propsObject: string,
): string | null {
  // A `props` a binding shadows (`isBound`) is that binding, not the
  // component's props object (#3693).
  if (isRootPropsObject(object, isBound, propsObject)) return twigIdent(property)
  return null
}

/**
 * Lowering for the predicate body of a filter / every / some / find, plus the
 * same shape used by the loop-hoist `.filter().map()` inline condition.
 * Higher-order predicates are emitted using Twig's own scalar comparison
 * operators.
 *
 * NOTE: Twig has no `[x for x in … if …]`-as-expression form usable inline
 * here (a comprehension is a value producer, not a boolean test), so a
 * nested higher-order call (`x.tags.filter(...)`, `other.some(...)`) inside
 * a predicate has no faithful scalar lowering here either — same BF101
 * surfacing as the Jinja port (#2038) instead of silently degrading to the
 * callback's receiver.
 */
/**
 * Spell a `+` plan (#3824 step 4) over grouped operands: Twig's `+` over two
 * proven numbers; the host's concatenation when one operand is a proven
 * string, the other through the runtime's JS `String()` (`to_string`), since
 * the host would convert it with its own spelling; the runtime's JS `+`
 * (`plus`) otherwise.
 */
function spellPlus(plan: PrimitivePlan | null, l: string, r: string): string {
  const spelled = plusSpelling(plan)
  if (spelled.kind === 'add') return `${l} + ${r}`
  if (spelled.kind === 'plus') return `bf.plus(${l}, ${r})`
  const [ls, rs] = spelled.stringify
  return `${ls ? `bf.to_string(${l})` : l} ~ ${rs ? `bf.to_string(${r})` : r}`
}

/**
 * JS `undefined` in a template: the runtime's `Barefoot\Undefined`, which
 * the `bf` object exposes as `bf.undefined()` (spec/js-undefined-value.md,
 * rollout step U6). Twig's `null` is JS `null`.
 */
export const TWIG_UNDEFINED = 'bf.undefined()'

/**
 * Spell a nil-test plan (`x === null` / `x === undefined` / `x == null`,
 * `spec/js-undefined-value.md` "Decisions" (7)) through the runtime's
 * `is_null` / `is_undefined` / `is_nullish`. Never Twig's own `is null` /
 * `is defined`, which read `UNDEF` as a value.
 */
function spellNilTest(helper: NilTestHelper, negated: boolean, operand: string): string {
  const test = `bf.${helper}(${operand})`
  return negated ? `not ${test}` : test
}

/**
 * Spell a binary `-` / `*` plan: Twig's own operator when the plan is native
 * (two proven numbers), the runtime's JS ToNumber arithmetic (`bf.sub` /
 * `bf.mul`) when it names the helper, as it does for an operand that may be
 * `UNDEF` (PHP's `-` throws on an object) or `null`. Null for any other
 * operator.
 */
function spellNumericBinary(op: string, plan: PrimitivePlan | null, l: string, r: string): string | null {
  if (op !== '-' && op !== '*') return null
  if (plan?.mode === 'helper' && (plan.helper === 'sub' || plan.helper === 'mul')) return `bf.${plan.helper}(${l}, ${r})`
  return `${l} ${op} ${r}`
}

/**
 * A non-computed member read `obj.k` (#3848 U6). JS reads a key the object
 * does not have as `undefined`, Twig's `.k` as `null` (JS `null`), so a
 * field Phase 1 does not prove present (optional, nullable or untyped) reads
 * through the runtime's `bf.index`, which gives `UNDEF` on a miss. A field
 * the declared type proves present and non-nil keeps the native `.k` read. A
 * `?.`-written read is `bf.get_opt`, `undefined` over a nullish receiver.
 */
function memberRead(
  object: ParsedExpr,
  property: string,
  optional: boolean,
  receiver: string,
  typing: ScopedOperandTyping,
): string {
  const key = twigStringLiteral(property)
  if (optional) return `bf.get_opt(${receiver}, ${key})`
  const facts = operandFacts({ kind: 'member', object, property, computed: false, optional: false }, typing)
  return isNeverNil(facts) ? `${receiver}.${property}` : `bf.index(${receiver}, ${key})`
}

/**
 * `x.length` through `bf.length`. An optional-chained `x?.length` yields
 * JS's `undefined` (`bf.undefined()`) for a nullish receiver instead of
 * `bf.length`'s `0`, so a bare read renders empty and a `??` fallback takes
 * over (#3332). `0`, `''` and `[]` receivers still read their length.
 */
function optionalLength(receiver: string, optional: boolean): string {
  const read = `bf.length(${receiver})`
  return optional ? `(bf.is_nullish(${receiver}) ? ${TWIG_UNDEFINED} : ${read})` : read
}

/**
 * JS `l ?? r`: the runtime's `bf_js_nullish` filter, which receives `l`
 * evaluated once and `r` as a closure it calls only when `l` is `null` or
 * `undefined`, as `bf_js_or` does for `||` (`spellLogical`). Twig's own `??`
 * is an `isset` test, which keeps `UNDEF` (#3848 U6), and `l is null ? r :
 * l` rendered `l` twice, so a chain grew exponentially (#3839). A filter
 * binds tighter than any operator, hence the parentheses around `l`.
 */
function nullishCoalesce(l: string, r: string): string {
  return `((${l})|bf_js_nullish(${lazyOperand(r)}))`
}

/**
 * The operand of JS `!`: its truthiness test, grouped when the test is the
 * operand's own infix text, which this language's `!` / `not` would otherwise
 * bind to only in part (`!(a > b)` read as `(!a) > b`).
 */
function negationOperand(argument: ParsedExpr, plan: PrimitivePlan | null, arg: string): string {
  const test = truthyTest(plan, arg)
  return test === arg ? groupBinaryOperand(argument, arg) : test
}

export class TwigFilterEmitter implements ParsedExprEmitter {
  // The component's operand typing and the predicate's scope, which the
  // primitive plans read (#3824); untyped until the adapter calls `typedBy`.
  private operandTyping: OperandTyping = EMPTY_OPERAND_TYPING
  private operandScope: BindingScope = BindingScope.EMPTY

  get primitives(): PrimitiveInputs {
    return primitivesAt(this.operandTyping, this.operandScope, NATIVE_SAFE)
  }

  /** Type this predicate's operands with the component's `typing` at the predicate's `scope`. */
  typedBy(typing: OperandTyping, scope: BindingScope): this {
    this.operandTyping = typing
    this.operandScope = scope
    return this
  }

  // Plain field declarations + assignment, NOT TS constructor-parameter-
  // property shorthand: Vite's `bundleConfigFile` externalizes any bare
  // (non-relative) import when loading `vite.config.ts` (see
  // `@barefootjs/twig/vite`'s docstring), so this file can be loaded
  // directly by Node's OWN native TypeScript type-stripping (enabled by
  // default since Node 22.18/23.6) rather than esbuild — and Node's
  // strip-only mode does not support parameter properties (`SyntaxError
  // [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]`), only plain type annotations.
  private readonly param: string
  private readonly localVarMap: Map<string, string>
  private readonly isStringName: StringNameTest
  // Records a BF101 for predicate shapes this emitter can only degrade
  // (#2038). Optional so emitter construction stays possible without an
  // adapter; a missing hook keeps the old silent-degrade emit.
  private readonly onUnsupported?: (message: string, reason?: string) => void
  // Whether a binding enclosing the predicate (a loop row) binds `name`.
  private readonly isOuterBound: (name: string) => boolean
  // The component's props object identifier (`BindingScope.propsObject`).
  private readonly propsObject: string

  constructor(
    param: string,
    localVarMap: Map<string, string>,
    isStringName: StringNameTest = () => false,
    onUnsupported?: (message: string, reason?: string) => void,
    isOuterBound: (name: string) => boolean = () => false,
    propsObject: string = PROPS_OBJECT_IDENTIFIER,
  ) {
    this.param = param
    this.localVarMap = localVarMap
    this.isStringName = isStringName
    this.onUnsupported = onUnsupported
    this.isOuterBound = isOuterBound
    this.propsObject = propsObject
  }

  identifier(name: string): string {
    if (name === this.param) return twigIdent(this.param)
    const signal = this.localVarMap.get(name)
    if (signal) return twigIdent(signal)
    // The unbound `undefined` identifier is the constant.
    if (name === 'undefined' && !this.isOuterBound(name)) return TWIG_UNDEFINED
    return twigIdent(name)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return twigStringLiteral(String(value))
    if (literalType === 'boolean') return value ? 'true' : 'false'
    if (literalType === 'null') return 'null'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // A callback param spelled `props` (a `.map((props) => …)` row the
    // filter param was renamed to, #3404) or an enclosing binding of that
    // name (#3693) is that binding, not the component props.
    const flat = flattenPropsMember(object, property, n => n === this.param || this.isOuterBound(n), this.propsObject)
    if (flat !== null) return flat
    // `.length` — route through `bf.length` (handles both array element
    // count and string char count, JS-compatibly). Twig's builtin
    // `|length` filter also faults trying to match JS semantics for every
    // input shape, so route through the runtime uniformly.
    if (property === 'length') return optionalLength(emit(object), optional)
    // Attribute / hash-key access — Twig `.` resolves array keys, object
    // properties, and getter methods transparently; a field not proven
    // present reads through `bf.index` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, emit(object), this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // NOT `[]` — Twig compiles bracket syntax as ARRAY_CALL, which
    // returns null against a PHP object receiver and never falls back
    // to property access; it is NOT polymorphic (that was this
    // comment's previous, incorrect claim — the polymorphic form is
    // `.`, used by `member()` above, which is the actual source of the
    // confusion). Props cross into PHP as `stdClass` (`json_decode`
    // without assoc), so loop rows are objects, and a dynamic-key
    // access (`tone[k]`) needs a runtime-polymorphic accessor rather
    // than a compile-time guess about the key's shape (#2491). Twig's
    // built-in `attribute()` function IS that accessor: verified to
    // resolve stdClass properties, assoc-array keys, and numeric list
    // indices identically to `.`. #1897 (data-table's
    // `selected()[index]`) still works — `attribute()` is a strict
    // superset of `[]` for that numeric-index case. `attribute()` truncates
    // a float key, though (`xs[1.1]` read `xs[1]`), so the read goes
    // through the runtime's `bf.index`, the same single-level own-key
    // lookup over stdClass / arrays / null, with JS's key names (#3744).
    return `bf.index(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // Signal getter calls: filter() → filter
    if (callee.kind === 'identifier' && args.length === 0) {
      return twigIdent(callee.name)
    }
    return emit(callee)
  }

  unary(op: string, argument: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    if (op === '!') return `not ${negationOperand(argument, plan, emit(argument))}`
    if (op === '-') {
      const arg = emit(argument)
      return negate(plan, arg, () => `-${groupUnaryOperand(argument, arg)}`)
    }
    return toNumber(plan, argument, emit(argument))
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    const l = groupBinaryOperand(left, emit(left))
    const r = groupBinaryOperand(right, emit(right))
    // See the file header, divergence 4: Twig's `==`/`!=` are PHP loose
    // equality — NEVER emit them for JS `===`/`!==`. `bf.eq`/`bf.neq` are
    // the one shared JS-strict-equality implementation.
    // Operands proven of different types fold to a constant (#3824 step 8).
    const equality = strictEqSpelling(op, left, right, plan)
    if (equality?.kind === 'const') return equality.value ? 'true' : 'false'
    if (op === '===') return `bf.eq(${l}, ${r})`
    if (op === '!==') return `bf.neq(${l}, ${r})`
    if (op === '+') return spellPlus(plan, l, r)
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `bf.${helper}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `bf.${relational}(${l}, ${r})`
    const numeric = spellNumericBinary(op, plan, l, r)
    if (numeric !== null) return numeric
    const opMap: Record<string, string> = {
      '>': '>', '<': '<', '>=': '>=', '<=': '<=',
    }
    return `${l} ${opMap[op] ?? op} ${r}`
  }

  nilTest(helper: NilTestHelper, negated: boolean, operand: ParsedExpr, emit: (e: ParsedExpr) => string): string {
    return spellNilTest(helper, negated, emit(operand))
  }

  logical(op: '&&' | '||' | '??', left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const l = emit(left)
    const r = emit(right)
    // JS `&&` / `||` yield an operand, each rendered once (`spellLogical`).
    if (op !== '??') return spellLogical(op, plan, l, r)
    // See the file header, divergence 3: the runtime's `bf_js_nullish`.
    return nullishCoalesce(l, r)
  }

  callbackMethod(
    method: string,
    object: ParsedExpr,
    _arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
    _restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // A nested callback method inside a filter predicate has no Twig scalar
    // form. Surface BF101 instead of silently changing predicate semantics
    // (`!other.some(r => …)` collapsing to `!other`).
    const refusal = nestedCallbackRefusal(method, CALLBACK_LOWERING.adapterName)
    this.onUnsupported?.(refusal.message, refusal.suggestion)
    return emit(object)
  }

  arrayLiteral(elements: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    return `[${elements.map(emit).join(', ')}]`
  }

  arrayMethod(
    method: ArrayMethod,
    object: ParsedExpr,
    args: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    return renderArrayMethod(method, object, args, emit)
  }

  flatMethod(
    object: ParsedExpr,
    depth: FlatDepth | { expr: ParsedExpr },
    emit: (e: ParsedExpr) => string,
  ): string {
    return renderFlatMethod(emit(object), depth, emit)
  }

  conditional(_test: ParsedExpr, _consequent: ParsedExpr, _alternate: ParsedExpr, _emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    return this.refuseShape('a conditional (`?:`)')
  }

  templateLiteral(_parts: TemplatePart[]): string {
    return this.refuseShape('a template literal')
  }

  arrow(_params: string[], _body: ParsedExpr): string {
    return this.refuseShape('a standalone arrow function')
  }

  regex(_raw: string): string {
    return this.refuseShape('a regular expression literal')
  }

  unsupported(_raw: string, reason: string): string {
    return this.refuseShape(`an expression with no template form (${reason})`)
  }

  objectLiteral(): string {
    return this.refuseShape('an object literal')
  }

  /**
   * A predicate shape this emitter cannot spell is BF101, never a truthy
   * constant standing in for it (#3534): that rendered every row.
   */
  private refuseShape(shape: string): string {
    const refusal = filterPredicateShapeRefusal(shape, CALLBACK_LOWERING.adapterName)
    this.onUnsupported?.(refusal.message, refusal.suggestion)
    return 'true'
  }
}

/**
 * Lowering for top-level expressions whose identifiers resolve against the
 * Twig template's per-render context vars (signals, props, locals
 * introduced by `{% set x = … %}`). Differs from the filter emitter mainly
 * in
 *   - `conditional` is supported (filter predicates can't return ternaries),
 *   - higher-order methods route through `bf.*` array/evaluator helpers,
 *   - no lambda fallback exists (see the file header, divergence 5).
 */
export class TwigTopLevelEmitter implements ParsedExprEmitter {
  readonly primitives: PrimitiveInputs
  // Plain field + assignment, not a parameter property — see
  // `TwigFilterEmitter`'s constructor comment above for why.
  private readonly ctx: TwigEmitContext

  constructor(ctx: TwigEmitContext) {
    this.ctx = ctx
    this.primitives = { typing: () => ctx._operandTyping(), nativeSafe: NATIVE_SAFE }
  }

  /**
   * Registered-lowering seam (#2843): `emitParsedExpr`'s shared `call` case
   * tries every matcher here BEFORE `call()` itself, so a registered call
   * (the built-in `queryHref`, or any userland plugin) is recognised no
   * matter where it sits in the tree. `render` is what used to live inline
   * in `TwigAdapter.convertExpressionToTwig` before the object-literal
   * support-gate refusal (`checkSupport`'s `call` arm, now itself
   * registry-aware) made the pre-gate special case unnecessary.
   */
  get lowering(): LoweringEmitter {
    return {
      matchers: this.ctx._loweringMatchers,
      render: (node: LoweringNode, emit: (e: ParsedExpr) => string): string | null => {
        // `query` guard-list — `queryHref`-shaped.
        if (node.kind === 'guard-list' && node.helper === 'query') {
          const qArgs = queryHrefArgs(node, emit)
          return `bf.query(${qArgs.join(', ')})`
        }
        // Generic `helper-call` (#2069) — a userland `LoweringPlugin`'s
        // single runtime-helper invocation; `bf.<helper>(args…)` mirrors
        // the `query` helper's own naming convention.
        if (node.kind === 'helper-call' && isValidHelperId(node.helper)) {
          return `bf.${node.helper}(${node.args.map(emit).join(', ')})`
        }
        return null
      },
    }
  }

  identifier(name: string): string {
    // `undefined` nested inside a larger expression tree is the runtime's
    // `UNDEF`, a `null` identifier Twig's `null` (#1897).
    if (name === 'undefined') return TWIG_UNDEFINED
    if (name === 'null') return 'null'
    // Inline a module-scope pure-string const (`const x = 'literal'`) — it
    // never reaches the per-render context, so a bare reference would
    // resolve to Undefined.
    const inlined = this.ctx._resolveModuleStringConst(name)
    if (inlined !== null) return inlined
    // Same for a literal const of any scope (`const totalPages = 5`,
    // #1897 pagination's `Page {currentPage()} of {totalPages}`).
    const literalConst = this.ctx._resolveLiteralConst(name)
    if (literalConst !== null) return literalConst
    return twigIdent(name)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return twigStringLiteral(String(value))
    if (literalType === 'boolean') return value ? 'true' : 'false'
    if (literalType === 'null') return 'null'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // `props.X` reads the root prop even where a loop binding shadows `X`
    // (#3314) — through the alias the loop header assigned — unless a
    // binding shadows `props` itself (#3693).
    if (this.ctx._isRootPropsObject(object)) return twigIdent(this.ctx._rootPropReadName(property))
    // Static property access on a module object-literal const
    // (`variantClasses.ghost`, #1897) resolves at compile time — the
    // generic dot lowering below would reference a context var that
    // doesn't exist server-side and silently resolve to Undefined.
    const element = this.ctx._staticConstMember(object, property)
    if (element !== null) return emit(element)
    if (object.kind === 'identifier') {
      const staticValue = this.ctx._resolveStaticRecordLiteral(object.name, property)
      if (staticValue !== null) return staticValue
    }
    const obj = emit(object)
    // `.length` → `bf.length` (array count or string char count, JS-compat).
    if (property === 'length') return optionalLength(obj, optional)
    // Twig `.` access works for arrays, objects, and getter methods; a field
    // not proven present reads through `bf.index` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, obj, this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // A literal key of a literal const (`QS[-1]`) is a compile-time read (#3813).
    const key = staticIndexKey(index)
    const element = key === null ? null : this.ctx._staticConstMember(object, key)
    if (element !== null) return emit(element)
    // NOT `[]` — see the top-level emitter's `indexAccess` docstring:
    // Twig's bracket syntax compiles to ARRAY_CALL, which does not fall
    // back to property access on a PHP object (`stdClass`) receiver, so
    // it is NOT polymorphic the way `.` is. Route through the built-in
    // `attribute()` function instead, which resolves stdClass
    // properties, assoc-array keys, and numeric list indices uniformly
    // — the runtime-polymorphic accessor a dynamic-key row access
    // (`tone[k]`) needs (#2491). #1897 (data-table's
    // `selected()[index]`) keeps working — `attribute()` is a strict
    // superset of `[]` for that numeric-index case. The read goes through
    // `bf.index` rather than `attribute()`, which truncates a float key
    // (#3744).
    return `bf.index(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // #3144: a zero-arg call to a component-body local bound to an
    // opaque call (`const label = makeLabel(); {label()}`) is NOT a
    // signal getter -- checked before the signal-getter branch below,
    // which would otherwise treat it as one and emit an unbound name.
    if (callee.kind === 'identifier' && args.length === 0 && this.ctx._isOpaqueLocalAccessorCall(callee.name)) {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Twig template lowering — '${callee.name}' is a local bound to an opaque call (not a signal/memo getter), so there is no Twig binding for its result in template scope.`,
        `The reference adapter runs '${callee.name}()' at render time. Add /* @client */ to defer this read to the client, or pre-compute the value in the backend.`,
      )
      return "''"
    }
    // Signal getter: count() → count
    if (callee.kind === 'identifier' && args.length === 0) {
      return twigIdent(callee.name)
    }
    // Env-signal method call (#1922): `searchParams().get('sort')` is a real
    // method call on the per-request `searchParams` reader object, not the
    // generic dot deref `member` would emit. Matches the local import
    // binding (incl. an alias).
    if (this.ctx._searchParamsLocals.size > 0) {
      const sp = matchSearchParamsMethodCall(callee, args, this.ctx._searchParamsLocals)
      if (sp) {
        return `searchParams.${sp.method}(${sp.args.map(emit).join(', ')})`
      }
    }
    // Identifier-path templatePrimitive: `JSON.stringify(x)` / `Math.floor(x)`
    // → `bf.json(x)` / `bf.floor(x)`. Args render recursively through this
    // same emitter. A wrong-arity call records BF101 and returns `''`.
    const path = identifierPath(callee)
    const spec = path ? TWIG_TEMPLATE_PRIMITIVES[path] : undefined
    if (path && spec) {
      if (args.length === spec.arity) {
        return spec.emit(args.map(emit))
      }
      this.ctx._recordExprBF101(
        `templatePrimitive '${path}' expects ${spec.arity} arg(s), got ${args.length}`,
        `Call '${path}' with exactly ${spec.arity} argument(s).`,
      )
      return "''"
    }
    // #2994: any other identifier callee reaching here is a call to an
    // arbitrary JS function by bare name — a module-scope `function`/arrow
    // `const` helper being the repro shape. Zero-arg calls already
    // returned above as signal getters, so this is always a call WITH
    // args. Falling through to `emit(callee)` used to silently resolve the
    // bare name against Twig's undefined-variable semantics (renders
    // empty) and drop every argument. Refuse loudly instead of guessing.
    // No `_boolContext`-style structural exemption here (#3012): scoping
    // the exemption by "is this call's value only consumed for
    // truthiness?" rather than by callee identity let ANY OTHER helper
    // called from a condition/ternary test keep the pre-#2994 broken
    // fallback silently. `isValidElement` — the one caller that
    // legitimately needs to keep working under the degraded fallback
    // (`ui/components/ui/slot`'s `asChild` guard) — is now resolved above
    // as an identity-scoped `templatePrimitive` (`bf.is_element`, backed
    // by the shared BarefootJS PHP runtime's shape-check method), so it
    // never reaches this branch at all. Every other bare-name call
    // refuses here unconditionally, in a boolean-test position or not.
    if (callee.kind === 'identifier') {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Twig template lowering — '${callee.name}' is not a signal getter, a registered template primitive, or a recognised lowering call, so there is no PHP binding for it in template scope.`,
        `A bare-name call to a module-scope helper (or any other JS-only function reference) only exists in the real JS runtime (Hono SSR / CSR) — Twig has no way to invoke it.`,
      )
      return "''"
    }
    // A method outside the catalogue (`s().localeCompare(q)`) has no
    // lowering; read as its callee, the call and its arguments would vanish
    // (#3493). A getter or function-valued prop keeps the callee read.
    if (isUnloweredCall(callee, args, this.ctx._propsObjectName, this.ctx._isGlobalName)) {
      const refusal = unloweredCallRefusal(callee, args, CALLBACK_LOWERING.adapterName)
      this.ctx._recordExprBF101(refusal.message, refusal.suggestion)
      return "''"
    }
    return emit(callee)
  }

  unary(op: string, argument: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    if (op === '!') return `not ${negationOperand(argument, plan, emit(argument))}`
    if (op === '-') {
      // Unary minus applies JS `ToNumber` like binary `-` (#3533).
      const arg = emit(argument)
      const operand = this.coerceUndefinedOperand(op, argument, undefined, arg)
      return negate(plan, operand, () => (operand === arg ? `-${groupUnaryOperand(argument, arg)}` : `-(${operand})`))
    }
    // Unary plus applies JS `ToNumber` too (#3824 step 3).
    return toNumber(plan, argument, this.coerceUndefinedOperand(op, argument, undefined, emit(argument)))
  }

  /** Spell `arithmeticOperandCoercion` (#3474): an `undefined` operand goes
   * through the runtime's JS `Number()`, which maps nil to `NaN` as
   * `ToNumber(undefined)` does (#3390). The native operator already reads a
   * `null` operand as `0`, so that coercion needs no spelling.
   * A string or boolean relational operand that may only be absent
   * (`'undefined-keep'`, #3824 step 3) reads a nil as `NaN` and keeps a
   * present value, which the relational helper converts itself.
   */
  private coerceUndefinedOperand(op: string, expr: ParsedExpr, other: ParsedExpr | undefined, operand: string): string {
    const coercion = this.ctx._arithmeticCoercion(op, expr, other)
    if (coercion === 'undefined-keep') return `(bf.is_nullish(${operand}) ? bf.number('NaN') : ${operand})`
    return coercion === 'undefined' ? `bf.number(${operand})` : operand
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    const l = this.coerceUndefinedOperand(op, left, right, groupBinaryOperand(left, emit(left)))
    const r = this.coerceUndefinedOperand(op, right, left, groupBinaryOperand(right, emit(right)))
    // See the file header, divergence 4: Twig's `==`/`!=` are PHP loose
    // equality — NEVER emit them for JS `===`/`!==`.
    // Operands proven of different types fold to a constant (#3824 step 8).
    const equality = strictEqSpelling(op, left, right, plan)
    if (equality?.kind === 'const') return equality.value ? 'true' : 'false'
    if (op === '===') return `bf.eq(${l}, ${r})`
    if (op === '!==') return `bf.neq(${l}, ${r})`
    if (op === '+') return spellPlus(plan, l, r)
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `bf.${helper}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `bf.${relational}(${l}, ${r})`
    const numeric = spellNumericBinary(op, plan, l, r)
    if (numeric !== null) return numeric
    const opMap: Record<string, string> = {
      '>': '>', '<': '<', '>=': '>=', '<=': '<=',
    }
    return `${l} ${opMap[op] ?? op} ${r}`
  }

  nilTest(helper: NilTestHelper, negated: boolean, operand: ParsedExpr, emit: (e: ParsedExpr) => string): string {
    return spellNilTest(helper, negated, emit(operand))
  }

  logical(op: '&&' | '||' | '??', left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const l = emit(left)
    const r = emit(right)
    // JS `&&` / `||` yield an operand, each rendered once (`spellLogical`).
    if (op !== '??') return spellLogical(op, plan, l, r)
    // See the file header, divergence 3: the runtime's `bf_js_nullish`.
    return nullishCoalesce(l, r)
  }

  callbackMethod(
    method: string,
    object: ParsedExpr,
    arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
    restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // The shared chain (`@barefootjs/jsx`'s `adapters/callback-method.ts`)
    // decides; this emitter only spells the result.
    const recv = emit(object)
    const plan = lowerCallbackMethod(method, arrow, restArgs, CALLBACK_LOWERING, propsObjectIdentifier(this.ctx._propsObjectName))
    switch (plan.kind) {
      case 'eval':
        return emitCallbackEval(plan, recv, emit, EVAL_SPELLING)
      case 'structured-sort':
        return renderSortMethod(recv, plan.comparator)
      case 'refuse':
        this.ctx._recordExprBF101(plan.message, plan.suggestion)
        return "''"
      default:
        // Unreachable: `receiver` needs a method outside `CALLBACK_METHODS`,
        // `native-predicate` an adapter with `nativePredicate`.
        return recv
    }
  }

  arrayLiteral(elements: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    return `[${elements.map(emit).join(', ')}]`
  }

  arrayMethod(
    method: ArrayMethod,
    object: ParsedExpr,
    args: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    return renderArrayMethod(method, object, args, emit)
  }

  flatMethod(
    object: ParsedExpr,
    depth: FlatDepth | { expr: ParsedExpr },
    emit: (e: ParsedExpr) => string,
  ): string {
    return renderFlatMethod(emit(object), depth, emit)
  }

  conditional(
    test: ParsedExpr,
    consequent: ParsedExpr,
    alternate: ParsedExpr,
    emit: (e: ParsedExpr) => string,
    plan: PrimitivePlan | null,
  ): string {
    // See the file header, divergence 1: Twig's symbolic ternary.
    const testStr = truthyTest(plan, emit(test))
    return `(${testStr} ? ${emit(consequent)} : ${emit(alternate)})`
  }

  templateLiteral(parts: TemplatePart[], emit: (e: ParsedExpr) => string, plans: readonly (PrimitivePlan | null)[]): string {
    // `` `n=${count() + 1}` `` → Twig string concatenation (`~`):
    // `'n=' ~ bf.to_string(count + 1)`. Every interpolated (non-string-literal)
    // segment routes through `bf.to_string(...)` (unless its plan proves it a string) before concatenation — Twig's
    // `~` stringifies each operand with PHP's `(string)` cast, which
    // diverges from JS `String(x)` for floats/booleans/null (see
    // `twig-adapter.ts`'s file header, "Stringification").
    const terms: string[] = []
    parts.forEach((part, i) => {
      if (part.type === 'string') {
        if (part.value !== '') {
          terms.push(twigStringLiteral(part.value))
        }
      } else {
        const grouped = groupBinaryOperand(part.expr, emit(part.expr))
        // The runtime's JS ToString unless the plan proves the part a string (#3824 step 4).
        terms.push(needsToString(plans[i] ?? null) ? `bf.to_string(${grouped})` : grouped)
      }
    })
    if (terms.length === 0) return `''`
    // Parenthesised: Twig's `~` binds looser than `??` and the comparison
    // operators, so a bare concat as an operand (`t ?? 'a-' ~ x`) would
    // split at the wrong place.
    return terms.length === 1 ? terms.join('') : `(${terms.join(' ~ ')})`
  }

  arrow(_params: string[], _body: ParsedExpr): string {
    // A bare arrow never stands alone at a render position (it's only
    // meaningful as a callback, handled by `callbackMethod`). Emit the safe
    // empty-string literal so a stray emit can't produce a Twig syntax
    // error.
    return "''"
  }

  regex(_raw: string): string {
    // A bare regex literal has no template-render form — mirror `unsupported`.
    return "''"
  }

  unsupported(_raw: string, _reason: string): string {
    return "''"
  }

  objectLiteral({ properties }: Extract<ParsedExpr, { kind: 'object-literal' }>, emit: (e: ParsedExpr) => string): string {
    // Reachable here in VALUE position (a `.map()` receiver/callback body, an
    // array-literal element, …) since `isSupportedValue` admits an object
    // literal whose every property value is itself supported
    // (expression-parser.ts, `checkSupport`'s `pos` parameter). Emit a Twig
    // hash literal, keyed the same way `objectLiteralToTwigDict` quotes the
    // spread-path literal.
    if (properties.length === 0) return '{}'
    const literalOf = (run: readonly Extract<ObjectLiteralProperty, { kind: 'prop' }>[]) =>
      `{${run.map(p => `${twigHashKey(p.key)}: ${emit(p.value)}`).join(', ')}}`
    if (!properties.some(p => p.kind === 'spread')) {
      return literalOf(properties as Extract<ObjectLiteralProperty, { kind: 'prop' }>[])
    }
    // Spread (`{ ...t, editing: false }`, #2696 Step 2): NOT Twig's own
    // `merge` filter — a spread source that is a `json_decode()`-sourced
    // object prop decodes as `stdClass` (this runtime's canonical JSON-
    // object representation), and Twig's `merge` filter raises `The
    // "merge" filter expects a sequence or a mapping` on a `stdClass`
    // operand. `bf.merge(...)` (BarefootJS.php, shared with Blade's
    // `$bf->merge`) accepts either representation and is variadic +
    // left-to-right override (a later argument's keys win), exactly JS
    // spread's semantics — so ONE call folds any interleaving of
    // `prop`/`spread` entries, one operand per maximal run of `prop`
    // entries (a hash literal, which `bf.merge` also accepts) or per
    // `spread` entry (its source expression, passed straight through).
    const segments = groupObjectLiteralSegments(properties, literalOf, emit)
    return `bf.merge(${segments.join(', ')})`
  }
}

/**
 * Spell a number literal's plan (#3824 step 6): a safe integer as itself,
 * any other literal through the runtime's `number` over its JS spelling
 * (`1e+21`, `1e-7`, `0.1`), and `-0` as `neg(0)`.
 */
export function numberLiteral(value: string | number | boolean | null, plan: PrimitivePlan | null): string {
  if (typeof value !== 'number') return String(value)
  const spelled = numberLiteralSpelling(value, plan)
  if (spelled.kind === 'native') return spelled.text
  return spelled.kind === 'parse' ? `bf.number('${spelled.text}')` : 'bf.neg(0)'
}

/**
 * Spell a unary-minus plan over `operand` (#3824 step 6): the runtime's
 * `neg`, JS `-ToNumber(x)` keeping the sign of zero, unless the plan names
 * the native operator.
 */
function negate(plan: PrimitivePlan | null, operand: string, native: () => string): string {
  return isNativePlan(plan, 'neg') ? native() : `bf.neg(${operand})`
}

/**
 * Spell a unary-`+` plan over `operand` (#3824 step 3): the operand itself
 * when the plan proves it a number, the runtime's JS ToNumber (`to_number`)
 * otherwise. A bare compound operand keeps its grouping, since the parent
 * sees only a `unary` node (`a * +(a - b)`).
 */
function toNumber(plan: PrimitivePlan | null, argument: ParsedExpr, operand: string): string {
  return isNativeToNumber(plan) ? groupBinaryOperand(argument, operand) : `bf.to_number(${operand})`
}
