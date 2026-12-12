/**
 * Which values are JS numbers, for backends whose own number
 * stringification differs from JS's `Number::toString` (Perl prints
 * `%.15g` and spells the infinities `Inf`), and whose equality operators
 * need the operand's type.
 */

import type { ParsedExpr } from '../expression-parser.ts'
import type { StringNameTest } from './parsed-expr-emitter.ts'
import type { SsrSeedPlan } from '../ssr-seed-plan.ts'
import type { ComponentIR, TypeInfo } from '../types.ts'
import { isNumericArithmeticResult } from './parsed-expr-emitter.ts'
import { isRuntimeNumberLiteral } from './primitive-plan.ts'

/**
 * Number-typed signals, memos, props and same-file local consts: a strict
 * equality against one of them keeps Perl's numeric `==` / `!=`, where an
 * operand of unknown type goes through the runtime's `strict_eq`
 * (`emitPerlEquality`). `names` holds the bare spellings (a getter, a
 * destructured prop, a const), `props` the caller-facing keys a
 * `props.<key>` member reads. Whether a binding shadows a name is the
 * caller's scope question.
 */
export function collectNumberValueNames(ir: Pick<ComponentIR, 'metadata'>): { names: Set<string>; props: Set<string> } {
  const isNumber = (type: TypeInfo | null | undefined): boolean =>
    type?.kind === 'primitive' && type.primitive === 'number'
  const names = new Set<string>()
  const props = new Set<string>()
  for (const s of ir.metadata.signals) {
    if (isNumber(s.type)) names.add(s.getter)
  }
  for (const m of ir.metadata.memos ?? []) {
    if (isNumber(m.type)) names.add(m.name)
  }
  for (const p of ir.metadata.propsParams) {
    if (!isNumber(p.type)) continue
    props.add(p.sourceName ?? p.name)
    if (!ir.metadata.propsObjectName) names.add(p.name)
  }
  for (const c of ir.metadata.localConstants) {
    // The analyzer types an exponent literal (`const TINY = 1e-7`) `unknown`;
    // its parsed initializer still says it is a number.
    if (isNumber(c.type) || isNumberLiteralInitializer(c.parsed)) names.add(c.name)
  }
  return { names, props }
}

/** A number literal, written negated or not (`1e-7`, `-0`). */
function isNumberLiteralInitializer(expr: ParsedExpr | undefined): boolean {
  const literal = expr?.kind === 'unary' && expr.op === '-' ? expr.argument : expr
  return literal?.kind === 'literal' && literal.literalType === 'number'
}

/** The JS builtins a template calls that always return a number. */
const NUMBER_BUILTINS: ReadonlySet<string> = new Set(['Number'])
const NUMBER_MATH_METHODS: ReadonlySet<string> = new Set(['abs', 'ceil', 'floor', 'max', 'min', 'round'])

/**
 * Whether a call's callee is a builtin whose result is a JS number:
 * `Number(x)` or a non-computed `Math.<fn>` for a fixed `<fn>` set. Perl
 * computes these in doubles (`BarefootJS::Evaluator::_double`), so printing
 * the result with the host's own stringification drops digits
 * (`Math.max(0.1 + 0.2, 0)` → `0.3` under `%.15g`) or adds them on a perl
 * whose NV is wider than a double (`Math.abs(-7.6)` →
 * `7.59999999999999964` under `-Duselongdouble`, #3872).
 */
function isNumberBuiltinCall(callee: ParsedExpr): boolean {
  if (callee.kind === 'identifier') return NUMBER_BUILTINS.has(callee.name)
  return callee.kind === 'member' && !callee.computed &&
    callee.object.kind === 'identifier' && callee.object.name === 'Math' &&
    NUMBER_MATH_METHODS.has(callee.property)
}

/**
 * Whether an expression yields a JS NUMBER: arithmetic
 * ({@link isNumericArithmeticResult}), a call to a number-returning builtin
 * (`Number(x)`, `Math.abs(x)`, …), a read of a name `isNumberName`
 * accepts — a zero-argument getter call, a `props.<key>` member, or a bare
 * identifier — a number literal that is not a safe integer, or a ternary
 * with such a branch. Backends whose own number
 * stringification differs from JS (Perl spells the infinities `Inf` and
 * prints `%.15g`) route such a value through their `Number::toString`
 * helper wherever JS stringifies it: an output position, or an operand of
 * string concatenation (#3711). Whether a binding shadows the name is
 * `isNumberName`'s scope question.
 */
export function isNumberValuedExpr(
  expr: ParsedExpr | null | undefined,
  isStringName: StringNameTest,
  isNumberName: (n: string, componentProperty?: boolean) => boolean,
): boolean {
  if (!expr) return false
  if (isNumericArithmeticResult(expr, isStringName)) return true
  // A literal the plan spells through the runtime's `number` (#3824 step 6).
  if (isRuntimeNumberLiteral(expr)) return true
  // Either branch may be the value printed; the helper passes a string
  // branch through unchanged.
  if (expr.kind === 'conditional') {
    return isNumberValuedExpr(expr.consequent, isStringName, isNumberName) ||
      isNumberValuedExpr(expr.alternate, isStringName, isNumberName)
  }
  if (expr.kind === 'call') {
    if (isNumberBuiltinCall(expr.callee)) return true
    return expr.callee.kind === 'identifier' && expr.args.length === 0 && isNumberName(expr.callee.name)
  }
  if (expr.kind === 'member') {
    return !expr.computed && expr.object.kind === 'identifier' && expr.object.name === 'props' && isNumberName(expr.property, true)
  }
  return expr.kind === 'identifier' && isNumberName(expr.name)
}

/**
 * Signals and memos with a numeric static seed, or whose derived seed is
 * a JS number by construction: arithmetic, or a read of a
 * number-typed name or of an earlier such seed (an identity memo). Their
 * declared type is often `unknown` (`createMemo(() => count() / 0)` infers
 * none without a checker), so the seed's shape is the evidence (#3711).
 */
export function numberValuedSeedNames(
  plan: SsrSeedPlan,
  isStringName: StringNameTest,
  isNumberName: (n: string, componentProperty?: boolean) => boolean,
): Set<string> {
  const names = new Set<string>()
  const isNumber = (n: string, componentProperty?: boolean) =>
    isNumberName(n, componentProperty) || (!componentProperty && names.has(n))
  for (const step of plan.steps) {
    if (step.kind === 'env-reader' || step.origin === 'prop') continue
    if (step.kind === 'static' && typeof step.value === 'number') names.add(step.name)
    if (step.kind !== 'derived') continue
    if (isNumberValuedExpr(step.parsed, isStringName, isNumber)) names.add(step.name)
  }
  return names
}
