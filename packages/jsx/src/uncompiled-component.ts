/**
 * An exported 'use client' component that returns JSX but yields no IR compiles
 * to no template and no client JS. Report it instead of staying silent.
 *
 * A file without the directive is left alone: a hand-written server component
 * (try/catch, request context) gets no output either, yet runs as-is when the
 * server imports its source.
 */

import ts from 'typescript'
import type { AnalyzerContext } from './analyzer-context.ts'
import { getSourceLocation } from './analyzer-context.ts'
import { isRenderedOnlyAsComponent } from './analyzer.ts'
import { createError, ErrorCodes } from './errors.ts'
import { isFunctionScope } from './in-place-function.ts'
import type { CompilerError } from './types.ts'

export function uncompiledComponentErrors(ctx: AnalyzerContext): CompilerError[] {
  const node = ctx.componentNode
  if (!ctx.hasUseClientDirective || !node?.body || !ctx.isExported) return []
  // A diagnostic that already fails the build says why.
  if (ctx.errors.some(e => e.severity === 'error')) return []
  // A function the file calls, or one that takes other than props, is a helper.
  if (!isRenderedOnlyAsComponent(ctx) || !returnsJsx(node.body)) return []

  return [createError(
    ErrorCodes.UNSUPPORTED_JSX_PATTERN,
    getSourceLocation(node, ctx.sourceFile, ctx.filePath),
    {
      message: `Component '${ctx.componentName}' returns JSX in a form that cannot be compiled, so it would produce no template.`,
      suggestion: {
        message:
          'End the component with a `return` of an element or `null`, and choose between elements with ' +
          'early `if (…) return <…/>` statements or a conditional expression (not a `switch`, `try` or loop).',
      },
    },
  )]
}

/** Whether a `return` of the component itself (not of a nested function) gives JSX. */
function returnsJsx(body: ts.ConciseBody): boolean {
  if (!ts.isBlock(body)) return isJsxValue(body)
  const visit = (node: ts.Node): boolean => {
    if (isFunctionScope(node)) return false
    if (ts.isReturnStatement(node)) return !!node.expression && isJsxValue(node.expression)
    return !!ts.forEachChild(node, child => visit(child) || undefined)
  }
  return visit(body)
}

/**
 * Whether the expression's own value is JSX. JSX passed to a call or held in an
 * object does not count: the function need not be a component then.
 */
function isJsxValue(node: ts.Expression): boolean {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true
  if (
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
  ) return isJsxValue(node.expression)
  if (ts.isConditionalExpression(node)) return isJsxValue(node.whenTrue) || isJsxValue(node.whenFalse)
  if (ts.isBinaryExpression(node)) {
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        return isJsxValue(node.left) || isJsxValue(node.right)
      case ts.SyntaxKind.AmpersandAmpersandToken:
      case ts.SyntaxKind.CommaToken:
        return isJsxValue(node.right)
      default:
        return false
    }
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.some(isJsxValue)
  return false
}
