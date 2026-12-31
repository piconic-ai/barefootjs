/**
 * ParsedExpr → Kolon emitters for the Text::Xslate template adapter.
 *
 * Extracted from `xslate-adapter.ts` (domain-module refactor, issue #2018
 * track D). Two `ParsedExprEmitter` implementations:
 *
 *   - `XslateFilterEmitter` — filter/predicate context (loop param + local
 *     aliases + bare `$name` signal fallback); self-contained, reads no
 *     adapter state.
 *   - `XslateTopLevelEmitter` — top-level / per-render-var context; depends on
 *     the adapter only through the narrow `XslateEmitContext` seam.
 */

import { arithmeticHelper, groupBinaryOperand, groupUnaryOperand,
  isBooleanResultParsed,
  stringifyBooleanBranches,
  emitParsedValue,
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
  isValidHelperId, NULL_COERCING_ARITHMETIC_OPS,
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
  type PredicateMethod,
  type ArithmeticHelper,
  type StringNameTest,
  isNativePlan,
  relationalHelper,
  strictEqSpelling,
  type StrictEqSpelling,
  isNativeToNumber,
  numberLiteralSpelling,
  plusSpelling,
  needsToString,
  operandFacts,
  isNeverNil,
  type NilTestHelper,
  type ScopedOperandTyping,
  staticIndexKey,
} from '@barefootjs/jsx'

import type { XslateEmitContext } from '../emit-context.ts'
import { XSLATE_TEMPLATE_PRIMITIVES } from '../lib/constants.ts'
import { kolonStringLiteral, kolonStringValue } from '../lib/kolon-naming.ts'
import {
  renderArrayMethod,
  renderSortMethod,
  renderFlatMethod,
  EVAL_SPELLING,
} from './array-method.ts'

// The display name BF101 uses; a native predicate form exists here.
export const CALLBACK_LOWERING: CallbackLoweringOptions = { adapterName: 'Xslate', nativePredicate: true }

/**
 * The (op, proof) pairs this adapter spells with its native operator
 * (`spec/js-primitive-semantics.md`; the plan's `NativeSafeTable`). Step 0
 * of #3824: filled so the plans describe today's output, not yet narrowed to
 * what the `primitives/` vectors pin. `primitive-plan-cross-adapter.test.ts`
 * holds every emission to it, with the positions that still decide on their
 * own listed there.
 */
export const NATIVE_SAFE: NativeSafeTable = {
  // The runtime carries JS `undefined` (`$BarefootJS::UNDEF`) apart from
  // `null` (Perl `undef`) (spec/js-undefined-value.md). `UNDEF`
  // is falsy under Kolon's own `if` but `defined` (and not `== nil`), so no
  // emission tests a JS value with `defined` / `//` / `== nil`: a nil test, a
  // `??` and an attribute omission go through `$bf.is_nullish` / `is_null` /
  // `is_undefined`.
  // Perl's own truthiness reads the string "0" as false and NaN as true
  // (#3823), so a test is native only on a proven boolean (#3824 step 1).
  'to-boolean': ['boolean'],
  // A unary `+` over a proven number is the operand itself; anything else
  // takes `to_number` (#3824 step 3). Binary `-` / `*` take `subtract` /
  // `multiply` whatever the operands.
  'to-number': ['number'],
  // A proven string `+` is the host's concatenation (the other operand
  // through `to_string`); two proven numbers take `add`, anything else the
  // runtime's JS `+` (`plus`; #3824 step 4).
  plus: ['string'],
  // A template-literal part or concatenation operand is itself only when it
  // is a proven string; anything else takes `to_string` (#3824 step 4).
  'to-string': ['string'],
  // Kolon's `==` compares as strings (`0.1 + 0.2 == 0.3` and `NaN == NaN`
  // hold), so it is native only over two proven strings; any other pair
  // takes the runtime's `strict_eq`, and operands proven of different types
  // fold to a constant (#3824 step 8, pinned by the `primitives/strict_eq`
  // vectors).
  'strict-eq': ['string-pair'],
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
  // Always the runtime's `keep_nonnil` box (#3839), which renders each
  // operand of a chain once. A `non-nil` proof does not fold `l ?? r` to `l`
  // here: a host that leaves a typed value unset (a dependent destructure
  // default over an omitted prop) still reaches the template as `UNDEF`,
  // which Perl's `//` would keep too.
  nullish: [],
  get: [],
  // Perl has no boolean type: a boolean that leaves the expression is
  // materialized with the runtime's `boolean` (#3824 step 5).
  'boolean-value': [],
}

/**
 * Spell the ToBoolean plan of a test position (#3824 step 1, #3823): the
 * rendered test as is when the plan is native (a proven `boolean`), through
 * the runtime's JS `Boolean()` (`$bf.truthy`) otherwise. The `!`, `&&`, `||`
 * and `?:` emitters receive the plan from `emitParsedExpr`; a predicate body
 * and the adapter's IR-level conditions compute it with `planTest`.
 */
export function truthyTest(plan: PrimitivePlan | null, rendered: string): string {
  return spellTest(plan, rendered, (r) => `$bf.truthy(${r})`)
}

/**
 * JS `l && r` / `l || r`, which yield one of their operands: Kolon's own
 * `&&` / `||` when the plan proves `l` a boolean. Otherwise `l` is boxed by
 * its JS test (#3824): `keep_truthy(l)` is the one-element array `[l]` when
 * `l` is JS-truthy and undef otherwise, `keep_falsy(l)` the reverse, so
 * Kolon's `||` stops at `l`'s box exactly when JS returns `l` and builds
 * `[r]` only otherwise (the short circuit); `[0]` unboxes the operand.
 * Each operand is rendered once, so a chain `a || b || c …` grows linearly.
 */
function spellLogical(op: '&&' | '||', plan: PrimitivePlan | null, l: string, r: string): string {
  if (truthyTest(plan, l) === l) return `(${l} ${op} ${r})`
  const keep = op === '&&' ? 'keep_falsy' : 'keep_truthy'
  return `($bf.${keep}(${l}) || [${r}])[0]`
}

/** Runtime helpers for JS arithmetic over numbers (#3454). */
const ARITHMETIC_HELPERS: Readonly<Record<string, string>> = {
  '+': 'add',
  '-': 'subtract',
  '*': 'multiply',
}

/** The Perl runtime's name for each shared arithmetic helper (#3474). */
const PERL_ARITHMETIC_HELPER: Readonly<Record<ArithmeticHelper, string>> = {
  mod: 'mod',
  div: 'divide',
}

/**
 * `props.x` on a bare-props-form component flattens to the bare `$x` the
 * SSR caller binds each prop to (props arrive as individual top-level vars,
 * not a `$props` hashref). Single door for BOTH `member()` emitters below
 * (#2886) — `XslateFilterEmitter` lacked this decision entirely (#2879's
 * cross-adapter follow-up), silently reaching `$props.x`, and `$props` is
 * nil at runtime (silent — every row is kept instead of filtered). Returns
 * null for any other receiver, including a `props` a binding shadows
 * (`isBound`, #3693), so callers fall through to their generic member
 * lowering — `props.a.b` flattens only the inner hop. Returns the
 * variable's name; the caller spells it through its `kolonVar`.
 */
function flattenPropsMember(
  object: ParsedExpr,
  property: string,
  isBound: (name: string) => boolean,
  propsObject: string,
): string | null {
  if (isRootPropsObject(object, isBound, propsObject)) return property
  return null
}

/**
 * Spell the Kolon variable `$<name>` and report the read to `onRead` — the
 * one door both emitters below spell a template variable through, so a
 * caller can ask which variables a lowering reads (the derived seed's
 * self-reference check, #2679) without scanning the rendered Kolon.
 */
function kolonVar(name: string, onRead: ((name: string) => void) | undefined): string {
  onRead?.(name)
  return `$${name}`
}

/**
 * Lowering for the predicate body of a filter / every / some / find, plus the
 * same shape used by `renderBlockBodyCondition` for complex block-body
 * filters. Higher-order predicates are emitted using Kolon's own scalar
 * comparison operators (which delegate to Perl semantics).
 *
 * NOTE: Kolon has no `grep { } @{...}` form, so a nested higher-order call
 * (`x.tags.filter(...)`, `other.some(...)`) inside a predicate has no faithful
 * scalar lowering here. Such predicates surface BF101 via `onUnsupported`
 * (#2038) instead of silently degrading to the callback's receiver.
 */
/**
 * Spell a `+` plan (#3824 step 4) over the grouped operands `operand`
 * renders on demand, each at most once. Perl has no infix
 * JS `+`: two proven numbers take the runtime's IEEE `add`, a proven string
 * operand the host's `~` with the other operand through the runtime's JS
 * `String()` (`to_string`; a comparison through `bool_str`, as Perl holds a
 * boolean as `1` / `''`), and anything else the runtime's JS `+` (`plus`),
 * with a comparison operand materialized as a JSON boolean first.
 */
function spellPerlPlus(
  plan: PrimitivePlan | null,
  left: ParsedExpr,
  right: ParsedExpr,
  operand: (side: 0 | 1) => string,
  emit: (e: ParsedExpr) => string,
  isBooleanName: (name: string, componentProperty?: boolean) => boolean,
  value: (e: ParsedExpr) => string,
): string {
  const spelled = plusSpelling(plan)
  if (spelled.kind === 'add') return `$bf.add(${operand(0)}, ${operand(1)})`
  // Each boolean the operand can yield (a comparison, a ternary branch, an
  // `&&` / `||` operand) is materialized as a JSON boolean, so `plus` sees
  // `false`, not Perl's `''` / `0` (`(n > 0 && 2) + x` is `'falsex'`).
  if (spelled.kind === 'plus') return `$bf.plus(${groupBinaryOperand(left, value(left))}, ${groupBinaryOperand(right, value(right))})`
  const term = (side: 0 | 1, stringify: boolean): string => {
    const e = side === 0 ? left : right
    if (!stringify) return operand(side)
    if (isBooleanResultParsed(e, isBooleanName)) return `$bf.bool_str(${operand(side)})`
    // A comparison an operand returns (`'v=' + (n > 0 && 'y')`) prints as JS
    // does, through the rewrite `stringifyBooleanBranches` makes.
    const rewritten = stringifyBooleanBranches(e)
    return `$bf.to_string(${rewritten === e ? operand(side) : groupBinaryOperand(rewritten, emit(rewritten))})`
  }
  return `${term(0, spelled.stringify[0])} ~ ${term(1, spelled.stringify[1])}`
}

/**
 * JS `undefined` in a template: the runtime's `$BarefootJS::UNDEF`, which the
 * `$bf` object exposes as `$bf.undefined()` (spec/js-undefined-value.md,
 * rollout step U5). Kolon's `nil` is JS `null`.
 */
export const XSLATE_UNDEFINED = '$bf.undefined()'

/**
 * Spell a nil-test plan (`x === null` / `x === undefined` / `x == null`,
 * `spec/js-undefined-value.md` "Decisions" (7)) through the runtime's
 * `is_null` / `is_undefined` / `is_nullish`. Never Kolon's own `== nil` or
 * `defined`, which read `UNDEF` as a value.
 */
function spellNilTest(helper: NilTestHelper, negated: boolean, operand: string): string {
  const test = `$bf.${helper}(${operand})`
  return negated ? `!${test}` : test
}

/**
 * JS `l ?? r` in a value position, boxed the way `spellLogical` boxes `&&` /
 * `||`: `keep_nonnil(l)` is the one-element array `[l]` unless `l` is `null`
 * or `undefined`, so Kolon's `||` stops at `l`'s box exactly when JS returns
 * `l` and builds `[r]` only otherwise (the short circuit); `[0]` unboxes
 * the operand. `0`, `''` and `false` are present, as in JS. Kolon's `//`
 * would keep `UNDEF`.
 */
function spellNullish(l: string, r: string): string {
  return `($bf.keep_nonnil(${l}) || [${r}])[0]`
}

/**
 * A non-computed member read `obj.k` (#3848 U5). JS reads a key the object
 * does not have as `undefined`, Kolon's `.k` as `nil` (JS `null`), so a
 * field Phase 1 does not prove present (optional, nullable or untyped) reads
 * through the runtime's `$bf.get`, which gives `UNDEF` on a miss. A field the
 * declared type proves present and non-nil keeps the native `.k` read. A
 * `?.`-written read is `$bf.get_opt`, `undefined` over a nullish receiver.
 */
function memberRead(
  object: ParsedExpr,
  property: string,
  optional: boolean,
  receiver: string,
  typing: ScopedOperandTyping,
): string {
  const key = kolonStringLiteral(property)
  if (optional) return `$bf.get_opt(${receiver}, ${key})`
  const facts = operandFacts({ kind: 'member', object, property, computed: false, optional: false }, typing)
  return isNeverNil(facts) ? `${receiver}.${property}` : `$bf.get(${receiver}, ${key})`
}

/**
 * `x.length` through `$bf.length`. An optional-chained `x?.length` yields
 * JS's `undefined` (`$bf.undefined()`) for a nullish receiver instead of
 * `$bf.length`'s `0`, so a bare read renders empty and a `??` fallback
 * takes over (#3332). `0`, `''` and `[]` receivers still read their length.
 */
function optionalLength(receiver: string, optional: boolean): string {
  const read = `$bf.length(${receiver})`
  return optional ? `($bf.is_nullish(${receiver}) ? ${XSLATE_UNDEFINED} : ${read})` : read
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

export class XslateFilterEmitter implements ParsedExprEmitter {
  // The component's operand typing and the predicate's scope, which the
  // primitive plans read (#3824); untyped until the adapter calls `typedBy`.
  private operandTyping: OperandTyping = EMPTY_OPERAND_TYPING
  private operandScope: BindingScope = BindingScope.EMPTY

  get primitives(): PrimitiveInputs {
    return primitivesAt(this.operandTyping, this.operandScope, NATIVE_SAFE)
  }
  /** A boolean whose value leaves the expression, as a JSON boolean (#3824 step 5). */
  booleanValue(rendered: string): string {
    return `$bf.boolean(${rendered})`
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
  // `@barefootjs/xslate/vite`'s docstring), so this file can be loaded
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
  // The Kolon local a getter call reads (#3369); identity without an adapter.
  private readonly memoKolonName: (name: string) => string
  // The Kolon local an enclosing loop row binds a captured name under
  // (#3392); identity without an adapter.
  private readonly rowLocalName: (name: string) => string
  // The Kolon local the predicate's param reads as (#3542): a loop filter's
  // param reads the loop's row local, decided here rather than renamed in
  // the rendered text.
  private readonly paramLocal: string
  // Told each template variable the predicate reads (`kolonVar`).
  private readonly onRead?: (name: string) => void
  // Whether a binding enclosing the predicate (a loop row) binds `name`.
  private readonly isOuterBound: (name: string) => boolean
  // The component's props object identifier (`BindingScope.propsObject`).
  private readonly propsObject: string

  constructor(
    param: string,
    localVarMap: Map<string, string>,
    isStringName: StringNameTest = () => false,
    onUnsupported?: (message: string, reason?: string) => void,
    memoKolonName: (name: string) => string = name => name,
    rowLocalName: (name: string) => string = name => name,
    paramLocal = param,
    onRead?: (name: string) => void,
    isOuterBound: (name: string) => boolean = () => false,
    propsObject: string = PROPS_OBJECT_IDENTIFIER,
  ) {
    this.param = param
    this.localVarMap = localVarMap
    this.isStringName = isStringName
    this.onUnsupported = onUnsupported
    this.memoKolonName = memoKolonName
    this.rowLocalName = rowLocalName
    this.paramLocal = paramLocal
    this.onRead = onRead
    this.isOuterBound = isOuterBound
    this.propsObject = propsObject
  }

  identifier(name: string): string {
    if (name === this.param) return kolonVar(this.paramLocal, this.onRead)
    const signal = this.localVarMap.get(name)
    if (signal) return kolonVar(signal, this.onRead)
    // The unbound `undefined` identifier is the constant.
    if (name === 'undefined' && !this.isOuterBound(name)) return XSLATE_UNDEFINED
    return kolonVar(this.rowLocalName(name), this.onRead)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return kolonStringValue(String(value))
    if (literalType === 'boolean') return value ? '1' : '0'
    if (literalType === 'null') return 'nil'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // This predicate's own param or an enclosing loop row's binding spelled
    // `props` is that binding (#3693).
    const flat = flattenPropsMember(object, property, n => n === this.param || this.isOuterBound(n), this.propsObject)
    if (flat !== null) return kolonVar(flat, this.onRead)
    // `.length` — route through `$bf.length` (handles both array element
    // count and string char count, JS-compatibly). Kolon's builtin `.size()`
    // is array-only and faults on a string.
    if (property === 'length') return optionalLength(emit(object), optional)
    // Hash field access — Kolon dot works on hash refs; a field not proven
    // present reads through `$bf.get` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, emit(object), this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // The runtime getter distinguishes canonical array indices from
    // string keys such as '01', which Kolon's subscript coerces to 1.
    return `$bf.get(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // Signal getter calls: filter() → $filter
    if (callee.kind === 'identifier' && args.length === 0) {
      return kolonVar(this.memoKolonName(callee.name), this.onRead)
    }
    return emit(callee)
  }

  unary(op: string, argument: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const arg = emit(argument)
    if (op === '!') return `!${negationOperand(argument, plan, arg)}`
    if (op === '-') return negate(plan, arg, () => `-${groupUnaryOperand(argument, arg)}`)
    return toNumber(plan, argument, arg)
  }

  /**
   * The operands of a strict equality, each read as a value: a boolean an
   * operand yields (a literal, a comparison, `!`) is materialized as a JSON
   * boolean, which `strict_eq` tells from the number `1` / `0` Kolon holds it
   * as otherwise (#3824 step 8).
   */
  private strictEqOperands(left: ParsedExpr, right: ParsedExpr): [string, string] {
    return [groupBinaryOperand(left, emitParsedValue(left, this)), groupBinaryOperand(right, emitParsedValue(right, this))]
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    // Each path renders each operand subtree once: a strict equality reads
    // both as values, `+` only the forms its spelling uses, and every other
    // operator the forms below. Rendering both would revisit every nested
    // operand once per level, exponential in the depth.
    // `===` / `!==` spell their plan (#3824 step 8).
    const equality = spellKolonStrictEq(strictEqSpelling(op, left, right, plan), () => this.strictEqOperands(left, right))
    if (equality !== null) return equality
    const operand = (side: 0 | 1): string => (side === 0 ? groupBinaryOperand(left, emit(left)) : groupBinaryOperand(right, emit(right)))
    if (op === '+') return spellPerlPlus(plan, left, right, operand, emit, () => false, (e) => emitParsedValue(e, this))
    const l = operand(0)
    const r = operand(1)
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `$bf.${PERL_ARITHMETIC_HELPER[helper]}(${l}, ${r})`
    // JS `+ - *` over numbers goes through the runtime, which computes
    // the IEEE double JS does (a 64-bit IV or a wider NV would not) and
    // yields Infinity / NaN for a zero divisor (#3454).
    const arithmetic = ARITHMETIC_HELPERS[op]
    if (arithmetic) return `$bf.${arithmetic}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `$bf.${relational}(${l}, ${r})`
    const opMap: Record<string, string> = {
      '===': '==', '!==': '!=', '>': '>', '<': '<', '>=': '>=', '<=': '<=',
    }
    return `${l} ${opMap[op] ?? op} ${r}`
  }

  logical(op: '&&' | '||' | '??', left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const l = emit(left)
    const r = emit(right)
    if (op === '??') return spellNullish(l, r)
    return spellLogical(op, plan, l, r)
  }

  nilTest(helper: NilTestHelper, negated: boolean, operand: ParsedExpr, emit: (e: ParsedExpr) => string): string {
    return spellNilTest(helper, negated, emit(operand))
  }

  callbackMethod(
    method: string,
    object: ParsedExpr,
    _arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
    _restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // A nested callback method inside a filter predicate has no Kolon scalar
    // form. The pre-#2038 behavior degraded it to its receiver, which silently
    // changes predicate semantics (`!other.some(r => …)` collapses to
    // `!other`), so surface BF101 instead. The receiver emit is kept only so
    // the template stays syntactically valid while the build fails.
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

  conditional(_test: ParsedExpr, _consequent: ParsedExpr, _alternate: ParsedExpr, _emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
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
    return '1'
  }
}

/**
 * Lowering for top-level expressions whose identifiers resolve against the
 * Kolon template's per-render vars (signals, props, locals introduced by `:
 * my $x = ...` lines). Differs from the filter emitter mainly in
 *   - `.length` → `.size()` (Kolon array length),
 *   - `conditional` is supported (filter predicates can't return ternaries),
 *   - higher-order methods route through `$bf` array helpers.
 */
export class XslateTopLevelEmitter implements ParsedExprEmitter {
  readonly primitives: PrimitiveInputs
  // Plain field + assignment, not a parameter property — see
  // `XslateFilterEmitter`'s constructor comment above for why.
  private readonly ctx: XslateEmitContext
  // Told each template variable the expression reads (`kolonVar`), the
  // native predicate bodies it hands to the filter emitter included.
  private readonly onRead?: (name: string) => void

  constructor(ctx: XslateEmitContext, onRead?: (name: string) => void) {
    this.ctx = ctx
    this.primitives = { typing: () => ctx._operandTyping(), nativeSafe: NATIVE_SAFE }
    this.onRead = onRead
  }

  /** Declared-`boolean` lookup for stringifying a logical expression (#3443). */
  private readonly isBooleanName = (name: string, componentProperty?: boolean): boolean =>
    this.ctx._isBooleanValueName(name, componentProperty)

  /** A boolean whose value leaves the expression, as a JSON boolean (#3824 step 5). */
  booleanValue(rendered: string): string {
    return `$bf.boolean(${rendered})`
  }

  /** A concatenation operand, printed as JS `String()` does: a boolean as `true` / `false` (#3824 step 5). */
  private concatTerm(expr: ParsedExpr, rendered: string): string {
    return isBooleanResultParsed(expr, this.isBooleanName) ? `$bf.bool_str(${rendered})` : this.ctx._jsStringOutput(expr, rendered)
  }

  /**
   * Registered-lowering seam (#2843): `emitParsedExpr`'s shared `call` case
   * tries every matcher here BEFORE `call()` itself, so a registered call
   * (the built-in `queryHref`, or any userland plugin) is recognised no
   * matter where it sits in the tree. `render` is what used to live inline
   * in `XslateAdapter.convertExpressionToKolon` before the object-literal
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
          return `$bf.query(${qArgs.join(', ')})`
        }
        // Generic `helper-call` (#2069) — a userland `LoweringPlugin`'s
        // single runtime-helper invocation; `$bf.<helper>(args…)` mirrors
        // the `query` helper's own naming convention.
        if (node.kind === 'helper-call' && isValidHelperId(node.helper)) {
          return `$bf.${node.helper}(${node.args.map(emit).join(', ')})`
        }
        return null
      },
    }
  }

  identifier(name: string): string {
    // `undefined` nested inside a larger expression tree is the runtime's
    // `UNDEF`, a `null` identifier Kolon's `nil` (#1897).
    if (name === 'undefined') return XSLATE_UNDEFINED
    if (name === 'null') return 'nil'
    // Inline a module-scope pure-string const (`const x = 'literal'`) — it
    // never reaches the per-render stash, so a bare `$x` would render empty.
    const inlined = this.ctx._resolveModuleStringConst(name)
    if (inlined !== null) return inlined
    // Same for a literal const of any scope (`const totalPages = 5`,
    // #1897 pagination's `Page {currentPage()} of {totalPages}`).
    const literalConst = this.ctx._resolveLiteralConst(name)
    if (literalConst !== null) return literalConst
    return kolonVar(this.ctx._rowLocalName(name), this.onRead)
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return kolonStringValue(String(value))
    if (literalType === 'boolean') return value ? '1' : '0'
    if (literalType === 'null') return 'nil'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // `props.X` reads the root prop even where a loop binding shadows `X`
    // (#3314) — through the alias the loop header assigned — unless a
    // binding shadows `props` itself (#3693).
    if (this.ctx._isRootPropsObject(object)) return kolonVar(this.ctx._rootPropReadName(property), this.onRead)
    // Static property access on a module object-literal const
    // (`variantClasses.ghost`, #1897) resolves at compile time — the
    // generic dot lowering below would reference a Kolon var that
    // doesn't exist server-side and silently render ''.
    const element = this.ctx._staticConstMember(object, property)
    if (element !== null) return emit(element)
    if (object.kind === 'identifier') {
      const staticValue = this.ctx._resolveStaticRecordLiteral(object.name, property)
      if (staticValue !== null) return staticValue
    }
    const obj = emit(object)
    // `.length` → `$bf.length` (array count or string char count, JS-compat);
    // Kolon's builtin `.size()` is array-only and faults on a string.
    if (property === 'length') return optionalLength(obj, optional)
    // Kolon dot access works for hash refs; a field not proven present reads
    // through `$bf.get` (`memberRead`).
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, obj, this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // A literal key of a literal const (`QS[-1]`) is a compile-time read (#3813).
    const key = staticIndexKey(index)
    const element = key === null ? null : this.ctx._staticConstMember(object, key)
    if (element !== null) return emit(element)
    // Same receiver-aware, canonical-index lookup as the filter emitter.
    return `$bf.get(${emit(object)}, ${emit(index)})`
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // #3144: a zero-arg call to a component-body local bound to an
    // opaque call (`const label = makeLabel(); {label()}`) is NOT a
    // signal getter -- checked before the signal-getter branch below,
    // which would otherwise treat it as one and emit an unbound name.
    if (callee.kind === 'identifier' && args.length === 0 && this.ctx._isOpaqueLocalAccessorCall(callee.name)) {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Xslate template lowering — '${callee.name}' is a local bound to an opaque call (not a signal/memo getter), so there is no Xslate binding for its result in template scope.`,
        `The reference adapter runs '${callee.name}()' at render time. Add /* @client */ to defer this read to the client, or pre-compute the value in the backend.`,
      )
      return "''"
    }
    // Signal getter: count() → $count (a renamed memo reads its own local)
    if (callee.kind === 'identifier' && args.length === 0) {
      return kolonVar(this.ctx._memoKolonName(callee.name), this.onRead)
    }
    // Env-signal method call (#1922): `searchParams().get('sort')` is a real
    // method call on the per-request `$searchParams` reader object, not the
    // generic dot deref `member` would emit (`$searchParams.get`, which drops
    // the arg). Matches the local import binding (incl. an alias).
    if (this.ctx._searchParamsLocals.size > 0) {
      const sp = matchSearchParamsMethodCall(callee, args, this.ctx._searchParamsLocals)
      if (sp) {
        return `${kolonVar('searchParams', this.onRead)}.${sp.method}(${sp.args.map(emit).join(', ')})`
      }
    }
    // Identifier-path templatePrimitive: `JSON.stringify(x)` / `Math.floor(x)`
    // → `$bf.json($x)` / `$bf.floor($x)`. Args render recursively through this
    // same emitter. A wrong-arity call records BF101 and returns `''`.
    const path = identifierPath(callee)
    const spec = path ? XSLATE_TEMPLATE_PRIMITIVES[path] : undefined
    if (path && spec) {
      if (path === 'String' && args.length === 1) return toStringTerm(args[0], emit, this.isBooleanName)
      // A boolean's JSON text is its `String()` text (`true` / `false`).
      if (path === 'JSON.stringify' && args.length === 1 && isBooleanResultParsed(args[0], this.isBooleanName)) return stringifyTerm(args[0], emit, this.isBooleanName)
      if (args.length === spec.arity) {
        return spec.emit(path === 'JSON.stringify' ? args.map(a => this.jsonValue(a, emit)) : args.map(emit))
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
    // bare name against Text::Xslate's undefined-variable semantics
    // (renders empty) and drop every argument. Refuse loudly instead of
    // guessing.
    // No `_boolContext`-style structural exemption here (#3012): scoping
    // the exemption by "is this call's value only consumed for
    // truthiness?" rather than by callee identity let ANY OTHER helper
    // called from a condition/ternary test keep the pre-#2994 broken
    // fallback silently. `isValidElement` — the one caller that
    // legitimately needs to keep working under the degraded fallback
    // (`ui/components/ui/slot`'s `asChild` guard) — is now resolved above
    // as an identity-scoped `templatePrimitive` (`$bf.is_element`, backed
    // by the shared BarefootJS Perl runtime this adapter already `use`s),
    // so it never reaches this branch at all. Every other bare-name call
    // refuses here unconditionally, in a boolean-test position or not.
    if (callee.kind === 'identifier') {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Text::Xslate template lowering — '${callee.name}' is not a signal getter, a registered template primitive, or a recognised lowering call, so there is no Perl binding for it in template scope.`,
        `A bare-name call to a module-scope helper (or any other JS-only function reference) only exists in the real JS runtime (Hono SSR / CSR) — Text::Xslate has no way to invoke it.`,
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
    const arg = emit(argument)
    if (op === '!') return `!${negationOperand(argument, plan, arg)}`
    if (op === '-') {
      // Unary minus applies JS `ToNumber` like binary `-` (#3533).
      const operand = this.coerceUndefinedOperand(op, argument, undefined, arg)
      return negate(plan, operand, () => (operand === arg ? `-${groupUnaryOperand(argument, arg)}` : `-(${operand})`))
    }
    // Unary plus applies JS `ToNumber` too (#3824 step 3).
    return toNumber(plan, argument, this.coerceUndefinedOperand(op, argument, undefined, arg))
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
    if (coercion === 'undefined-keep') return `($bf.is_nullish(${operand}) ? $bf.number('NaN') : ${operand})`
    return coercion === 'undefined' ? `$bf.number(${operand})` : operand
  }

  /**
   * The operands of a strict equality, each read as a value: a boolean an
   * operand yields (a literal, a comparison, `!`) is materialized as a JSON
   * boolean, which `strict_eq` tells from the number `1` / `0` Kolon holds it
   * as otherwise (#3824 step 8).
   */
  private strictEqOperands(left: ParsedExpr, right: ParsedExpr): [string, string] {
    return [groupBinaryOperand(left, emitParsedValue(left, this)), groupBinaryOperand(right, emitParsedValue(right, this))]
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    // Each path renders each operand subtree once (see the filter emitter's
    // `binary`). `===` / `!==` spell their plan (#3824 step 8).
    const equality = spellKolonStrictEq(strictEqSpelling(op, left, right, plan), () => this.strictEqOperands(left, right))
    if (equality !== null) return equality
    const operand = (side: 0 | 1): string => (side === 0
      ? this.coerceUndefinedOperand(op, left, right, groupBinaryOperand(left, emit(left)))
      : this.coerceUndefinedOperand(op, right, left, groupBinaryOperand(right, emit(right))))
    if (op === '+') return spellPerlPlus(plan, left, right, operand, emit, this.isBooleanName, (e) => emitParsedValue(e, this))
    const l = operand(0)
    const r = operand(1)
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `$bf.${PERL_ARITHMETIC_HELPER[helper]}(${l}, ${r})`
    // JS `+ - *` over numbers goes through the runtime, which computes
    // the IEEE double JS does (a 64-bit IV or a wider NV would not) and
    // yields Infinity / NaN for a zero divisor (#3454).
    const arithmetic = ARITHMETIC_HELPERS[op]
    if (arithmetic) return `$bf.${arithmetic}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `$bf.${relational}(${l}, ${r})`
    const opMap: Record<string, string> = {
      '===': '==', '!==': '!=', '>': '>', '<': '<', '>=': '>=', '<=': '<=',
    }
    return `${l} ${opMap[op] ?? op} ${r}`
  }

  logical(op: '&&' | '||' | '??', left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const l = emit(left)
    const r = emit(right)
    if (op === '??') return spellNullish(l, r)
    return spellLogical(op, plan, l, r)
  }

  nilTest(helper: NilTestHelper, negated: boolean, operand: ParsedExpr, emit: (e: ParsedExpr) => string): string {
    return spellNilTest(helper, negated, emit(operand))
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
      case 'native-predicate':
        return this._nativePredicate(plan.method, plan.param, plan.predicate, recv)
      case 'refuse':
        this.ctx._recordExprBF101(plan.message, plan.suggestion)
        return "''"
      default:
        // Unreachable: a method outside `CALLBACK_METHODS`.
        return recv
    }
  }

  /**
   * The native form of a predicate: a Kolon lambda `-> $param { PRED }`
   * passed to the runtime's `filter` / `every` / `some` / `find*` helper.
   * The shared chain picks it for a predicate the evaluator can't model (a
   * method-call predicate) and for the identity `.filter(x => x)`, which
   * composes through the array-method chain.
   */
  private _nativePredicate(method: PredicateMethod, param: string, predicate: ParsedExpr, arrayExpr: string): string {
    const helper: Record<PredicateMethod, string> = {
      filter: 'filter',
      every: 'every',
      some: 'some',
      find: 'find',
      findIndex: 'find_index',
      findLast: 'find_last',
      findLastIndex: 'find_last_index',
    }
    const predBody = this.ctx._renderKolonFilterTestPublic(predicate, param, this.onRead)
    return `$bf.${helper[method]}(${arrayExpr}, -> ${kolonVar(param, this.onRead)} { ${predBody} })`
  }

  /**
   * A `JSON.stringify` argument, a value that leaves the expression: every
   * boolean it can be (`[n, true]`, `{ ok: n > 0 }`, a ternary branch) is
   * passed as a JSON boolean through the boolean-value plan
   * (`emitParsedValue`, #3824 step 5), which the encoder writes as `true` /
   * `false`, not as the `1` / `0` / `''` Perl holds for it. A read of a
   * declared-`boolean` name inside an array or object literal is one too:
   * a literal default or an inlined literal const holds `1` / `0`.
   */
  private jsonValue(expr: ParsedExpr, emit: (e: ParsedExpr) => string): string {
    const nested = (e: ParsedExpr): string => this.jsonValue(e, emit)
    if (expr.kind === 'array-literal') return this.arrayLiteral(expr.elements, nested)
    if (expr.kind === 'object-literal') return this.objectLiteral(expr, nested)
    if (isNameRead(expr) && isBooleanResultParsed(expr, this.isBooleanName)) return this.booleanValue(emit(expr))
    return emitParsedValue(expr, this)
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
    return `(${truthyTest(plan, emit(test))} ? ${emit(consequent)} : ${emit(alternate)})`
  }

  templateLiteral(parts: TemplatePart[], emit: (e: ParsedExpr) => string, plans: readonly (PrimitivePlan | null)[]): string {
    // `` `n=${count() + 1}` `` → Kolon string concatenation (`~`):
    // `'n=' ~ ($count + 1)`. Kolon's `~` is the explicit concat operator.
    const terms: string[] = []
    parts.forEach((part, i) => {
      if (part.type === 'string') {
        if (part.value !== '') {
          terms.push(`'${part.value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`)
        }
      } else {
        // Each substitution prints as JS `String(v)` does
        // (`stringifyTerm`), so a boolean renders `true` / `false` rather
        // than Perl's `1` / `0` and a number keeps JS formatting (#3440).
        // A string literal is already its own text.
        // A proven string (#3824 step 4) is already its own text.
        terms.push(needsToString(plans[i] ?? null) ? toStringTerm(part.expr, emit, this.isBooleanName) : groupBinaryOperand(part.expr, emit(part.expr)))
      }
    })
    if (terms.length === 0) return `''`
    return terms.join(' ~ ')
  }

  arrow(_params: string[], _body: ParsedExpr): string {
    // A bare arrow never stands alone at a render position (it's only
    // meaningful as a callback, handled by `callbackMethod`). Emit the safe
    // empty-string literal so a stray emit can't produce a Kolon syntax error.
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
    // (expression-parser.ts, `checkSupport`'s `pos` parameter). Emit a Kolon
    // hashref literal, quoted the same way `objectLiteralToKolonHashref`
    // quotes the spread-path literal.
    if (properties.length === 0) return '{}'
    const literalOf = (run: readonly Extract<ObjectLiteralProperty, { kind: 'prop' }>[]) =>
      `{ ${run.map(p => `${kolonStringLiteral(p.key)} => ${emit(p.value)}`).join(', ')} }`
    if (!properties.some(p => p.kind === 'spread')) {
      return literalOf(properties as Extract<ObjectLiteralProperty, { kind: 'prop' }>[])
    }
    // Spread (`{ ...t, editing: false }`, #2696 Step 2): Kolon's builtin
    // `$hashref.merge($v)` method (Text::Xslate::Manual::Builtin) returns a
    // new hashref of the receiver overridden by `$v`'s keys — chaining it
    // across every segment folds ANY interleaving of `prop`/`spread`
    // entries left-to-right, later segments winning, matching JS spread.
    const segments = groupObjectLiteralSegments(properties, literalOf, emit)
    return segments.reduce((acc, seg) => `${acc}.merge(${seg})`)
  }
}

/** A read of a name: an identifier, a getter call or a member chain. */
function isNameRead(expr: ParsedExpr): boolean {
  return expr.kind === 'identifier' || expr.kind === 'member' || (expr.kind === 'call' && expr.args.length === 0)
}

/**
 * JS `String(expr)`: a boolean expression (a comparison, `!`, a boolean
 * literal, or a name declared `boolean` combined with them through `&&` /
 * `||` — `isBooleanResultParsed`, #3443) is a Perl `1` / `''` / `0` at
 * runtime, so it prints through `bool_str`; anything else through
 * `string`, which also prints a decoded JSON boolean as `true` / `false`
 * (#3440), after `stringifyBooleanBranches` rewrites a comparison the value
 * can evaluate to (`n > 0 && 'y'`).
 */
function stringifyTerm(
  expr: ParsedExpr,
  emit: (e: ParsedExpr) => string,
  isBooleanName: (name: string, componentProperty?: boolean) => boolean,
): string {
  return isBooleanResultParsed(expr, isBooleanName) ? `$bf.bool_str(${emit(expr)})` : `$bf.string(${emit(stringifyBooleanBranches(expr))})`
}

/**
 * A template-literal part as JS ToString spells it (#3824 step 4): a boolean
 * through `bool_str` (Perl holds it as `1` / `''`), anything else through
 * the runtime's `to_string`, after `stringifyBooleanBranches` rewrites a
 * comparison a branch yields.
 */
function toStringTerm(
  expr: ParsedExpr,
  emit: (e: ParsedExpr) => string,
  isBooleanName: (name: string, componentProperty?: boolean) => boolean,
): string {
  return isBooleanResultParsed(expr, isBooleanName) ? `$bf.bool_str(${emit(expr)})` : `$bf.to_string(${emit(stringifyBooleanBranches(expr))})`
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
  return spelled.kind === 'parse' ? `$bf.number('${spelled.text}')` : '$bf.neg(0)'
}

/**
 * Spell a unary-minus plan over `operand` (#3824 step 6): the runtime's
 * `neg`, JS `-ToNumber(x)` keeping the sign of zero, unless the plan names
 * the native operator.
 */
function negate(plan: PrimitivePlan | null, operand: string, native: () => string): string {
  return isNativePlan(plan, 'neg') ? native() : `$bf.neg(${operand})`
}

/**
 * Spell a unary-`+` plan over `operand` (#3824 step 3): the operand itself
 * when the plan proves it a number, the runtime's JS ToNumber (`to_number`)
 * otherwise. A bare compound operand keeps its grouping, since the parent
 * sees only a `unary` node (`a * +(a - b)`).
 */
function toNumber(plan: PrimitivePlan | null, argument: ParsedExpr, operand: string): string {
  return isNativeToNumber(plan) ? groupBinaryOperand(argument, operand) : `$bf.to_number(${operand})`
}

/**
 * Spell a `===` / `!==` plan over the operands `operands` renders, which it
 * calls only when the plan reads them (#3824 step 8):
 * Kolon's string `==` / `!=` over two proven strings, the folded constant,
 * or the runtime's `strict_eq`. Null for a nullish test and any other
 * operator, which keep their own lowering (Kolon's `==` against `nil`).
 */
function spellKolonStrictEq(eq: StrictEqSpelling | null, operands: () => readonly [string, string]): string | null {
  if (eq === null || eq.kind === 'nullish') return null
  if (eq.kind === 'const') return eq.value ? '1' : '0'
  const [l, r] = operands()
  if (eq.kind === 'native') return `${l} ${eq.negated ? '!=' : '=='} ${r}`
  return `${eq.negated ? '!' : ''}$bf.strict_eq(${l}, ${r})`
}
