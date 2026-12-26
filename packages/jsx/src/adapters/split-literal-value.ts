/**
 * How one interpolation of a template-literal attribute is converted when a
 * ternary between string literals or a `Record` lookup splits the literal
 * into parts (`IRTemplatePart`). Its other values then reach an adapter on
 * their own, not as parts of a literal `emitParsedExpr` converts.
 */

import { inlineComputedConsts, type ComputedConstContext } from './computed-const.ts'
import { asCallbackMethodCall, mapParsedExpr, type ParsedExpr } from '../expression-parser.ts'
import type { IRMetadata, IRTemplatePart } from '../types.ts'
import { isChildrenPropParam } from '../types.ts'
import { isNeverNil, type OperandFacts, type ScopedOperandTyping } from './operand-typing.ts'
import { operandFacts } from './primitive-plan.ts'

export interface SplitLiteralContext {
  typing: ScopedOperandTyping
  computedConsts: ComputedConstContext | null
  /** {@link childrenPropNames} of the component. */
  childrenNames: ReadonlySet<string>
}

/** The names that bind the component's own `children`: a props param, renamed or not, or a `const { children } = props`. */
export function childrenPropNames(metadata: Pick<IRMetadata, 'propsParams' | 'localConstants'>): Set<string> {
  return new Set([
    ...metadata.propsParams.filter(isChildrenPropParam).map(p => p.name),
    ...(metadata.localConstants ?? []).filter(c => c.propsDestructure?.sourceKey === 'children').map(c => c.name),
  ])
}

const NULL_LITERAL: ParsedExpr = { kind: 'literal', value: null, literalType: 'null' }

/**
 * The expression to lower for `value`, one interpolation of the literal
 * split into `parts`. A literal without a ternary or a lookup is not split,
 * so its value is returned as it is.
 *
 * The value is given back as a literal of its own, which the dispatcher
 * converts as it does the same literal without the branch
 * (`rewriteNilReadings`, `planToString`).
 *
 * A value that may be JSX the parent rendered ({@link mayBeMarkup}) has only
 * its nil converted: it is text already, in a type of the runtime's own that
 * ToString does not read.
 */
export function splitLiteralValue(
  parts: readonly IRTemplatePart[],
  value: Extract<IRTemplatePart, { type: 'expression' }>,
  ctx: SplitLiteralContext,
): ParsedExpr {
  if (!parts.some(part => part.type === 'ternary' || part.type === 'lookup')) return value.parsed
  const text: ParsedExpr = { kind: 'template-literal', parts: [{ type: 'expression', expr: value.parsed }] }
  const read = inlineComputedConsts(value.parsed, ctx.computedConsts)
  if (!readsChildren(read, ctx.childrenNames) && !mayBeMarkup(read, ctx.typing)) return text
  if (isNeverNil(operandFacts(read, ctx.typing))) return value.parsed
  return {
    kind: 'conditional',
    test: { kind: 'binary', op: '==', left: value.parsed, right: NULL_LITERAL },
    consequent: text,
    alternate: value.parsed,
  }
}

/**
 * Whether a value may hold JSX the parent rendered. Only a read can (a prop,
 * a row field, a getter), or an expression that yields one of its operands;
 * any other expression makes a value of its own. A read counts when its type
 * does not rule JSX out ({@link typeMayBeMarkup}).
 */
function mayBeMarkup(expr: ParsedExpr, typing: ScopedOperandTyping): boolean {
  switch (expr.kind) {
    case 'logical':
      return mayBeMarkup(expr.left, typing) || mayBeMarkup(expr.right, typing)
    case 'conditional':
      return mayBeMarkup(expr.consequent, typing) || mayBeMarkup(expr.alternate, typing)
    case 'array-method':
      return mayBeMarkup(expr.object, typing)
    case 'call': {
      const callback = asCallbackMethodCall(expr)
      if (callback) return mayBeMarkup(callback.object, typing)
      return expr.args.length === 0 && typeMayBeMarkup(operandFacts(expr, typing))
    }
    default:
      return typeMayBeMarkup(operandFacts(expr, typing))
  }
}

/** A prop that takes JSX is untyped here, or typed as an object. */
function typeMayBeMarkup(facts: OperandFacts): boolean {
  if (facts.types.has('unknown')) return true
  if (!facts.types.has('object')) return false
  return !facts.array || !facts.element || typeMayBeMarkup(facts.element)
}

/** `children` holds rendered text whatever its declared type (`children: string`). */
function readsChildren(expr: ParsedExpr, childrenNames: ReadonlySet<string>): boolean {
  let found = false
  mapParsedExpr(expr, e => {
    found ||= e.kind === 'member' ? e.property === 'children' : e.kind === 'identifier' && childrenNames.has(e.name)
    return null
  })
  return found
}
