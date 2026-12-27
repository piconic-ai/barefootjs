/**
 * What an expression's parsed tree proves where it disproves the `number` or
 * `boolean` type guessed for it (#4159).
 *
 * A string is proven by a string literal, a `+` with such an operand, a
 * `.join()` or `String()` call, or a choice between two of these. A boolean is
 * proven by a comparison, a `!`, a `Boolean()` call, or a choice between two of
 * these. An expression holding an optional chain proves no string: it can be
 * `undefined` or `NaN`.
 */

import ts from 'typescript'

/** The receiver of `node` when it is a call of the method `name`, else null. */
function methodReceiver(node: ts.Expression, name: string): ts.Expression | null {
  if (ts.isParenthesizedExpression(node)) return methodReceiver(node.expression, name)
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name
    ? node.expression.expression
    : null
}

function isProvenString(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node)) return isProvenString(node.expression)
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || methodReceiver(node, 'join')) return true
  if (ts.isBinaryExpression(node)) {
    return node.operatorToken.kind === ts.SyntaxKind.PlusToken && (isProvenString(node.left) || isProvenString(node.right))
  }
  if (ts.isConditionalExpression(node)) return isProvenString(node.whenTrue) && isProvenString(node.whenFalse)
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'String'
}

const COMPARISON_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.InstanceOfKeyword,
])

function isProvenBoolean(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node)) return isProvenBoolean(node.expression)
  if (ts.isPrefixUnaryExpression(node)) return node.operator === ts.SyntaxKind.ExclamationToken
  if (ts.isBinaryExpression(node)) return COMPARISON_OPERATORS.has(node.operatorToken.kind)
  if (ts.isConditionalExpression(node)) return isProvenBoolean(node.whenTrue) && isProvenBoolean(node.whenFalse)
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Boolean'
}

function holdsOptionalChain(node: ts.Node): boolean {
  return ts.isOptionalChain(node) || (ts.forEachChild(node, child => holdsOptionalChain(child) || undefined) ?? false)
}

/** Whether the expression `js` is a `Boolean(…)` call at its top. */
export function isBooleanConversion(js: string): boolean {
  const sourceFile = ts.createSourceFile('__type__.tsx', `(${js})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const [statement] = sourceFile.statements
  if (statement === undefined || !ts.isExpressionStatement(statement)) return false
  let node = statement.expression
  while (ts.isParenthesizedExpression(node)) node = node.expression
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Boolean'
}

/**
 * The type that replaces `guess` for the expression `js` (a signal seed or memo
 * body with its types stripped), or null to keep the guess.
 *
 * A `boolean` guess is overridden only for a `.filter(…).join(…)` call. The
 * template adapters that print a boolean as `true` / `false` rely on the
 * guess, so `String(list.includes(x))`, `'' + list.every(f)` or
 * `[list.includes(x)].join()` keeps it.
 */
export function disprovenTypeGuess(js: string, guess: 'number' | 'boolean'): 'string' | 'boolean' | null {
  const sourceFile = ts.createSourceFile('__type__.tsx', `(${js})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const [statement] = sourceFile.statements
  if (statement === undefined || !ts.isExpressionStatement(statement)) return null
  const { expression } = statement
  if (guess === 'number') {
    if (isProvenBoolean(expression)) return 'boolean'
    return !holdsOptionalChain(expression) && isProvenString(expression) ? 'string' : null
  }
  if (holdsOptionalChain(expression)) return null
  const joined = methodReceiver(expression, 'join')
  return joined !== null && methodReceiver(joined, 'filter') !== null ? 'string' : null
}
