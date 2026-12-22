/**
 * What kind of value an expression evaluates to, as far as its own syntax
 * says: enough to tell whether rendering nothing in its place is wrong.
 *
 * `text` is a string or number, which JSX prints. A `boolean` or an `array`
 * may print nothing (an array of functions, say), so only a position that
 * tests or writes it shows the difference. `unknown` proves nothing.
 */
import type { ParsedExpr } from '../expression-parser.ts'

export type ValueShape = 'text' | 'boolean' | 'array' | 'unknown'

const TEXT_METHODS = new Set([
  'join', 'toUpperCase', 'toLowerCase', 'trim', 'toString', 'toFixed', 'padStart', 'padEnd', 'repeat', 'charAt',
  'indexOf', 'lastIndexOf', 'findIndex', 'findLastIndex',
])
const BOOLEAN_METHODS = new Set(['some', 'every', 'includes', 'startsWith', 'endsWith'])
const ARRAY_METHODS = new Set(['map', 'filter', 'flatMap', 'sort', 'toSorted', 'toReversed', 'split'])
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '**'])
const COMPARISONS = new Set(['==', '===', '!=', '!==', '<', '<=', '>', '>='])

/** The shape of `expr`; `known` answers for the parts the caller knows better. */
export function valueShape(expr: ParsedExpr, known: (e: ParsedExpr) => ValueShape | null = () => null): ValueShape {
  const answer = known(expr)
  if (answer !== null) return answer
  const of = (e: ParsedExpr): ValueShape => valueShape(e, known)
  const same = (a: ParsedExpr, b: ParsedExpr): ValueShape => {
    const shape = of(a)
    return shape === of(b) ? shape : 'unknown'
  }
  switch (expr.kind) {
    case 'literal':
      // An empty string, zero, a boolean or `null` written in place renders as nothing would.
      return (expr.literalType === 'string' || expr.literalType === 'number') && expr.value ? 'text' : 'unknown'
    case 'template-literal':
      return 'text'
    case 'member':
      return expr.property === 'length' ? 'text' : 'unknown'
    case 'call':
      return expr.callee.kind === 'member' ? methodShape(expr.callee.property, expr.args) : 'unknown'
    case 'array-method':
      return methodShape(expr.method, expr.args)
    case 'array-literal':
      return 'array'
    case 'binary':
      return ARITHMETIC.has(expr.op) ? 'text' : COMPARISONS.has(expr.op) ? 'boolean' : 'unknown'
    case 'unary':
      return expr.op === '!' ? 'boolean' : expr.op === '-' ? 'text' : 'unknown'
    case 'logical':
      return expr.op === '&&' ? 'unknown' : same(expr.left, expr.right)
    case 'conditional':
      return same(expr.consequent, expr.alternate)
    default:
      return 'unknown'
  }
}

function methodShape(method: string, args: readonly ParsedExpr[]): ValueShape {
  if (TEXT_METHODS.has(method)) return 'text'
  if (BOOLEAN_METHODS.has(method)) return 'boolean'
  if (ARRAY_METHODS.has(method)) return 'array'
  if (method === 'reduce' || method === 'reduceRight') {
    const seed = args[1]
    return seed?.kind === 'literal' && (seed.literalType === 'string' || seed.literalType === 'number') ? 'text' : 'unknown'
  }
  return 'unknown'
}
