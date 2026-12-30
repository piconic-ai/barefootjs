/**
 * ParsedExpr → Perl emitters for the Mojolicious EP template adapter.
 *
 * Extracted from `mojo-adapter.ts` (domain-module refactor, issue #2018
 * track D). Two `ParsedExprEmitter` implementations:
 *
 *   - `MojoFilterEmitter` — filter/predicate context (loop param + local
 *     aliases + bare `$name` signal fallback); self-contained, reads no
 *     adapter state.
 *   - `MojoTopLevelEmitter` — top-level / stash context; depends on the
 *     adapter only through the narrow `MojoEmitContext` seam.
 */

import { arithmeticHelper, groupBinaryOperand, groupUnaryOperand,
  isBooleanResultParsed,
  stringifyBooleanBranches,
  literalMemberIndex,
  isStringTypedOperand,
  type ParsedExprEmitter,
  type PrimitivePlan,
  type PrimitiveInputs,
  type NativeSafeTable,
  type OperandTyping,
  primitivesAt,
  planTest,
  spellTest,
  EMPTY_OPERAND_TYPING,
  BindingScope,
  type ArrayMethod,
  type LiteralType,
  type ParsedExpr,
  type ObjectLiteralProperty,
  type FlatDepth,
  type TemplatePart,
  emitParsedExpr,
  emitParsedValue,
  identifierPath,
  matchSearchParamsMethodCall,
  type LoweringEmitter,
  type LoweringNode,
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

import type { MojoEmitContext } from '../emit-context.ts'
import { MOJO_TEMPLATE_PRIMITIVES } from '../lib/constants.ts'
import { perlStringLiteral } from '../lib/perl-naming.ts'
import { emitIndexAccessPerl, emitPerlEquality } from './operand.ts'
import {
  renderArrayMethod,
  renderSortMethod,
  renderFlatMethod,
  EVAL_SPELLING,
} from './array-method.ts'

// The display name BF101 uses; a native predicate form exists here.
export const CALLBACK_LOWERING: CallbackLoweringOptions = { adapterName: 'Mojo', nativePredicate: true }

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
  // is falsy under Perl's own `if` but `defined`, so no emission tests a JS
  // value with `defined` / `//`: a nil test, a `??` and an attribute
  // omission go through `bf->is_nullish` / `is_null` / `is_undefined`.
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
  // Perl's `==` over two proven numbers or booleans and `eq` over two proven
  // strings; any other pair takes the runtime's `strict_eq`, and operands
  // proven of different types fold to a constant (#3824 step 8, pinned by
  // the `primitives/strict_eq` vectors).
  'strict-eq': ['number-pair', 'string-pair', 'boolean-pair'],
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
 * the runtime's JS `Boolean()` (`bf->truthy`) otherwise. The `!`, `&&`, `||`
 * and `?:` emitters receive the plan from `emitParsedExpr`; a predicate body
 * and the adapter's IR-level conditions compute it with `planTest`.
 */
export function truthyTest(plan: PrimitivePlan | null, rendered: string): string {
  return spellTest(plan, rendered, (r) => `bf->truthy(${r})`)
}

/**
 * JS `l && r` / `l || r`, which yield one of their operands: Perl's own
 * `&&` / `||` when the plan proves `l` a boolean. Otherwise `l` is boxed by
 * its JS test (#3824): `keep_truthy(l)` is the one-element arrayref `[l]` when
 * `l` is JS-truthy and undef otherwise, `keep_falsy(l)` the reverse, so
 * Perl's `||` stops at `l`'s box exactly when JS returns `l` and builds
 * `[r]` only otherwise (the short circuit); `->[0]` unboxes the operand.
 * Each operand is rendered once, so a chain `a || b || c …` grows linearly.
 */
function spellLogical(op: '&&' | '||', plan: PrimitivePlan | null, l: string, r: string): string {
  if (truthyTest(plan, l) === l) return `(${l} ${op} ${r})`
  const keep = op === '&&' ? 'keep_falsy' : 'keep_truthy'
  return `(bf->${keep}(${l}) || [scalar(${r})])->[0]`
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
 * Lowering for the predicate body of a filter / every / some / find,
 * plus the same shape used by `renderBlockBodyCondition` for complex
 * block-body filters. Identifiers resolve against:
 *   - the predicate's loop param (`$param`),
 *   - `localVarMap` aliases declared inside the block body, then
 *   - a bare `$name` fallback for signals captured by the closure.
 *
 * Methods that have no filter-context meaning (template-literal,
 * arrow-fn, conditional, unsupported) fall back to the `'1'` literal
 * the original switch's `default` arm returned — those shapes never
 * arose inside the predicates the adapter actually accepts.
 */
// Predicate-shaped higher-order methods (filter/every/some land here through
// nested `.filter(...)` chains). Module-level so `callbackMethod`, which runs
// for many nodes during template generation, reuses one set per process.
const PREDICATE_METHODS: ReadonlySet<string> = new Set([
  'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'every', 'some',
])

/**
 * `props.x` on a bare-props-form component flattens to the bare `$x` the
 * Mojo SSR caller binds each prop to (props arrive as individual `my $x`
 * vars, not a `$props` hashref). Single door for BOTH `member()` emitters
 * below (#2886) — `MojoFilterEmitter` lacked this decision entirely
 * (#2879's cross-adapter follow-up), silently reaching `$props->{x}`, a
 * Perl variable never declared under `use strict`. Returns null for any
 * other receiver, including a `props` a binding shadows (`isBound`,
 * #3693), so callers fall through to their generic member lowering —
 * `props.a.b` flattens only the inner hop, then the caller's own recursion
 * appends `.b`.
 */
function flattenPropsMember(
  object: ParsedExpr,
  property: string,
  isBound: (name: string) => boolean,
  propsObject: string,
): string | null {
  if (isRootPropsObject(object, isBound, propsObject)) return `$${property}`
  return null
}


/**
 * JS `undefined` in a template: the runtime's `$BarefootJS::UNDEF`, which the
 * `bf` helper exposes as `bf->undefined` (spec/js-undefined-value.md, rollout
 * step U5). Perl's `undef` is JS `null`.
 */
export const MOJO_UNDEFINED = 'bf->undefined'

/**
 * Spell a nil-test plan (`x === null` / `x === undefined` / `x == null`,
 * `spec/js-undefined-value.md` "Decisions" (7)) through the runtime's
 * `is_null` / `is_undefined` / `is_nullish`. Never Perl's own `defined`,
 * which `UNDEF` passes, nor a numeric `== undef`, which reads a present `0`
 * as absent (#3435).
 */
function spellNilTest(helper: NilTestHelper, negated: boolean, operand: string): string {
  const test = `bf->${helper}(${operand})`
  return negated ? `!${test}` : test
}

/**
 * A `===` / `!==` / `==` / `!=` against a nil literal that reached the
 * emitter without a nil-test plan: spelled as the plan would, strict against
 * `null` / `undefined` and nullish for the loose forms.
 */
function emitNullishEquality(
  op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string,
): string | null {
  if (op !== '===' && op !== '!==' && op !== '==' && op !== '!=') return null
  const isNullish = (expr: ParsedExpr) => (expr.kind === 'literal' && expr.literalType === 'null') ||
    (expr.kind === 'identifier' && expr.name === 'undefined')
  const literal = isNullish(right) ? right : isNullish(left) ? left : null
  if (literal === null) return null
  const operand = literal === right ? left : right
  const helper: NilTestHelper = op === '==' || op === '!=' ? 'is_nullish' : literal.kind === 'literal' ? 'is_null' : 'is_undefined'
  return spellNilTest(helper, op === '!==' || op === '!=', emit(operand))
}

/**
 * JS `l ?? r` in a value position, boxed the way `spellLogical` boxes `&&` /
 * `||`: `keep_nonnil(l)` is the one-element arrayref `[l]` unless `l` is
 * `null` or `undefined`, so Perl's `||` stops at `l`'s box exactly when JS
 * returns `l` and builds `[r]` only otherwise (the short circuit). `0`, `''`
 * and `false` are present, as in JS. Perl's `//` would keep `UNDEF`.
 */
function spellNullish(l: string, r: string): string {
  return `(bf->keep_nonnil(${l}) || [scalar(${r})])->[0]`
}

/**
 * A non-computed member read `obj.k` (#3848 U5). JS reads a key the object
 * does not have as `undefined`, Perl's `->{k}` as `undef` (JS `null`), so a
 * field Phase 1 does not prove present (optional, nullable or untyped) reads
 * through the runtime's `bf->get`, which gives `UNDEF` on a miss. A field the
 * declared type proves present and non-nil keeps the native `->{k}` read. A
 * `?.`-written read is `bf->get_opt`, `undefined` over a nullish receiver.
 */
function memberRead(
  object: ParsedExpr,
  property: string,
  optional: boolean,
  receiver: string,
  typing: ScopedOperandTyping,
): string {
  const key = perlStringLiteral(property)
  if (optional) return `bf->get_opt(${receiver}, ${key})`
  const facts = operandFacts({ kind: 'member', object, property, computed: false, optional: false }, typing)
  return isNeverNil(facts) ? `${receiver}->{${property}}` : `bf->get(${receiver}, ${key})`
}

/**
 * `x?.length` (#3319): an optional-chained read yields JS's `undefined`
 * (`bf->undefined`) when the receiver is nullish, so `(x?.length ?? 0)`
 * falls back to `0` and a bare `x?.length` renders empty. A non-optional
 * `.length` is emitted unchanged.
 */
/**
 * The Perl lexical a callback param is bound to inside its `grep` block:
 * `$<param>`, unless an enclosing param of another name already reads as
 * that variable (a loop filter's param spelled as the row variable `$todo`,
 * with a nested callback param named `todo`), which the inner binding would
 * shadow; then the first of `$_bf_<param>`, `$_bf2_<param>`, … that no such
 * param reads as. An enclosing param of the same name is shadowed in JS too.
 */
function grepLexical(param: string, enclosing: ReadonlyMap<string, string>): string {
  const taken = (spelled: string) => [...enclosing].some(([name, s]) => name !== param && s === spelled)
  let lexical = `$${param}`
  for (let n = 1; taken(lexical); n++) lexical = n === 1 ? `$_bf_${param}` : `$_bf${n}_${param}`
  return lexical
}

/**
 * Spell a `+` plan (#3824 step 4) over the grouped operands `operand`
 * renders on demand, each at most once. Perl has no infix
 * JS `+`: two proven numbers take the runtime's IEEE `add`, a proven string
 * operand the host's `.` with the other operand through the runtime's JS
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
  if (spelled.kind === 'add') return `bf->add(${operand(0)}, ${operand(1)})`
  // Each boolean the operand can yield (a comparison, a ternary branch, an
  // `&&` / `||` operand) is materialized as a JSON boolean, so `plus` sees
  // `false`, not Perl's `''` / `0` (`(n > 0 && 2) + x` is `'falsex'`).
  if (spelled.kind === 'plus') return `bf->plus(${groupBinaryOperand(left, value(left))}, ${groupBinaryOperand(right, value(right))})`
  const term = (side: 0 | 1, stringify: boolean): string => {
    const e = side === 0 ? left : right
    if (!stringify) return operand(side)
    if (isBooleanResultParsed(e, isBooleanName)) return `bf->bool_str(${operand(side)})`
    // A comparison an operand returns (`'v=' + (n > 0 && 'y')`) prints as JS
    // does, through the rewrite `stringifyBooleanBranches` makes.
    const rewritten = stringifyBooleanBranches(e)
    return `bf->to_string(${rewritten === e ? operand(side) : groupBinaryOperand(rewritten, emit(rewritten))})`
  }
  return `${term(0, spelled.stringify[0])} . ${term(1, spelled.stringify[1])}`
}

/**
 * The inline `grep` form of a `filter` / `every` / `some` predicate, its
 * param bound by name from `$_` (#3542); `null` for the `find*` methods,
 * which return an element or an index and have no inline form.
 */
function grepPredicate(method: string, paramVar: string, predBody: string, arrayExpr: string): string | null {
  // The identity filter's synthesized param (`.filter(Boolean)`) is `_`,
  // which already reads `$_`.
  const bind = paramVar === '$_' ? '' : `my ${paramVar} = $_; `
  if (method === 'filter') return `[grep { ${bind}${predBody} } @{${arrayExpr}}]`
  if (method === 'every') return `!(grep { ${bind}!(${predBody}) } @{${arrayExpr}})`
  if (method === 'some') return `!!(grep { ${bind}${predBody} } @{${arrayExpr}})`
  return null
}

function optionalLength(receiver: string, optional: boolean, read: (receiver: string) => string): string {
  return optional ? `(bf->is_nullish(${receiver}) ? ${MOJO_UNDEFINED} : ${read(receiver)})` : read(receiver)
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

export class MojoFilterEmitter implements ParsedExprEmitter {
  // The component's operand typing and the predicate's scope, which the
  // primitive plans read (#3824); untyped until the adapter calls `typedBy`.
  private operandTyping: OperandTyping = EMPTY_OPERAND_TYPING
  private operandScope: BindingScope = BindingScope.EMPTY

  get primitives(): PrimitiveInputs {
    return primitivesAt(this.operandTyping, this.operandScope, NATIVE_SAFE)
  }
  /** A boolean whose value leaves the expression, as a JSON boolean (#3824 step 5). */
  booleanValue(rendered: string): string {
    return `bf->boolean(${rendered})`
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
  // `@barefootjs/mojolicious/vite`'s docstring), so this file can be loaded
  // directly by Node's OWN native TypeScript type-stripping (enabled by
  // default since Node 22.18/23.6) rather than esbuild — and Node's
  // strip-only mode does not support parameter properties (`SyntaxError
  // [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]`), only plain type annotations.
  private readonly param: string
  private readonly localVarMap: Map<string, string>
  // Reports whether a getter/prop name is string-typed, so `===`/`!==`
  // against it lowers to `eq`/`ne` (#1672). Defaults to "never" for callers
  // that don't thread it through.
  private readonly isStringName: StringNameTest
  // Records a BF101 for nested callback shapes this emitter can only
  // degrade — `find*` and the non-predicate methods (#2038). Optional so
  // emitter construction stays possible without an adapter; a missing hook
  // keeps the old silent-degrade emit.
  private readonly onUnsupported?: (message: string, reason?: string) => void
  // The Perl variable each enclosing predicate's param reads as, by JS name
  // (#3542): a loop filter's param reads the loop's row variable, and an
  // enclosing callback's param its own `grep` lexical. The binding decides
  // the spelling; nothing renames variables in the rendered text.
  private readonly enclosingParams: ReadonlyMap<string, string>
  // The Perl variable this predicate's own param reads as.
  private readonly paramVar: string
  // Whether a binding enclosing the predicate (a loop row) binds `name`.
  private readonly isOuterBound: (name: string) => boolean
  // The component's props object identifier (`BindingScope.propsObject`).
  private readonly propsObject: string
  // Whether a getter/prop name is declared `number`, so a strict equality
  // against it keeps numeric `==` (`emitPerlEquality`).
  private readonly isNumberName: (n: string, componentProperty?: boolean) => boolean

  constructor(
    param: string,
    localVarMap: Map<string, string>,
    isStringName: StringNameTest = () => false,
    onUnsupported?: (message: string, reason?: string) => void,
    enclosingParams: ReadonlyMap<string, string> = new Map(),
    paramVar = `$${param}`,
    isOuterBound: (name: string) => boolean = () => false,
    isNumberName: (n: string, componentProperty?: boolean) => boolean = () => false,
    propsObject: string = PROPS_OBJECT_IDENTIFIER,
  ) {
    this.param = param
    this.localVarMap = localVarMap
    this.isStringName = isStringName
    this.onUnsupported = onUnsupported
    this.enclosingParams = enclosingParams
    this.paramVar = paramVar
    this.isOuterBound = isOuterBound
    this.propsObject = propsObject
    this.isNumberName = isNumberName
  }

  identifier(name: string): string {
    if (name === this.param) return this.paramVar
    const enclosing = this.enclosingParams.get(name)
    if (enclosing) return enclosing
    const signal = this.localVarMap.get(name)
    if (signal) return `$${signal}`
    // The unbound `undefined` identifier is the constant.
    if (name === 'undefined' && !this.isOuterBound(name)) return MOJO_UNDEFINED
    return `$${name}`
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return perlStringLiteral(String(value))
    if (literalType === 'boolean') return value ? '1' : '0'
    if (literalType === 'null') return 'undef'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // This predicate's own param, an enclosing callback's or an enclosing
    // loop row's binding spelled `props` is that binding (#3693).
    const flat = flattenPropsMember(object, property, n => n === this.param || this.enclosingParams.has(n) || this.isOuterBound(n), this.propsObject)
    if (flat !== null) return flat
    // `.length` goes through the runtime's `bf->length`, which counts an
    // array ref's elements and a string's UTF-16 code units. That covers a
    // higher-order result (`x.tags.filter(t => t.active).length > 0`, whose
    // emit is an anonymous array ref `[grep ...]`, #1443) and a row item's
    // string field (`i.name.length`, #3439) alike; `->{length}` dies on a
    // string under `strict refs`.
    if (property === 'length') {
      return optionalLength(emit(object), optional, obj => `bf->length(${obj})`)
    }
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, emit(object), this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    return emitIndexAccessPerl(object, index, emit, this.isStringName)
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // Signal getter calls: filter() → $filter
    if (callee.kind === 'identifier' && args.length === 0) {
      return `$${callee.name}`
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
   * boolean, which `strict_eq` tells from the number `1` / `0` Perl holds it
   * as otherwise (#3824 step 8).
   */
  private strictEqOperands(left: ParsedExpr, right: ParsedExpr): [string, string] {
    return [groupBinaryOperand(left, emitParsedValue(left, this)), groupBinaryOperand(right, emitParsedValue(right, this))]
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const nullishEquality = emitNullishEquality(op, left, right, emit)
    if (nullishEquality !== null) return nullishEquality
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    // Each path renders each operand subtree once: a strict equality reads
    // both as values, `+` only the forms its spelling uses, and every other
    // operator the forms below. Rendering both would revisit every nested
    // operand once per level, exponential in the depth.
    const strict = spellPerlStrictEq(strictEqSpelling(op, left, right, plan), () => this.strictEqOperands(left, right))
    if (strict !== null) return strict
    const operand = (side: 0 | 1): string => (side === 0 ? groupBinaryOperand(left, emit(left)) : groupBinaryOperand(right, emit(right)))
    if (op === '+') return spellPerlPlus(plan, left, right, operand, emit, () => false, (e) => emitParsedValue(e, this))
    const l = operand(0)
    const r = operand(1)
    const equality = emitPerlEquality(op, left, right, l, r, { isStringName: this.isStringName, isNumberName: this.isNumberName })
    if (equality !== null) return equality
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `bf->${PERL_ARITHMETIC_HELPER[helper]}(${l}, ${r})`
    // JS `+ - *` over numbers goes through the runtime, which computes
    // the IEEE double JS does (a 64-bit IV or a wider NV would not) and
    // yields Infinity / NaN for a zero divisor (#3454).
    const arithmetic = ARITHMETIC_HELPERS[op]
    if (arithmetic) return `bf->${arithmetic}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `bf->${relational}(${l}, ${r})`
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
    _restArgs: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // Filter context only meaningfully handles the predicate methods
    // (filter / every / some land here through nested `.filter(...)` chains).
    // Sort / reduce / flatMap have no scalar Perl form here — the old
    // `default` arm degraded them to the truthy sentinel, silently rewriting
    // the predicate, so surface BF101 instead (#2038).
    if (!PREDICATE_METHODS.has(method)) {
      const refusal = nestedCallbackRefusal(method, CALLBACK_LOWERING.adapterName)
      this.onUnsupported?.(refusal.message, refusal.suggestion)
      return '1'
    }
    // The predicate body is also a filter context, but with this
    // callback's own `param` (potentially shadowing the outer one),
    // so we spin up a nested emitter with the inner param.
    const param = arrow.params[0]
    const predicate = arrow.body
    const arrayExpr = emit(object)
    // The callback's param is a lexical bound from `$_`, so an enclosing
    // param stays reachable inside the nested `grep` (`$_` would shadow it).
    const enclosing = new Map(this.enclosingParams).set(this.param, this.paramVar)
    const paramVar = grepLexical(param, enclosing)
    const predicateScope = this.operandScope.enterCallback([param])
    const predBody = truthyTest(
      planTest(predicate, this.operandTyping.at(predicateScope), NATIVE_SAFE),
      emitParsedExpr(
        predicate,
        new MojoFilterEmitter(param, this.localVarMap, this.isStringName, this.onUnsupported, enclosing, paramVar, this.isOuterBound, this.isNumberName, this.propsObject)
          .typedBy(this.operandTyping, predicateScope),
      ),
    )
    const grep = grepPredicate(method, paramVar, predBody, arrayExpr)
    if (grep !== null) return grep
    // `find` / `findIndex` / `findLast` / `findLastIndex` return an element
    // (or index), not a boolean — there is no inline grep form. Degrading to
    // the receiver silently changes predicate semantics, so be loud (#2038).
    const refusal = nestedCallbackRefusal(method, CALLBACK_LOWERING.adapterName)
    this.onUnsupported?.(refusal.message, refusal.suggestion)
    return arrayExpr
  }

  arrayLiteral(elements: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // Perl array ref: `[$a, $b]`. Filter-context use is rare (the
    // outer emitter routes most array-literal arrivals via
    // MojoTopLevelEmitter), but #1443's chain
    // `[a, b].filter(Boolean).join(' ')` can land here when the
    // outer `.filter()` recurses into a nested filter whose own
    // source is an array literal.
    return `[${elements.map(emit).join(', ')}]`
  }

  arrayMethod(
    method: ArrayMethod,
    object: ParsedExpr,
    args: ParsedExpr[],
    emit: (e: ParsedExpr) => string,
  ): string {
    // Filter-context array methods are vanishingly rare — predicates
    // operate on scalars, not arrays. Defer to the top-level rendering
    // (`join(sep, @{...})`) for any case that does land here so the
    // emission stays consistent across contexts.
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

  arrow(_params: string[], _body: ParsedExpr, _emit: (e: ParsedExpr) => string): string {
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
 * Lowering for top-level expressions whose identifiers resolve against
 * the Mojo template's stash (signals, props, locals introduced by
 * `% my $x = ...;` lines). Differs from the filter emitter mainly in
 *   - `conditional` is supported (filter predicates can't return
 *     ternaries),
 *   - the `unsupported` fallback drops to the regex pipeline so legacy
 *     shapes the AST can't classify still emit something coherent.
 */
export class MojoTopLevelEmitter implements ParsedExprEmitter {
  readonly primitives: PrimitiveInputs
  // Plain field + assignment, not a parameter property — see
  // `MojoFilterEmitter`'s constructor comment above for why.
  private readonly ctx: MojoEmitContext

  constructor(ctx: MojoEmitContext) {
    this.ctx = ctx
    this.primitives = { typing: () => ctx._operandTyping(), nativeSafe: NATIVE_SAFE }
  }

  /** Declared-`boolean` lookup for stringifying a logical expression (#3443). */
  private readonly isBooleanName = (name: string, componentProperty?: boolean): boolean =>
    this.ctx._isBooleanValueName(name, componentProperty)

  /** A boolean whose value leaves the expression, as a JSON boolean (#3824 step 5). */
  booleanValue(rendered: string): string {
    return `bf->boolean(${rendered})`
  }

  /** A concatenation operand, printed as JS `String()` does: a boolean as `true` / `false` (#3824 step 5). */
  private concatTerm(expr: ParsedExpr, rendered: string): string {
    return isBooleanResultParsed(expr, this.isBooleanName) ? `bf->bool_str(${rendered})` : this.ctx._jsStringOutput(expr, rendered)
  }

  /**
   * Registered-lowering seam (#2843): `emitParsedExpr`'s shared `call` case
   * tries every matcher here BEFORE `call()` itself, so a registered call
   * (the built-in `queryHref`, or any userland plugin) is recognised no
   * matter where it sits in the tree. `render` is what used to live inline
   * in `MojoAdapter.convertExpressionToPerl` before the object-literal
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
          return `bf->query(${qArgs.join(', ')})`
        }
        // Generic `helper-call` (#2069) — a userland `LoweringPlugin`'s
        // single runtime-helper invocation; `bf-><helper>(args…)` mirrors
        // the `query` helper's own naming convention.
        if (node.kind === 'helper-call' && isValidHelperId(node.helper)) {
          return `bf->${node.helper}(${node.args.map(emit).join(', ')})`
        }
        return null
      },
    }
  }

  identifier(name: string): string {
    // `undefined` nested inside a larger expression tree (#1897,
    // pagination's `props.isActive ? 'page' : undefined`) is the runtime's
    // `UNDEF`, a `null` identifier Perl's `undef` — the top-level
    // short-circuits don't see them.
    if (name === 'undefined') return MOJO_UNDEFINED
    if (name === 'null') return 'undef'
    // Module pure-string const (e.g. `const baseClasses = '...'` used in a
    // className template literal): inline the literal value rather than emit
    // `$baseClasses` against a stash variable that is never bound.
    const inlined = this.ctx.resolveModuleStringConst(name)
    if (inlined !== null) return inlined
    // Same for a literal const of any scope (`const totalPages = 5`,
    // #1897 pagination's `Page {currentPage()} of {totalPages}`).
    const literalConst = this.ctx.resolveLiteralConst(name)
    if (literalConst !== null) return literalConst
    return `$${name}`
  }

  literal(value: string | number | boolean | null, literalType: LiteralType, plan: PrimitivePlan | null): string {
    if (literalType === 'string') return perlStringLiteral(String(value))
    if (literalType === 'boolean') return value ? '1' : '0'
    if (literalType === 'null') return 'undef'
    return numberLiteral(value, plan)
  }

  member(object: ParsedExpr, property: string, computed: boolean, optional: boolean, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // `props.X` reads the root prop even where a loop binding shadows `X`
    // (#3314) — through the alias the loop header assigned — unless a
    // binding shadows `props` itself (#3693).
    if (this.ctx.isRootPropsObject(object)) return `$${this.ctx.rootPropReadName(property)}`
    // Static property access on a module object-literal const
    // (`variantClasses.ghost`, #1897) resolves at compile time — the
    // generic hash lowering below would dereference a Perl var that
    // doesn't exist server-side.
    const element = this.ctx.staticConstMember(object, property)
    if (element !== null) return emit(element)
    if (object.kind === 'identifier') {
      const staticValue = this.ctx.resolveStaticRecordLiteral(object.name, property)
      if (staticValue !== null) return staticValue
    }
    const obj = emit(object)
    if (property === 'length') {
      // `.length` goes through the shared `bf->length`, which dispatches on
      // the value at render time: an array ref counts its elements, a
      // string counts UTF-16 code units like JS (#2255 — Perl's builtin
      // `length()` counts codepoints). The receiver's type is not known
      // here for every shape — a named object type's string field
      // (`user().name.length`, #3439) reads like an array field — and the
      // array-only `scalar(@{...})` dies on a string under `strict refs`.
      return optionalLength(obj, optional, o => `bf->length(${o})`)
    }
    if (computed) return this.indexAccess(object, literalMemberIndex(property), emit, _plan)
    return memberRead(object, property, optional, obj, this.primitives.typing())
  }

  indexAccess(object: ParsedExpr, index: ParsedExpr, emit: (e: ParsedExpr) => string, _plan: PrimitivePlan | null): string {
    // A literal key of a literal const (`QS[-1]`) is a compile-time read (#3813).
    const key = staticIndexKey(index)
    const element = key === null ? null : this.ctx.staticConstMember(object, key)
    if (element !== null) return emit(element)
    return emitIndexAccessPerl(object, index, emit, (n: string, property?: boolean, path?: readonly string[]) => this.ctx._isStringValueName(n, property, path))
  }

  call(callee: ParsedExpr, args: ParsedExpr[], emit: (e: ParsedExpr) => string): string {
    // #3144: a zero-arg call to a component-body local bound to an
    // opaque call (`const label = makeLabel(); {label()}`) is NOT a
    // signal getter -- checked before the signal-getter branch below,
    // which would otherwise treat it as one and emit an unbound name.
    if (callee.kind === 'identifier' && args.length === 0 && this.ctx._isOpaqueLocalAccessorCall(callee.name)) {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Mojolicious template lowering — '${callee.name}' is a local bound to an opaque call (not a signal/memo getter), so there is no Mojolicious binding for its result in template scope.`,
        `The reference adapter runs '${callee.name}()' at render time. Add /* @client */ to defer this read to the client, or pre-compute the value in the backend.`,
      )
      return "''"
    }
    // Signal getter: count() → $count
    if (callee.kind === 'identifier' && args.length === 0) {
      return `$${callee.name}`
    }
    // Env-signal method call (#1922): `searchParams().get('sort')` is a real
    // method call on the per-request `$searchParams` reader object, not the
    // generic hash deref `member` would emit (`$searchParams->{get}`, which
    // drops the arg). Matches the local import binding (incl. an alias).
    if (this.ctx._searchParamsLocals.size > 0) {
      const sp = matchSearchParamsMethodCall(callee, args, this.ctx._searchParamsLocals)
      if (sp) {
        return `$searchParams->${sp.method}(${sp.args.map(emit).join(', ')})`
      }
    }
    // Identifier-path templatePrimitive (#1189): `JSON.stringify(x)` /
    // `Math.floor(x)` → `bf->json($x)` / `bf->floor($x)`. Args render
    // recursively through this same emitter so prop refs / signal calls
    // inside them get the standard transforms. Mirrors the Go adapter's
    // `call()` primitive dispatch. A wrong-arity call records BF101 and
    // returns the safe `''` placeholder (never silently emits a bad call).
    const path = identifierPath(callee)
    const spec = path ? MOJO_TEMPLATE_PRIMITIVES[path] : undefined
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
      // Don't fall through to the generic `emit(callee)` below — for a
      // member callee (`JSON.stringify`) that emits an invalid Perl
      // hash-deref (`$JSON->{stringify}`). Return the same safe
      // empty-string placeholder the other BF101 paths use.
      return "''"
    }
    // Array methods (`.join` and any others added to ArrayMethod, #1443)
    // are lifted into the `array-method` IR kind at parse time, so they
    // never reach this dispatcher. Per-method detection here would mix
    // value-builtin lowering with signal-call lowering — keeping them
    // separated forces every adapter to declare the full array-method
    // surface in one place (the `arrayMethod` emitter below).
    // #2994: any other identifier callee reaching here is a call to an
    // arbitrary JS function by bare name — a module-scope `function`/arrow
    // `const` helper being the repro shape. Zero-arg calls already
    // returned above as signal getters, so this is always a call WITH
    // args. Falling through to `emit(callee)` used to silently resolve the
    // bare name as a Perl var lookup (`$fmt`, undef under `strict` — a
    // runtime crash, not a silent empty render) and drop every argument.
    // Refuse loudly instead of guessing.
    if (callee.kind === 'identifier') {
      this.ctx._recordExprBF101(
        `Call to '${callee.name}(...)' has no Mojolicious template lowering — '${callee.name}' is not a signal getter, a registered template primitive, or a recognised lowering call, so there is no Perl binding for it in template scope.`,
        `A bare-name call to a module-scope helper (or any other JS-only function reference) only exists in the real JS runtime (Hono SSR / CSR) — Mojo::Template has no way to invoke it.`,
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
    if (coercion === 'undefined-keep') return `(bf->is_nullish(${operand}) ? bf->number('NaN') : ${operand})`
    return coercion === 'undefined' ? `bf->number(${operand})` : operand
  }

  /**
   * The operands of a strict equality, each read as a value: a boolean an
   * operand yields (a literal, a comparison, `!`) is materialized as a JSON
   * boolean, which `strict_eq` tells from the number `1` / `0` Perl holds it
   * as otherwise (#3824 step 8).
   */
  private strictEqOperands(left: ParsedExpr, right: ParsedExpr): [string, string] {
    return [groupBinaryOperand(left, emitParsedValue(left, this)), groupBinaryOperand(right, emitParsedValue(right, this))]
  }

  binary(op: string, left: ParsedExpr, right: ParsedExpr, emit: (e: ParsedExpr) => string, plan: PrimitivePlan | null): string {
    const nullishEquality = emitNullishEquality(op, left, right, emit)
    if (nullishEquality !== null) return nullishEquality
    // Preserve source grouping: a compound operand re-emitted as infix
    // text is otherwise re-parsed under THIS language's precedence —
    // `(count() + 2) * 3` would silently become `count + 2 * 3` (#2173).
    // Each path renders each operand subtree once (see the filter emitter's
    // `binary`).
    const strict = spellPerlStrictEq(strictEqSpelling(op, left, right, plan), () => this.strictEqOperands(left, right))
    if (strict !== null) return strict
    const operand = (side: 0 | 1): string => (side === 0
      ? this.coerceUndefinedOperand(op, left, right, groupBinaryOperand(left, emit(left)))
      : this.coerceUndefinedOperand(op, right, left, groupBinaryOperand(right, emit(right))))
    if (op === '+') return spellPerlPlus(plan, left, right, operand, emit, this.isBooleanName, (e) => emitParsedValue(e, this))
    const l = operand(0)
    const r = operand(1)
    const equality = emitPerlEquality(op, left, right, l, r, {
      isStringName: (n: string, property?: boolean, path?: readonly string[]) => this.ctx._isStringValueName(n, property, path),
      isNumberName: (n: string, property?: boolean) => this.ctx._isNumberValueName(n, property),
      isBooleanName: (n: string, property?: boolean) => this.ctx._isBooleanValueName(n, property),
    })
    if (equality !== null) return equality
    // `/` and `%` go through the runtime's JS division and remainder
    // (#3474, #3574).
    const helper = arithmeticHelper(op)
    if (helper) return `bf->${PERL_ARITHMETIC_HELPER[helper]}(${l}, ${r})`
    // JS `+ - *` over numbers goes through the runtime, which computes
    // the IEEE double JS does (a 64-bit IV or a wider NV would not) and
    // yields Infinity / NaN for a zero divisor (#3454).
    const arithmetic = ARITHMETIC_HELPERS[op]
    if (arithmetic) return `bf->${arithmetic}(${l}, ${r})`
    // `<` `<=` `>` `>=`: native only over two proven numbers, the runtime's
    // JS Abstract Relational Comparison otherwise (#3824 step 3).
    const relational = relationalHelper(op, plan)
    if (relational) return `bf->${relational}(${l}, ${r})`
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
   * The native form of a predicate: an inline `grep` for `filter` / `every` /
   * `some`, and the runtime's `bf->find*` helpers with a per-element coderef.
   * The shared chain picks it for a predicate the evaluator can't model (a
   * method-call predicate) and for the identity `.filter(x => x)`, which
   * composes through the array-method chain.
   */
  private _nativePredicate(method: PredicateMethod, param: string, predicate: ParsedExpr, arrayExpr: string): string {
    const predBody = this.ctx._renderPerlFilterTestPublic(predicate, param)
    const grep = grepPredicate(method, `$${param}`, predBody, arrayExpr)
    if (grep !== null) return grep
    const findHelper: Record<string, string> = { find: 'find', findIndex: 'find_index', findLast: 'find_last', findLastIndex: 'find_last_index' }
    return `bf->${findHelper[method]}(${arrayExpr}, sub { my $${param} = $_[0]; ${predBody} })`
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
    // Perl array ref. Identifiers inside elements resolve through the
    // top-level emitter so `[className, childClass]` becomes
    // `[$className, $childClass]` (the registry Slot's chain in
    // #1443). Empty `[]` stays as `[]` — a valid empty Perl array
    // ref that grep/join handle naturally.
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
    // `` `n=${count() + 1}` `` → Perl string concatenation
    // (`"n=" . ($count + 1)`), NOT double-quote interpolation. Perl only
    // interpolates simple `$var` reads inside `"..."`, so complex `${...}`
    // parts — arithmetic, helper calls (`bf->json(...)`), ternaries —
    // would render unevaluated if inlined into a quoted string.
    //   - Static chunks are emitted through `perlStringLiteral`, the
    //     single string-literal door, so literal text survives verbatim
    //     (control characters and EP tag delimiters included).
    //   - Expression terms whose Perl precedence is below `.` (binary /
    //     logical / conditional) wrap in parens so they bind before the
    //     concatenation.
    const terms: string[] = []
    parts.forEach((part, i) => {
      if (part.type === 'string') {
        if (part.value !== '') {
          terms.push(perlStringLiteral(part.value))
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
    if (terms.length === 0) return '""'
    return terms.join(' . ')
  }

  arrow(_params: string[], _body: ParsedExpr, _emit: (e: ParsedExpr) => string): string {
    // A bare arrow function never stands alone at a render position (it's
    // only meaningful as a callback argument, handled by `callbackMethod`).
    // Return the safe Perl empty-string literal `''` — consistent with the
    // BF101 / `unsupported` paths — so a stray emit can't produce a `<%= %>`
    // syntax error.
    return "''"
  }

  regex(_raw: string): string {
    // A standalone regex literal has no template render form (it only appears
    // as a `.replace(/re/, …)` argument the parser refuses upstream). Mirror
    // `arrow` / `unsupported` with the safe Perl empty-string literal.
    return "''"
  }

  unsupported(_raw: string, _reason: string): string {
    // Unreachable in the parse-first flow: `convertExpressionToPerl`
    // gates on `isSupported` before dispatching, and `isSupported`
    // recurses, so a top-level supported expression never contains an
    // `unsupported` node. Return a safe Perl empty-string literal in
    // case a future caller renders a node tree directly.
    return "''"
  }

  objectLiteral({ properties }: Extract<ParsedExpr, { kind: 'object-literal' }>, emit: (e: ParsedExpr) => string): string {
    // Reachable here in VALUE position (a `.map()` receiver/callback body, an
    // array-literal element, …) since `isSupportedValue` admits an object
    // literal whose every property value is itself supported
    // (expression-parser.ts, `checkSupport`'s `pos` parameter). Emit a Perl
    // hashref literal, quoted the same way `objectLiteralToPerlHashref`
    // quotes the spread-path literal.
    if (properties.length === 0) return '{}'
    // Spread (`{ ...t, editing: false }`, #2696 Step 2): real Perl hashref
    // construction is a flat key/value LIST — `%{$expr}` (hash-dereference)
    // interpolates every key/value pair of `$expr` into that list at its
    // source position, and Perl's own list-to-hash construction keeps the
    // LAST occurrence of a duplicate key, exactly matching JS spread's
    // left-to-right override. So every entry (prop or spread) contributes
    // its own list segment to ONE hashref literal — no merge CALL needed,
    // unlike the other 6 adapters.
    const parts = properties.map(p =>
      p.kind === 'spread' ? `%{${emit(p.expr)}}` : `${perlStringLiteral(p.key)} => ${emit(p.value)}`,
    )
    return `{ ${parts.join(', ')} }`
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
  return isBooleanResultParsed(expr, isBooleanName) ? `bf->bool_str(${emit(expr)})` : `bf->string(${emit(stringifyBooleanBranches(expr))})`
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
  return isBooleanResultParsed(expr, isBooleanName) ? `bf->bool_str(${emit(expr)})` : `bf->to_string(${emit(stringifyBooleanBranches(expr))})`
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
  return spelled.kind === 'parse' ? `bf->number('${spelled.text}')` : 'bf->neg(0)'
}

/**
 * Spell a unary-minus plan over `operand` (#3824 step 6): the runtime's
 * `neg`, JS `-ToNumber(x)` keeping the sign of zero, unless the plan names
 * the native operator.
 */
function negate(plan: PrimitivePlan | null, operand: string, native: () => string): string {
  return isNativePlan(plan, 'neg') ? native() : `bf->neg(${operand})`
}

/**
 * Spell a unary-`+` plan over `operand` (#3824 step 3): the operand itself
 * when the plan proves it a number, the runtime's JS ToNumber (`to_number`)
 * otherwise. A bare compound operand keeps its grouping, since the parent
 * sees only a `unary` node (`a * +(a - b)`).
 */
function toNumber(plan: PrimitivePlan | null, argument: ParsedExpr, operand: string): string {
  return isNativeToNumber(plan) ? groupBinaryOperand(argument, operand) : `bf->to_number(${operand})`
}

/**
 * Spell a `===` / `!==` plan over the operands `operands` renders, which it
 * calls only when the plan reads them (#3824 step 8):
 * Perl's `eq` / `ne` over two proven strings, `==` / `!=` over two proven
 * numbers or booleans (Perl holds a boolean as `1` / `''` / `0` or a JSON
 * boolean, which compare numerically), the folded constant, or the
 * runtime's `strict_eq`. Null for a nullish test and any other operator,
 * which keep their own lowering.
 */
export function spellPerlStrictEq(eq: StrictEqSpelling | null, operands: () => readonly [string, string]): string | null {
  if (eq === null || eq.kind === 'nullish') return null
  if (eq.kind === 'const') return eq.value ? '1' : '0'
  const [l, r] = operands()
  if (eq.kind === 'native') {
    if (eq.proof === 'string-pair') return `${l} ${eq.negated ? 'ne' : 'eq'} ${r}`
    return `${l} ${eq.negated ? '!=' : '=='} ${r}`
  }
  return `${eq.negated ? '!' : ''}bf->strict_eq(${l}, ${r})`
}
