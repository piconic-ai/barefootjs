/**
 * Whether an expression's parsed tree proves its value is a string, whatever
 * its names hold (#4159): a string literal, a `+` with such an operand, a
 * `.join()` or `String()` call, or a choice between two of these.
 */

import ts from 'typescript'

function isStringCall(callee: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text === 'join'
  return ts.isIdentifier(callee) && callee.text === 'String'
}

function isProvenString(node: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(node)) return isProvenString(node.expression)
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return true
  if (ts.isBinaryExpression(node)) {
    return node.operatorToken.kind === ts.SyntaxKind.PlusToken && (isProvenString(node.left) || isProvenString(node.right))
  }
  if (ts.isConditionalExpression(node)) return isProvenString(node.whenTrue) && isProvenString(node.whenFalse)
  return ts.isCallExpression(node) && isStringCall(node.expression)
}

/** {@link isProvenString} for the expression `js`, a seed, body or initializer with its types stripped. */
export function isProvenStringExpression(js: string): boolean {
  const sourceFile = ts.createSourceFile('__type__.tsx', `(${js})`, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX)
  const [statement] = sourceFile.statements
  return statement !== undefined && ts.isExpressionStatement(statement) && isProvenString(statement.expression)
}
