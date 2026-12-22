/**
 * The type of a signal seed, memo body or local const, read off its
 * expression tree (#4159). Deliberately syntactic: no checker, and no scope,
 * so a read of a name (`count()`, `props.x`) is `unknown`.
 *
 * Read from the tree, never from the source text: a suffix or prefix of the
 * text is not the expression's root. `'n=' + tags().length` ends in
 * `.length` and is a string, and `rows().filter(r => tags().includes(r))
 * .join('|')` holds an `.includes(` and is a string.
 *
 * An operator expression is typed only where its shape calls for it
 * ({@link inferTypeFromNode}). A type is more than a label to the template
 * adapters: typed `number`, `count() * 2` is computed with native arithmetic
 * instead of the runtime's JS helpers, which also handle a nil.
 */

import ts from 'typescript'
import type { TypeInfo } from './types.ts'

type Primitive = 'number' | 'boolean' | 'string'

/** Methods whose name fixes the result type. */
const METHOD_RESULTS: ReadonlyMap<string, Primitive> = new Map([
  ['some', 'boolean'],
  ['every', 'boolean'],
  ['includes', 'boolean'],
  ['indexOf', 'number'],
  ['findIndex', 'number'],
  ['findLastIndex', 'number'],
  ['lastIndexOf', 'number'],
  ['join', 'string'],
])

/** Array methods that return an array. */
const ARRAY_RESULTS: ReadonlySet<string> = new Set([
  'concat', 'filter', 'flat', 'flatMap', 'map', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted',
])

/** Operators that yield a boolean whatever their operands. */
const BOOLEAN_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.InstanceOfKeyword,
])

/** Operators that yield a number (or a bigint, or throw). */
const NUMERIC_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken,
  ts.SyntaxKind.CaretToken,
  ts.SyntaxKind.LessThanLessThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
])

function unknownType(): TypeInfo {
  return { kind: 'unknown', raw: 'unknown' }
}

function primitive(name: Primitive | 'null' | 'undefined'): TypeInfo {
  return { kind: 'primitive', raw: name, primitive: name }
}

function is(type: TypeInfo, name: Primitive): boolean {
  return type.kind === 'primitive' && type.primitive === name
}

/**
 * `node` without the wrappers that don't change its value. An object literal
 * in parentheses — how an expression-bodied arrow has to write one — keeps
 * them, and so stays `unknown`: typed `object`, go-template refuses such a
 * memo, including one whose members a later memo reads correctly.
 */
function unwrap(node: ts.ConciseBody): ts.ConciseBody {
  let current: ts.Node = node
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    if (ts.isParenthesizedExpression(current) && ts.isObjectLiteralExpression(current.expression)) break
    current = current.expression
  }
  return current as ts.ConciseBody
}

/**
 * The type of a `.length` / `.size` read or of a call of a method in
 * {@link METHOD_RESULTS}; null for any other node.
 */
function accessorType(node: ts.Node): TypeInfo | null {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'length' || node.name.text === 'size' ? primitive('number') : null
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null
  const result = METHOD_RESULTS.get(node.expression.name.text)
  return result ? primitive(result) : null
}

/** Whether `node` calls an array method on an array literal or on such a call. */
function isArrayLiteralChain(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
  if (!ARRAY_RESULTS.has(node.expression.name.text)) return false
  const receiver = unwrap(node.expression.expression)
  return ts.isArrayLiteralExpression(receiver) || isArrayLiteralChain(receiver)
}

function literalType(node: ts.Node): TypeInfo | null {
  if (ts.isNumericLiteral(node)) return primitive('number')
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return primitive('number')
  }
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return primitive('string')
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return primitive('boolean')
  if (node.kind === ts.SyntaxKind.NullKeyword) return primitive('null')
  if (ts.isIdentifier(node) && node.text === 'undefined') return primitive('undefined')
  if (ts.isArrayLiteralExpression(node) || isArrayLiteralChain(node)) return { kind: 'array', raw: 'unknown[]' }
  // A block body reads as `object`; the memo's fold or the checker refines it.
  if (ts.isObjectLiteralExpression(node) || ts.isBlock(node)) return { kind: 'object', raw: 'object' }
  return null
}

/** The type two operands share, when the value is one of them. */
function sharedType(a: TypeInfo, b: TypeInfo): TypeInfo {
  return a.kind === b.kind && a.primitive === b.primitive ? b : unknownType()
}

function binaryType(node: ts.BinaryExpression): TypeInfo {
  const operator = node.operatorToken.kind
  if (BOOLEAN_OPERATORS.has(operator)) return primitive('boolean')
  if (operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.CommaToken) return provenType(node.right)

  const left = provenType(node.left)
  const right = provenType(node.right)
  if (
    operator === ts.SyntaxKind.AmpersandAmpersandToken ||
    operator === ts.SyntaxKind.BarBarToken ||
    operator === ts.SyntaxKind.QuestionQuestionToken
  ) {
    return sharedType(left, right)
  }
  if (operator === ts.SyntaxKind.PlusToken) {
    if (is(left, 'string') || is(right, 'string')) return primitive('string')
    return is(left, 'number') && is(right, 'number') ? primitive('number') : unknownType()
  }
  if (NUMERIC_OPERATORS.has(operator) && (is(left, 'number') || is(right, 'number'))) return primitive('number')
  return unknownType()
}

function unaryType(node: ts.PrefixUnaryExpression): TypeInfo {
  if (node.operator === ts.SyntaxKind.ExclamationToken) return primitive('boolean')
  return provenType(node.operand).kind === 'unknown' ? unknownType() : primitive('number')
}

/**
 * The type the tree settles: a literal, an accessor, or an operator whose
 * result its operands decide. No guess — this is what an operand contributes
 * to the expression around it.
 */
function provenType(node: ts.ConciseBody): TypeInfo {
  const root = unwrap(node)
  const known = literalType(root) ?? accessorType(root)
  if (known) return known
  if (ts.isBinaryExpression(root)) return binaryType(root)
  if (ts.isPrefixUnaryExpression(root)) return unaryType(root)
  if (ts.isConditionalExpression(root)) return sharedType(provenType(root.whenTrue), provenType(root.whenFalse))
  return unknownType()
}

/**
 * The type the last operand suggests for the whole expression: a `.length` /
 * method call there, or a `??` fallback. Null when it ends in anything else.
 */
function lastOperandType(node: ts.ConciseBody): TypeInfo | null {
  const accessor = accessorType(node)
  if (accessor) return accessor
  if (ts.isPrefixUnaryExpression(node)) return lastOperandType(node.operand)
  if (ts.isConditionalExpression(node)) return lastOperandType(node.whenFalse)
  if (!ts.isBinaryExpression(node)) return null
  if (node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) return lastOperandType(node.right)
  const fallback = inferTypeFromNode(node.right)
  return fallback.kind === 'unknown' ? null : fallback
}

function isStringLiteral(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)
}

/** The leftmost value of an expression: a literal, a name or a call's receiver. */
function firstLeaf(node: ts.Node): ts.Node {
  if (ts.isBinaryExpression(node)) return firstLeaf(node.left)
  if (ts.isConditionalExpression(node)) return firstLeaf(node.condition)
  if (ts.isParenthesizedExpression(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) {
    return firstLeaf(node.expression)
  }
  return node
}

function lastLeaf(node: ts.Node): ts.Node {
  if (ts.isBinaryExpression(node)) return lastLeaf(node.right)
  if (ts.isConditionalExpression(node)) return lastLeaf(node.whenFalse)
  return node
}

/** Whether a `??` with a string fallback sits anywhere in the expression. */
function holdsStringFallback(node: ts.Node): boolean {
  const own = ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken && isStringLiteral(node.right)
  return own || (ts.forEachChild(node, child => holdsStringFallback(child) || undefined) ?? false)
}

/**
 * Whether the expression starts from an array literal, or ends in a string
 * literal and starts from one or reads a string fallback on the way:
 * `['a'].length + 1`, `'a' + x + 'b'`, `(x ?? 'a') + '!'`.
 */
function startsOrEndsLiteral(node: ts.ConciseBody): boolean {
  const first = firstLeaf(node)
  if (ts.isArrayLiteralExpression(first)) return true
  return isStringLiteral(lastLeaf(node)) && (isStringLiteral(first) || holdsStringFallback(node))
}

/** The first operand of an expression whose value is one of two (`a && b`, `c ? a : b`). */
function firstChoice(node: ts.Node): ts.Expression | null {
  if (ts.isConditionalExpression(node)) return node.whenTrue
  if (!ts.isBinaryExpression(node)) return null
  const operator = node.operatorToken.kind
  return operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken
    ? node.left
    : null
}

/**
 * The type of a whole expression. A literal or an accessor is its own type,
 * and `a ?? b` takes its fallback's (the left side is the maybe-absent read).
 * Any other operator expression is typed only when it ends in an accessor or
 * `??` fallback, or {@link startsOrEndsLiteral starts or ends in a literal};
 * its type is then what the operands prove. A choice between an unknown read and such a last operand
 * takes the latter's (`open() && tags().includes(x)`).
 */
export function inferTypeFromNode(node: ts.ConciseBody): TypeInfo {
  const root = unwrap(node)
  const known = literalType(root) ?? accessorType(root)
  if (known) return known
  if (ts.isBinaryExpression(root) && root.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    return inferTypeFromNode(root.right)
  }
  const last = lastOperandType(root)
  if (!last && !startsOrEndsLiteral(root)) return unknownType()
  const first = firstChoice(root)
  if (first && provenType(first).kind === 'unknown') return last ?? unknownType()
  return provenType(root)
}

/**
 * {@link inferTypeFromNode} for an expression that exists only as printed
 * JavaScript (a block memo's fold): parsed, then read off its tree.
 */
export function inferTypeFromExpressionText(js: string): TypeInfo {
  const sourceFile = ts.createSourceFile('__type__.tsx', `(${js})`, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX)
  const [statement] = sourceFile.statements
  // The parentheses added above are not the expression's own.
  return statement && ts.isExpressionStatement(statement) && ts.isParenthesizedExpression(statement.expression)
    ? inferTypeFromNode(statement.expression.expression)
    : unknownType()
}
