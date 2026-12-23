/**
 * Whether an expression's parsed tree disproves the `number` or `boolean`
 * type guessed for it, its value being a string (#4159).
 *
 * A proof is a string literal, a `+` with such an operand, a `.join()` or
 * `String()` call, or a choice between two of these. An expression holding an
 * optional chain proves nothing: it can be `undefined` or `NaN`.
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

function holdsOptionalChain(node: ts.Node): boolean {
  return ts.isOptionalChain(node) || (ts.forEachChild(node, child => holdsOptionalChain(child) || undefined) ?? false)
}

/**
 * For the expression `js` (a signal seed or memo body with its types
 * stripped) whose guessed type is `guess`.
 *
 * A `boolean` guess is overridden only for a `.filter(…).join(…)` call. The
 * template adapters that print a boolean as `true` / `false` rely on the
 * guess, so `String(list.includes(x))`, `'' + list.every(f)` or
 * `[list.includes(x)].join()` keeps it.
 */
export function disprovesTypeGuess(js: string, guess: 'number' | 'boolean'): boolean {
  const sourceFile = ts.createSourceFile('__type__.tsx', `(${js})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const [statement] = sourceFile.statements
  if (statement === undefined || !ts.isExpressionStatement(statement)) return false
  const { expression } = statement
  if (holdsOptionalChain(expression)) return false
  if (guess === 'number') return isProvenString(expression)
  const joined = methodReceiver(expression, 'join')
  return joined !== null && methodReceiver(joined, 'filter') !== null
}
