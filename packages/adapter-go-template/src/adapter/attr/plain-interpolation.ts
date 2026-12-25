/**
 * Which interpolations of a template literal print as one value wherever the
 * literal stands.
 *
 * html/template escapes a value in a URL, a style or a handler by the text
 * before it, and Phase 1 decides what is text: a ternary between literals, a
 * `Record` lookup or a const holding one becomes parts of the attribute
 * (`IRTemplatePart`). It reads only a literal that is the whole attribute
 * value. In a ternary that omits the attribute the literal is an expression,
 * so such an interpolation would print as a value there and hide its text
 * from html/template. The adapter does not decide it a second time: it takes
 * only what is a value for Phase 1 too, and the caller refuses the rest.
 */

import type { IRMetadata, ParsedExpr } from '@barefootjs/jsx'

interface PlainInterpolationScope {
  readonly constants: IRMetadata['localConstants']
  /** Whether a loop row or callback binds `name` at the current position. */
  isBound(name: string): boolean
}

/** Whether no interpolation of `literal` can be text, or a choice of texts, for Phase 1. */
export function hasPlainInterpolations(
  literal: Extract<ParsedExpr, { kind: 'template-literal' }>,
  scope: PlainInterpolationScope,
): boolean {
  return literal.parts.every(part => part.type === 'string' || isPlainValue(part.expr, scope, new Set()))
}

/** A read, a call or arithmetic over plain values. Anything else is not plain. */
function isPlainValue(expr: ParsedExpr, scope: PlainInterpolationScope, visited: ReadonlySet<string>): boolean {
  const plain = (e: ParsedExpr): boolean => isPlainValue(e, scope, visited)
  const argument = (e: ParsedExpr): boolean => e.kind === 'literal' || plain(e)
  switch (expr.kind) {
    case 'identifier':
      return isPlainRead(expr.name, scope, visited)
    case 'literal':
      // A string is text, a `MAP['key']` already read included.
      return expr.literalType !== 'string'
    case 'member':
      return plain(expr.object)
    case 'call':
      return plain(expr.callee) && expr.args.every(argument)
    case 'array-method':
      return plain(expr.object) && expr.args.every(argument)
    case 'unary':
      return plain(expr.argument)
    case 'binary':
      return plain(expr.left) && plain(expr.right)
    case 'logical':
      return plain(expr.left) && (plain(expr.right) || isEmptyString(expr.right))
    case 'template-literal':
      return expr.parts.every(part => part.type === 'string' || plain(part.expr))
    default:
      return false
  }
}

/** A name that is no const, or a const that holds a plain value or one string. */
function isPlainRead(name: string, scope: PlainInterpolationScope, visited: ReadonlySet<string>): boolean {
  if (scope.isBound(name)) return true
  const consts = scope.constants.filter(c => c.name === name && !c.propsDestructure)
  return consts.every(c => {
    if (!c.parsed || visited.has(name)) return false
    return c.parsed.kind === 'literal' || isPlainValue(c.parsed, scope, new Set([...visited, name]))
  })
}

function isEmptyString(expr: ParsedExpr): boolean {
  return expr.kind === 'literal' && expr.value === ''
}
