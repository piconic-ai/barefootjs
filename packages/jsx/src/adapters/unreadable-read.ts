/**
 * Reads of a component value no template can compute, where the server render
 * needs it (#4159).
 *
 * The shared substitution (`inlineComputedConsts`) gives every read it can a
 * value and leaves the rest as written, which renders empty. This refuses
 * what is left only where that is positively known to be wrong: the read is
 * at a position this component renders itself (or an input a same-file child
 * renders), and the value's shape is known to show there (`valueShape`). A
 * value handed on any other way (a context provider, an imported component,
 * the children of a component, a function a browser calls), or of a shape
 * nothing proves, builds as before.
 */
import { walkEvaluated, evaluatedWalkContext, type EvaluatedAt } from '../evaluated-expr-walk.ts'
import type { ParsedExpr } from '../expression-parser.ts'
import { isEventHandlerName } from '../event-handler-name.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { staticIndexKey } from '../static-const-member.ts'
import { walkTemplatePositions, type TemplatePosition } from '../template-position-walk.ts'
import type { ComponentIR, SourceLocation } from '../types.ts'
import { computedConstContext, inlineComputedConsts, unreadableCallbackShape, unreadableMemberShape, type ComputedConstContext } from './computed-const.ts'
import { recordSeedRefusal, type SeedRefusalCheck } from './seed-refusal-check.ts'
import { valueShape, type ValueShape } from './value-shape.ts'

/** `expr` as a read the server gets wrong, or `null`. */
function unreadableRead(
  expr: ParsedExpr,
  scope: BindingScope,
  called: boolean,
  ctx: ComputedConstContext,
): { name: string; shape: ValueShape } | null {
  if (expr.kind === 'identifier') {
    const shape = scope.isBound(expr.name) ? null : unreadableCallbackShape(expr.name, ctx)
    return shape === null ? null : { name: expr.name, shape }
  }
  if (expr.kind !== 'member' && expr.kind !== 'index-access' && expr.kind !== 'array-method') return null
  const { name, keys } = memberRoot(expr)
  if (name === null || !keys || scope.isBound(name)) return null
  const shape = unreadableMemberShape(name, keys, called || expr.kind === 'array-method', ctx)
  return shape === null ? null : { name, shape }
}

export function checkUnreadableReads(ir: ComponentIR, check: SeedRefusalCheck): void {
  if (!ir.metadata.localConstants?.some(c => c.parsed?.kind === 'unsupported' || c.containsArrow)) return
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  const walk = evaluatedWalkContext(ir.metadata, { component, module: BindingScope.EMPTY })
  const contexts = new Map<BindingScope, ComputedConstContext>()
  const context = (scope: BindingScope): ComputedConstContext => {
    let found = contexts.get(scope)
    if (!found) contexts.set(scope, found = computedConstContext(ir.metadata, name => scope.isBound(name)))
    return found
  }

  const refuse = (position: TemplatePosition, at: EvaluatedAt): void => {
    const inlined = inlineComputedConsts(position.expr, context(at.scope))
    // Each read the server gets wrong, with the shape of what JavaScript reads there.
    const wrong = new Map<ParsedExpr, { name: string; shape: ValueShape }>()
    walkEvaluated(inlined, at, { ...walk, entered: new Set() }, (e, eAt, use) => {
      const read = unreadableRead(e, eAt.scope, use === 'callee', context(eAt.scope))
      if (read) wrong.set(e, read)
    })
    if (wrong.size === 0) return
    // Text, and an input a child renders, show a difference only for a string
    // or a number; a test, an attribute or a loop shows it for any known shape.
    if (position.role === 'text' || position.childProp) {
      const printed = valueShape(inlined, e => wrong.get(e)?.shape ?? (e.kind === 'call' ? wrong.get(e.callee)?.shape ?? null : null))
      if (printed !== 'text') return
    }
    for (const { name, shape } of wrong.values()) {
      // A loop over such a const has the adapter's own refusal.
      if (shape === 'unknown' || (position.role === 'loop-array' && inlined.kind === 'identifier')) continue
      record(name, position.loc)
    }
  }

  const record = (name: string, loc: SourceLocation): void => {
    const advice = `Compute the value on the server and pass it as a prop`
    recordSeedRefusal(check, loc,
      `'${name}' is read where no template can compute it: it holds a callback with no template form, or an object literal ` +
      `with a method or a getter. The server render would show the value empty where JS computes it.`,
      `${advice}.`, `${advice}, or defer the read with /* @client */.`)
  }

  for (const position of check.positions) {
    if (position.slotted) continue
    if (position.childProp && !check.rendersInput?.(position)) continue
    refuse(position, { scope: position.scope, from: 'component' })
  }
}

/**
 * Which inputs a same-file component is known to render: it reads the prop at
 * a position of its own markup, not merely handing it on. Any other receiver
 * renders nothing that is known.
 */
export function siblingRenderedInputs(components: readonly ComponentIR[]): (position: TemplatePosition) => boolean {
  const siblings = new Map(components.map(ir => [ir.metadata.componentName, ir]))
  const rendered = new Map<string, Set<string>>()
  return ({ childCall, attrName, role }) => {
    const sibling = childCall && siblings.get(childCall.name)
    if (!sibling || attrName === undefined || role === 'spread') return false
    let inputs = rendered.get(childCall.name)
    if (!inputs) rendered.set(childCall.name, inputs = renderedProps(sibling))
    return inputs.has(attrName)
  }
}

function renderedProps(ir: ComponentIR): Set<string> {
  const { propsObjectName, propsParams } = ir.metadata
  const params = new Map(propsObjectName === null ? propsParams.filter(p => !p.isRest).map(p => [p.name, p.sourceName ?? p.name]) : [])
  const walk = evaluatedWalkContext(ir.metadata, { component: BindingScope.EMPTY, module: BindingScope.EMPTY })
  const found = new Set<string>()
  walkTemplatePositions(ir.root, position => {
    if (position.childProp || position.slotted || (position.attrName !== undefined && isEventHandlerName(position.attrName))) return
    walkEvaluated(position.expr, { scope: position.scope ?? BindingScope.EMPTY, from: 'component' }, { ...walk, entered: new Set() }, (e, at) => {
      if (e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === propsObjectName) found.add(e.property)
      else if (e.kind === 'identifier' && !at.scope.isBound(e.name) && params.has(e.name)) found.add(params.get(e.name)!)
    })
  }, BindingScope.EMPTY)
  return found
}

/** The identifier a member chain reads from, and the keys it reads when all are static. */
function memberRoot(expr: ParsedExpr): { name: string | null; keys: string[] | null } {
  let keys: string[] | null = []
  let current = expr
  while (current.kind === 'member' || current.kind === 'index-access' || current.kind === 'array-method') {
    const key: string | null = current.kind === 'member' ? current.property : current.kind === 'index-access' ? staticIndexKey(current.index) : current.method
    if (key === null) keys = null
    else keys?.unshift(key)
    current = current.object
  }
  return { name: current.kind === 'identifier' ? current.name : null, keys }
}
