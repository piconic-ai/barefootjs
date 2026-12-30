/**
 * ParsedExpr → Pebble emitters for the Pebble template adapter.
 *
 * Ported from `packages/adapter-jinja/src/adapter/expr/emitters.ts`
 * (`JinjaFilterEmitter` / `JinjaTopLevelEmitter`), with syntax choices from
 * `packages/adapter-twig/src/adapter/expr/emitters.ts` (`TwigFilterEmitter` /
 * `TwigTopLevelEmitter`) wherever Pebble's confirmed grammar matches Twig's
 * rather than Jinja's — see `pebble-adapter.ts`'s file header for the full
 * confirmed-syntax table this file's choices are drawn from. Two
 * `ParsedExprEmitter` implementations:
 *
 *   - `PebbleFilterEmitter` — filter/predicate context (loop param + local
 *     aliases + bare identifier signal fallback); self-contained, reads no
 *     adapter state.
 *   - `PebbleTopLevelEmitter` — top-level / per-render-var context; depends
 *     on the adapter only through the narrow `PebbleEmitContext` seam.
 *
 * Divergences from the Jinja port, documented at their definition site below.
 * This file's own numbering (1-7) is local to this file, not the same list
 * as `pebble-adapter.ts`'s file header (a different, overlapping set of
 * concerns) — cross-references between the two name the OTHER file
 * explicitly rather than assuming a shared numbering.
 *
 *   1. **Symbolic ternary, not word-based `if`/`else`.** Confirmed: Pebble's
 *      ternary is `cond ? a : b`, not Jinja's `a if cond else b`.
 *      `conditional`'s ternary lowering emits `(T ? A : B)` — same choice
 *      Twig makes, for the same reason (Twig has no word-ternary either).
 *   2. **JS-truthy condition wrapping** (`truthyTest`) — unchanged in
 *      SHAPE from the Jinja/Twig ports: every condition-TEST position (`!x`,
 *      a ternary's test) routes through the
 *      shared `bf.truthy(...)` runtime helper unless the operand is
 *      structurally already boolean-shaped (the primitive plan's `boolean` proof, #3824) — see
 *      `@barefootjs/jsx`'s `adapters/boolean-result.ts`'s file header for why Pebble needs this (its
 *      `{% if %}` truthiness follows the same empty-container-is-falsy
 *      convention as Jinja/Twig, diverging from JS). `&&`/`||` return
 *      the ORIGINAL operand VALUE (not a coerced bool) — matching JS
 *      `a || b` returning `a` itself: they are the runtime's
 *      `JsLogicalExtension` operators, which test the left operand by JS
 *      truthiness and return it or the right one, each rendered once
 *      (#3824); a left operand the plan proves boolean takes a ternary over
 *      itself instead (`spellLogical`).
 *   3. **`??` is NOT Pebble-native — REFUTED during Phase 3 research** (was
 *      previously assumed confirmed; see `pebble-adapter.ts`'s file header).
 *      Pebble has no `??` operator at all: `{{ a ?? b }}` is a template
 *      PARSE ERROR, not a subtly-wrong runtime value. Routed through the
 *      Java runtime's `bf.coalesce(l, r)` helper instead of a native
 *      operator — matching the same defensive pattern as `bf.eq`/`bf.neq`
 *      (divergence 4) and `bf.get` (divergence 6): put an unverified-or-now-
 *      disproven native-operator assumption fully under the Java runtime's
 *      own control rather than emitting syntax Pebble can't parse.
 *   4. **`===`/`!==` route through `bf.eq`/`bf.neq`, never a native Pebble
 *      equality operator.** Same defensive choice Twig makes for PHP's loose
 *      `==` — Pebble's own `==`/`is same as` cross-type-numeric behavior
 *      (e.g. comparing a boxed `Integer` to a `Double`) is unverified here
 *      (no Java runtime exists yet to check against), so `bf.eq`/`bf.neq`
 *      (the ONE shared JS-strict-equality implementation, mirrored by every
 *      sibling adapter's Evaluator) is used unconditionally instead of
 *      trusting an unverified native operator.
 *   5. **No Pebble lambda for the predicate-callback fallback.** Same
 *      reasoning as the Jinja/Twig ports: `PebbleTopLevelEmitter` uses ONE
 *      mechanism for every higher-order callback (the evaluator-JSON
 *      `*_eval` payload). When `serializeParsedExpr` refuses the body, the
 *      call surfaces `BF101` instead of silently degrading — `.sort`/
 *      `.toSorted` is the one exception, whose non-lambda STRUCTURED
 *      fallback (`bf.sort` with a `{keys: […]}` descriptor) survives the
 *      port unchanged. `PebbleFilterEmitter` (the loop `.filter().map()`
 *      INLINE predicate, rendered as a plain boolean expression, never a
 *      lambda) is otherwise unaffected and still used for that path plus the
 *      filter-predicate entry point `_renderPebbleFilterExprPublic`.
 *   6. **Member access uses DOT notation for `.prop` (`obj.prop`), and the
 *      adapter's own `bf.get(obj, key)` runtime helper for a DYNAMIC/computed
 *      index (`obj[expr]`)** — neither Jinja's uniform bracket notation nor
 *      Twig's dot/`attribute()` split. A JS `MemberExpression`'s property
 *      name is always a source-level identifier (`obj.foo`, never
 *      `obj.'foo'`), so — unlike the loop-binding-accessor's destructure
 *      keys, which CAN be non-identifier-shaped — this position never needs
 *      a quoting/bracket fallback at all; dot notation is confirmed to
 *      resolve `Map` keys in Pebble (the runtime represents a JS object as a
 *      `Map<String, Object>`). A genuinely DYNAMIC key (`tone[k]`,
 *      `selected()[index]`) can't use dot notation (no way to splice a
 *      runtime value into a dotted name), and Pebble has no CONFIRMED
 *      `attribute()`-style builtin the way Twig does — so this adapter
 *      routes it through its own `bf.get(receiver, key)` helper instead,
 *      keeping the exact List-index-vs-Map-key resolution fully under the
 *      Java runtime's own control (Phase 3) rather than depending on an
 *      unverified Pebble builtin.
 *   7. **JS `+` on a proven string operand routes through `~`, Pebble's
 *      concat operator**, as the primitive plan names it (#3824 step 4):
 *      `~` calls each operand's raw Java `.toString()` (confirmed during
 *      Phase 3 research: an un-wrapped `null` operand contributes nothing
 *      instead of JS's literal `"null"`, and a whole-valued `Double` prints
 *      `"1.0"` instead of JS `String(1)`'s `"1"`), so the operand that is
 *      not a proven non-nil string goes through the runtime's JS ToString
 *      (`bf.to_string`). Two proven numbers take Pebble's own `+`; any other
 *      `+` the runtime's JS `+` (`bf.plus`).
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
  type LoweringEmitter,
  type LoweringNode,
  type ArrayMethod,
  type LiteralType,
  type ParsedExpr,
  type ObjectLiteralProperty,
  type FlatDepth,
  type TemplatePart,
  identifierPath,
  matchSearchParamsMethodCall,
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

import type { PebbleEmitContext } from '../emit-context.ts'
import { PEBBLE_TEMPLATE_PRIMITIVES } from '../lib/constants.ts'
import { pebbleIdent, pebbleStringLiteral, pebbleHashKey } from '../lib/pebble-naming.ts'
import {
  renderArrayMethod,
  renderSortMethod,
  renderFlatMethod,
  EVAL_SPELLING,
} from './array-method.ts'

// The display name BF101 uses; a native predicate form does not exist here.
export const CALLBACK_LOWERING: CallbackLoweringOptions = { adapterName: 'Pebble' }

/**
 * The (op, proof) pairs this adapter spells with its native operator
 * (`spec/js-primitive-semantics.md`; the plan's `NativeSafeTable`). Step 0
 * of #3824: filled so the plans describe today's output, not yet narrowed to
 * what the `primitives/` vectors pin. `primitive-plan-cross-adapter.test.ts`
 * holds every emission to it, with the positions that still decide on their
 * own listed there.
 */
export const NATIVE_SAFE: NativeSafeTable = {
  // The runtime carries JS `undefined` (`Undefined.INSTANCE`,
  // `bf.undefined()`) apart from `null` (Java `null`)
  // (spec/js-undefined-value.md). `Undefined` is an ordinary
  // Java object: Pebble's own `if` / `not` / `and` / `or` refuse it (loud) and
  // its `is null` / `== null` / `default` read it as a value, so no emission
  // tests a JS value natively: a test goes through `bf.truthy` unless the
  // operand is a proven boolean, and a nil test and an attribute omission
  // through `bf.is_nullish` / `is_null` / `is_undefined`.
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
 * itself (`l ? r : false`, `l ? true : r`; Pebble's `and` / `or` yield a
 * boolean, not `r`). Otherwise the runtime's JsLogicalExtension operators,
 * which test `l` by JS truthiness, return it when it decides the result and
 * evaluate `r` only otherwise, each operand rendered once.
 */
function spellLogical(op: '&&' | '||', plan: PrimitivePlan | null, l: string, r: string): string {
  if (truthyTest(plan, l) === l) return op === '&&' ? `(${l} ? ${r} : false)` : `(${l} ? true : ${r})`
  return `(${l} ${op} ${r})`
}

/**
 * `props.x` on a bare-props-form component flattens to the bare context var
 * the SSR caller binds each prop to (props arrive as individual top-level
 * context entries, not a nested `props` map). Single door for BOTH
 * `member()` emitters below (mirrors the Jinja/Twig #2886/#2879 fix) —
 * returns null for any other receiver so callers fall through to their
 * generic member lowering — `props.a.b` flattens only the inner hop.
 */
function flattenPropsMember(
  object: ParsedExpr,
  property: string,
  isBound: (name: string) => boolean,
  propsObject: string,
): string | null {
  // A `props` a binding shadows (`isBound`) is that binding, not the
  // component's props object (#3693).
  if (isRootPropsObject(object, isBound, propsObject)) return pebbleIdent(property)
  return null
}

/**
 * Lowering for the predicate body of a filter / every / some / find, plus the
 * same shape used by the loop-hoist `.filter().map()` inline condition.
 * Higher-order predicates are emitted using Pebble's own scalar comparison
 * operators.
 *
 * NOTE: Pebble has no `[x for x in … if …]`-as-expression form usable inline
 * here (a comprehension is a value producer, not a boolean test), so a
 * nested higher-order call (`x.tags.filter(...)`, `other.some(...)`) inside
 * a predicate has no faithful scalar lowering here either — same BF101
 * surfacing as the Jinja/Twig ports instead of silently degrading to the
 * callback's receiver.
 */
/**
 * Spell a `+` plan (#3824 step 4) over grouped operands: Pebble's `+` over two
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
 * JS `undefined` in a template: the runtime's `Undefined.INSTANCE`, which
 * the `bf` object exposes as `bf.undefined()` (spec/js-undefined-value.md,
 * rollout step U7). Pebble's `null` is JS `null`.
 */
export const PEBBLE_UNDEFINED = 'bf.undefined()'

/**
 * Spell a nil-test plan (`x === null` / `x === undefined` / `x == null`,
 * `spec/js-undefined-value.md` "Decisions" (7)) through the runtime's
 * `is_null` / `is_undefined` / `is_nullish`. Never Pebble's own `is null` /
 * `== null`, which read `UNDEF` as a value.
 */
function spellNilTest(helper: NilTestHelper, negated: boolean, operand: string): string {
  const test = `bf.${helper}(${operand})`
  return negated ? `not ${test}` : test
}

/**
 * Spell a binary `-` / `*` plan: Pebble's own operator when the plan is
 * native (two proven numbers), the runtime's JS ToNumber arithmetic
 * (`bf.sub` / `bf.mul`) when it names the helper, as it does for an operand
 * that may be `UNDEF` or `null` (Pebble's `-` throws on a non-number). Null
 * for any other operator.
 */
function spellNumericBinary(op: string, plan: PrimitivePlan | null, l: string, r: string): string | null {
  if (op !== '-' && op !== '*') return null
  if (plan?.mode === 'helper' && (plan.helper === 'sub' || plan.helper === 'mul')) return `bf.${plan.helper}(${l}, ${r})`
  return `${l} ${op} ${r}`
}

/**
 * A non-computed member read `obj.k` (#3848 U7). JS reads a key the object
 * does not have as `undefined`, Pebble's `.k` (`Map.get`) as `null` (JS
 * `null`), so a field Phase 1 does not prove present (optional, nullable or
 * untyped) reads through the runtime's `bf.get`, which gives `UNDEF` on a
 * miss. A field the declared type proves present and non-nil keeps the
 * native `.k` read. A `?.`-written read is `bf.get_opt`, `undefined` over a
 * nullish receiver.
 */
function memberRead(
  object: ParsedExpr,
  property: string,
  optional: boolean,
  receiver: string,
  typing: ScopedOperandTyping,
): string {
  const key = pebbleStringLiteral(property)
  if (optional) return `bf.get_opt(${receiver}, ${key})`
  const facts = operandFacts({ kind: 'member', object, property, computed: false, optional: false }, typing)
  return isNeverNil(facts) ? `${receiver}.${property}` : `bf.get(${receiver}, ${key})`
}

/**
 * `x.length` through `bf.length`. An optional-chained `x?.length` yields
 * JS's `undefined` (`bf.undefined()`) for a nullish receiver instead of
 * `bf.length`'s `0`, so a bare read renders empty and a `bf.coalesce`
 * fallback takes over (#3332). `0`, `''` and `[]` receivers still read
 * their length.
 */
function optionalLength(receiver: string, optional: boolean): string {
  const read = `bf.length(${receiver})`
  return optional ? `(bf.is_nullish(${receiver}) ? ${PEBBLE_UNDEFINED} : ${read})` : read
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

export class PebbleFilterEmitter implements ParsedExprEmitter {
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
  // (non-relative) import when loading `vite.config.ts`, so this file can be
  // loaded directly by Node's OWN native TypeScript type-stripping (enabled
  // by default since Node 22.18/23.6) rather than esbuild — and Node's
  // strip-only mode does not support parameter properties (`SyntaxError
  // [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]`), only plain type annotations.
  private readonly param: string
  private readonly localVarMap: Map<string, string>
  private readonly isStringName: StringNameTest
  // Records a BF101 for predicate shapes this emitter can only degrade.
  // Optional so emitter construction stays possible without an adapter; a
  // missing hook keeps the old silent-degrade emit.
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
    if (name === this.param) return pebbleIdent(this.param)
    const signal = this.localVarMap.get(name)
    if (signal) return pebbleIdent(signal)
    // The unbound `undefined` identifier is the constant.
    if (name === 'undefined' && !this.isOuterBound(name)) return PEBBLE_UNDEFINED
    return pebbleIdent(name)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return pebbleStringLiteral(String(value))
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
    // count and string char count, JS-compatibly) rather than any
    // Pebble-native length access, so a non-array/string operand still gets
    // JS-compatible coercion first.
    if (property === 'length') return optionalLength(emit(object), optional)
    // Computed keys use the runtime getter; only plain property names
    // can be appended safely to Pebble's dot accessor, and a field not
    // proven present reads through `bf.get` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, emit(object), this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // See the file header, divergence 6: a DYNAMIC/computed index has no
    // confirmed Pebble builtin that resolves both List-index and Map-key
    // access uniformly, so route through the adapter's own `bf.get` helper.
    return `bf.get(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // Signal getter calls: filter() → filter
    if (callee.kind === 'identifier' && args.length === 0) {
      return pebbleIdent(callee.name)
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
    // See the file header, divergence 4: never a native Pebble equality
    // operator for `===`/`!==`.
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
    if (op === '&&' || op === '||') return spellLogical(op, plan, l, r)
    // See the file header, divergence 3 (REFUTED during Phase 3 research —
    // Pebble has NO `??` operator at all; it's a parse error, not a subtly
    // wrong runtime value). Routed through the `bf.coalesce(l, r)` runtime
    // helper instead of a native operator.
    return `bf.coalesce(${l}, ${r})`
  }

  callbackMethod(
    method: string,
    object: ParsedExpr,
    _arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
    _restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // A nested callback method inside a filter predicate has no Pebble
    // scalar form. Surface BF101 instead of silently changing predicate
    // semantics (`!other.some(r => …)` collapsing to `!other`).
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
 * Pebble template's per-render context vars (signals, props, locals
 * introduced by `{% set x = … %}`). Differs from the filter emitter mainly
 * in
 *   - `conditional` is supported (filter predicates can't return ternaries),
 *   - higher-order methods route through `bf.*` array/evaluator helpers,
 *   - no lambda fallback exists (see the file header, divergence 5).
 */
export class PebbleTopLevelEmitter implements ParsedExprEmitter {
  readonly primitives: PrimitiveInputs
  // Plain field + assignment, not a parameter property — see
  // `PebbleFilterEmitter`'s constructor comment above for why.
  private readonly ctx: PebbleEmitContext

  constructor(ctx: PebbleEmitContext) {
    this.ctx = ctx
    this.primitives = { typing: () => ctx._operandTyping(), nativeSafe: NATIVE_SAFE }
  }

  /**
   * Registered-lowering seam: `emitParsedExpr`'s shared `call` case tries
   * every matcher here BEFORE `call()` itself, so a registered call (the
   * built-in `queryHref`, or any userland plugin) is recognised no matter
   * where it sits in the tree.
   */
  get lowering(): LoweringEmitter {
    return {
      matchers: this.ctx._loweringMatchers,
      render: (node: LoweringNode, emit: (e: ParsedExpr) => string): string | null => {
        // `query` guard-list — `queryHref`-shaped. The helper includes a
        // pair iff its guard is truthy AND its value is a non-empty string
        // (the client's `if (value)`): a plain `key: v` passes guard
        // `true`, a conditional `key: cond ? v : undefined` passes the
        // lowered cond. Only the `query` helper renders to `bf.query`;
        // another guard-list helper must not be silently mis-rendered as
        // a query.
        if (node.kind === 'guard-list' && node.helper === 'query') {
          const qArgs = queryHrefArgs(node, emit)
          // `bf.query(base, [triples...])` — a single Pebble LIST-literal
          // argument for the flattened triples, NOT further variadic
          // arguments: Pebble's method resolver can't match a Java varargs
          // method call (see `Bf.query`'s own doc comment for the confirmed
          // `MemberCacheUtils` limitation). `qArgs[0]` is the base;
          // `qArgs.slice(1)` is the flattened `(included, key, value)`
          // triple sequence every OTHER adapter passes as trailing variadic
          // args.
          return `bf.query(${qArgs[0]}, [${qArgs.slice(1).join(', ')}])`
        }
        // Generic `helper-call` — the neutral vocabulary's escape hatch for
        // a userland `LoweringPlugin` that lowers to a single runtime-helper
        // invocation. `bf.<helper>(args…)` mirrors the `query` helper's own
        // naming convention exactly.
        if (node.kind === 'helper-call' && isValidHelperId(node.helper)) {
          return `bf.${node.helper}(${node.args.map(emit).join(', ')})`
        }
        return null
      },
    }
  }

  identifier(name: string): string {
    // `undefined` nested inside a larger expression tree is the runtime's
    // `UNDEF`, a `null` identifier Pebble's `null`.
    if (name === 'undefined') return PEBBLE_UNDEFINED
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
    return pebbleIdent(name)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return pebbleStringLiteral(String(value))
    if (literalType === 'boolean') return value ? 'true' : 'false'
    if (literalType === 'null') return 'null'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // `props.X` reads the root prop even where a loop binding shadows `X`
    // (#3314) — through the alias the loop header assigned — unless a
    // binding shadows `props` itself (#3693).
    if (this.ctx._isRootPropsObject(object)) return pebbleIdent(this.ctx._rootPropReadName(property))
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
    // Dot access — see the file header, divergence 6; a field not proven
    // present reads through `bf.get` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, obj, this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // A literal key of a literal const (`QS[-1]`) is a compile-time read (#3813).
    const key = staticIndexKey(index)
    const element = key === null ? null : this.ctx._staticConstMember(object, key)
    if (element !== null) return emit(element)
    // See the file header, divergence 6.
    return `bf.get(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // #3144: a zero-arg call to a component-body local bound to an
    // opaque call (`const label = makeLabel(); {label()}`) is NOT a
    // signal getter -- checked before the signal-getter branch below,
    // which would otherwise treat it as one and emit an unbound name.
    if (callee.kind === 'identifier' && args.length === 0 && this.ctx._isOpaqueLocalAccessorCall(callee.name)) {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Pebble template lowering — '${callee.name}' is a local bound to an opaque call (not a signal/memo getter), so there is no Pebble binding for its result in template scope.`,
        `The reference adapter runs '${callee.name}()' at render time. Add /* @client */ to defer this read to the client, or pre-compute the value in the backend.`,
      )
      return "''"
    }
    // Signal getter: count() → count
    if (callee.kind === 'identifier' && args.length === 0) {
      return pebbleIdent(callee.name)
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
    const spec = path ? PEBBLE_TEMPLATE_PRIMITIVES[path] : undefined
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
    // Array methods (`.join` and any others added to ArrayMethod) are
    // lifted into the `array-method` IR kind at parse time, so they never
    // reach this dispatcher.
    // #3022 (porting #2994/#3011): any other identifier callee reaching
    // here is a call to an arbitrary JS function by bare name — a
    // module-scope `function`/arrow `const` helper being the repro shape,
    // but the same reasoning covers any other unregistered callee (a
    // destructured prop-valued callback, …). Zero-arg calls already
    // returned above as signal getters, so this is always a call WITH
    // args. Falling through to `emit(callee)` used to silently resolve the
    // bare name against Pebble's template scope (undefined → renders
    // empty) and drop every argument — no Pebble binding for an arbitrary
    // JS closure reference exists, whether it resolves at runtime or not.
    //
    // No `_boolContext`-style structural exemption here (#3012): scoping
    // the exemption by "is this call's value only consumed for
    // truthiness?" rather than by callee identity let ANY OTHER helper
    // called from a condition/ternary test keep the pre-#2994 broken
    // fallback silently. `isValidElement` — the one caller that
    // legitimately needs to keep working (`ui/components/ui/slot`'s
    // `asChild` guard) — is resolved above as an identity-scoped
    // `templatePrimitive` (`bf.is_element`, backed by the Java port of the
    // shared BarefootJS runtime's shape-check method), so it never reaches
    // this branch at all. Every other bare-name call refuses here
    // unconditionally, in a boolean-test position or not.
    if (callee.kind === 'identifier') {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Pebble template lowering — '${callee.name}' is not a signal getter, a registered template primitive, or a recognised lowering call, so there is no Pebble binding for it in template scope.`,
        `A bare-name call to a module-scope helper (or any other JS-only function reference) only exists in the real JS runtime (Hono SSR / CSR) — Pebble has no way to invoke it.`,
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
      const operand = this.coerceNullishOperand(op, argument, undefined, arg)
      return negate(plan, operand, () => (operand === arg ? `-${groupUnaryOperand(argument, arg)}` : `-(${operand})`))
    }
    // Unary plus applies JS `ToNumber` too (#3824 step 3).
    return toNumber(plan, argument, this.coerceNullishOperand(op, argument, undefined, emit(argument)))
  }

  /** Spell `arithmeticOperandCoercion` (#3474): a `null` operand reads as
   * `0`, as JS `ToNumber(null)` does (#3350); an `undefined` one as `NaN`, as
   * `ToNumber(undefined)` does (#3390).
   * A string or boolean relational operand that may only be absent
   * (`'undefined-keep'`, #3824 step 3) reads a nil as `NaN` and keeps a
   * present value, which the relational helper converts itself. Every nil
   * test is the runtime's (`bf.is_nullish` / `bf.is_null`): Pebble's own
   * `is null` reads `UNDEF` as a value.
   */
  private coerceNullishOperand(op: string, expr: ParsedExpr, other: ParsedExpr | undefined, operand: string): string {
    const coercion = this.ctx._arithmeticCoercion(op, expr, other)
    // Pebble's `bf.number(null)` is JS `Number(null)`, `0`; spell the NaN out.
    // `'undefined-keep'` spells the same nil test: a present value stays as it is.
    if (coercion === 'undefined' || coercion === 'undefined-keep') return `(bf.is_nullish(${operand}) ? bf.number('NaN') : ${operand})`
    // Only a `null` reads as 0: an `UNDEF` operand stays, and the runtime's
    // JS ToNumber reads it as NaN.
    return coercion === 'null' ? `(bf.is_null(${operand}) ? 0 : ${operand})` : operand
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    const l = this.coerceNullishOperand(op, left, right, groupBinaryOperand(left, emit(left)))
    const r = this.coerceNullishOperand(op, right, left, groupBinaryOperand(right, emit(right)))
    // See the file header, divergence 4: never a native Pebble equality
    // operator for `===`/`!==`.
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
    if (op === '&&' || op === '||') return spellLogical(op, plan, l, r)
    // See the file header, divergence 3 (REFUTED — see the other
    // `logical()` implementation above for the full explanation).
    return `bf.coalesce(${l}, ${r})`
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
    // See the file header, divergence 1: Pebble's symbolic ternary.
    return `(${truthyTest(plan, emit(test))} ? ${emit(consequent)} : ${emit(alternate)})`
  }

  templateLiteral(parts: TemplatePart[], emit: (e: ParsedExpr) => string, plans: readonly (PrimitivePlan | null)[]): string {
    // `` `n=${count() + 1}` `` → Pebble string concatenation (`~`):
    // `'n=' ~ bf.to_string(count + 1)`. Every interpolated (non-string-literal)
    // segment routes through `bf.to_string(...)` (unless its plan proves it a string) before concatenation.
    const terms: string[] = []
    parts.forEach((part, i) => {
      if (part.type === 'string') {
        if (part.value !== '') {
          terms.push(pebbleStringLiteral(part.value))
        }
      } else {
        const grouped = groupBinaryOperand(part.expr, emit(part.expr))
        // The runtime's JS ToString unless the plan proves the part a string (#3824 step 4).
        terms.push(needsToString(plans[i] ?? null) ? `bf.to_string(${grouped})` : grouped)
      }
    })
    if (terms.length === 0) return `''`
    return terms.join(' ~ ')
  }

  arrow(_params: string[], _body: ParsedExpr): string {
    // A bare arrow never stands alone at a render position (it's only
    // meaningful as a callback, handled by `callbackMethod`). Emit the safe
    // empty-string literal so a stray emit can't produce a Pebble syntax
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
    // (expression-parser.ts, `checkSupport`'s `pos` parameter). Emit a
    // Pebble map literal, keyed the same way `objectLiteralToPebbleDict`
    // quotes the spread-path literal.
    if (properties.length === 0) return '{}'
    const literalOf = (run: readonly Extract<ObjectLiteralProperty, { kind: 'prop' }>[]) =>
      `{${run.map(p => `${pebbleHashKey(p.key)}: ${emit(p.value)}`).join(', ')}}`
    if (!properties.some(p => p.kind === 'spread')) {
      return literalOf(properties as Extract<ObjectLiteralProperty, { kind: 'prop' }>[])
    }
    // Spread (`{ ...t, editing: false }`): folded via the adapter's own
    // variadic `bf.merge(...)` runtime helper — matching Twig's own
    // `expr/emitters.ts` exactly (Twig also calls `bf.merge`, not a
    // built-in `|merge` filter), and NEITHER Jinja's `dict(base, **top)`
    // builtin call, since Pebble's built-in filter set is not confirmed to
    // include a `merge` filter with the exact shallow, later-wins-on-conflict
    // semantics JS spread needs (unlike `raw`, which IS confirmed — see
    // `pebble-adapter.ts`'s file header). `bf.merge` keeps this fully under
    // the Java runtime's own control (Phase 3) instead of depending on an
    // unverified builtin. Always a single variadic call regardless of
    // segment count — `Array.prototype.reduce` without an initial value
    // would silently skip `bf.merge` entirely for a lone spread segment.
    const segments = groupObjectLiteralSegments(properties, literalOf, emit)
    // `bf.merge([...])` — a single Pebble LIST-literal argument, not
    // trailing variadic args: Pebble's method resolver can't match a Java
    // varargs method call (see `Bf.merge`'s own doc comment for the
    // confirmed `MemberCacheUtils` limitation).
    return `bf.merge([${segments.join(', ')}])`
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
