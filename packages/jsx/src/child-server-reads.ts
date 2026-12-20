import { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { walkTemplatePositions, type TemplatePosition } from './template-position-walk.ts'
import type { ComponentIR, IRComponent, IRProp } from './types.ts'
import { BindingScope } from './scope/binding-scope.ts'
import { resolveStaticConstBinding } from './augment-inherited-props.ts'
import { isFullyStaticLiteral } from './static-literal.ts'
import { crossesUnit, resolveCallUnit } from './scope-units.ts'

interface InputReads {
  keys: ReadonlySet<string>
  whole: boolean
  rest: boolean
}

export interface ChildReadFacts {
  template: InputReads
  defaults: ReadonlyMap<string, InputReads>
  restOmitted: ReadonlySet<string>
}

/** Record template reads and each default's dependencies independently of any JSX caller. */
export function childReadFacts(
  ir: Pick<ComponentIR, 'metadata' | 'root'>,
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
): ChildReadFacts {
  const { propsParams, propsObjectName, restPropsOmittedKeys } = ir.metadata
  const params = new Map(propsParams.filter(p => !p.isRest).map(p => [p.name, p.sourceName ?? p.name]))
  const restOmitted = new Set(restPropsOmittedKeys ?? (propsObjectName ? [] : params.values()))
  const defaults = new Map<string, InputReads>()
  for (const param of propsParams) {
    if ((param.defaultValue === undefined && !param.parsed) || param.isRest) continue
    const names = param.defaultFreeIdentifiers && new Set(param.defaultFreeIdentifiers)
    defaults.set(param.sourceName ?? param.name, inputReads(ir, params, restOmitted, { propDefault: { expr: param.parsed, names } }))
  }
  return {
    template: inputReads(ir, params, restOmitted, { readsChildInput }),
    defaults,
    restOmitted,
  }
}

function inputReads(
  ir: Pick<ComponentIR, 'metadata' | 'root'>,
  params: ReadonlyMap<string, string>,
  restOmitted: ReadonlySet<string>,
  options: Pick<ServerReadWalkOptions, 'propDefault' | 'readsChildInput'>,
): InputReads {
  const { propsObjectName, restPropsName } = ir.metadata
  const keys = new Set<string>()
  let whole = false
  let rest = false
  walkServerReads(ir, () => {}, {
    ...options,
    visitPropAccess(name, key) {
      if (name === propsObjectName) {
        if (key === undefined) whole = true
        else keys.add(key)
        return
      }
      if (name === restPropsName) {
        if (key === undefined) rest = true
        else if (!restOmitted.has(key)) keys.add(key)
        return
      }
      const param = params.get(name)
      if (param !== undefined) keys.add(param)
    },
  })
  return { keys, whole, rest }
}

/** Whether evaluating the expression produces a value other than undefined. */
export function isKnownDefinedExpression(expr: ParsedExpr | undefined): boolean {
  switch (expr?.kind) {
    case 'literal':
    case 'template-literal':
    case 'object-literal':
    case 'array-literal':
    case 'arrow':
    case 'regex':
      return true
    case 'unsupported':
      return expr.callable === true || expr.operator === 'typeof'
    case 'unary':
      return ['!', '+', '-', '~'].includes(expr.op)
    case 'binary':
      return ['+', '-', '*', '/', '%', '**', '<<', '>>', '>>>', '&', '|', '^',
        '<', '<=', '>', '>=', '==', '!=', '===', '!==', 'in', 'instanceof'].includes(expr.op)
    case 'logical':
      return isKnownDefinedExpression(expr.left) && isKnownDefinedExpression(expr.right)
    case 'conditional':
      return isKnownDefinedExpression(expr.consequent) && isKnownDefinedExpression(expr.alternate)
    default:
      return false
  }
}

/** Resolve which supplied inputs can be read, including the defaults that can run. */
export function childCallReadKeys(facts: ChildReadFacts, props: readonly IRProp[]): ReadonlySet<string> {
  const { supplied, defined } = childCallInputs(props)
  return followDefaultReads(facts, supplied, defined)
}

function childCallInputs(props: readonly IRProp[]) {
  const supplied = new Map<string, IRProp>()
  const defined = new Set<string>()
  for (const prop of props) {
    const { name, value, clientOnly } = prop
    const write = (key: string, knownDefined: boolean) => {
      if (!clientOnly || !supplied.has(key)) supplied.set(key, prop)
      if (knownDefined && !clientOnly) defined.add(key)
      else defined.delete(key)
    }
    if (value.kind === 'spread') {
      // An unknown bag may omit any key, so the previous writer is still possible.
      applySpread(value.parsed, write, () => defined.clear())
    } else {
      write(name, value.kind !== 'expression' ||
        (!value.presenceOrUndefined && (value.parts !== undefined || isKnownDefinedExpression(value.parsed))))
    }
  }
  return { supplied, defined }
}

function applySpread(
  expr: ParsedExpr | undefined,
  write: (name: string, knownDefined: boolean) => void,
  unknown: () => void,
): void {
  if (expr?.kind !== 'object-literal') {
    unknown()
    return
  }
  for (const property of expr.properties) {
    if (property.kind === 'spread') applySpread(property.expr, write, unknown)
    else if (property.key !== '__proto__' || property.shorthand) write(property.key, isKnownDefinedExpression(property.value))
  }
}

function followDefaultReads(facts: ChildReadFacts, supplied: ReadonlyMap<string, IRProp>, defined: ReadonlySet<string>): ReadonlySet<string> {
  const read = new Set<string>()
  const seen = new Set<string>()
  const pending = [facts.template]
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const key of possibleInputKeys(next, facts, supplied)) {
      if (seen.has(key)) continue
      seen.add(key)
      if (supplied.has(key)) read.add(key)
      const fallback = facts.defaults.get(key)
      if (fallback && !defined.has(key)) pending.push(fallback)
    }
  }
  return read
}

function* possibleInputKeys(reads: InputReads, facts: ChildReadFacts, supplied: ReadonlyMap<string, IRProp>): Iterable<string> {
  yield* reads.keys
  if (reads.whole) {
    yield* supplied.keys()
    yield* facts.defaults.keys()
  } else if (reads.rest) {
    for (const key of supplied.keys()) {
      if (!facts.restOmitted.has(key)) yield key
    }
  }
}

/** Filter child inputs at each call site. A spread bag itself is still evaluated conservatively. */
export function childInputReadFilter(
  factsFor: (name: string) => ChildReadFacts | undefined,
): NonNullable<ServerReadWalkOptions['readsChildInput']> {
  const calls = new WeakMap<IRComponent, {
    supplied: ReadonlyMap<string, IRProp>
    reads?: ReadonlySet<string>
  }>()
  return (position, propsObjectName) => {
    const { childCall, attrName, role, loc } = position
    if (!childCall || attrName === undefined || role === 'spread') return true
    let inputs = calls.get(childCall)
    if (!inputs) {
      const { supplied, defined } = childCallInputs(childCall.props)
      const facts = factsFor(childCall.name)
      inputs = { supplied, reads: facts && followDefaultReads(facts, supplied, defined) }
      calls.set(childCall, inputs)
    }
    const winner = inputs.supplied.get(attrName)
    if (winner?.loc === loc) return inputs.reads?.has(attrName) ?? true
    // The emitter can still evaluate an explicit expression before the spread
    // overwrites its value, even when the child never reads this input.
    return winner?.value.kind === 'spread' && !isPlainChildInput(position, propsObjectName)
  }
}

function isPlainChildInput({ expr, role, scope }: TemplatePosition, propsObjectName?: ComponentIR['metadata']['propsObjectName']): boolean {
  if (role !== 'prop') return false
  return expr.kind === 'identifier' ||
    (expr.kind === 'member' && !expr.computed && !expr.optional && expr.object.kind === 'identifier' &&
      expr.object.name === propsObjectName && !scope?.isBound(expr.object.name))
}

/** Resolve receivers within a compilation unit, computing facts only for queried siblings. */
export function siblingChildInputReadFilter(
  components: readonly ComponentIR[],
  needsSerializedInputs?: (call: IRComponent, host: ComponentIR) => boolean,
): NonNullable<ServerReadWalkOptions['readsChildInput']> {
  const siblings = new Map(components.map(ir => [ir.metadata.componentName, ir]))
  const facts = new Map<string, ChildReadFacts>()
  const visiting = new Set<string>()
  const filter = childInputReadFilter(name => {
    const sibling = siblings.get(name)
    // Unknown and recursive receivers may still read the forwarded value.
    if (!sibling || visiting.has(name)) return undefined
    let read = facts.get(name)
    if (!read) {
      visiting.add(name)
      read = childReadFacts(sibling, (position, propsObjectName) =>
        !forwardsInput(position, sibling.metadata) ||
        !!(position.childCall && needsSerializedInputs?.(position.childCall, sibling)) ||
        filter(position, propsObjectName))
      visiting.delete(name)
      facts.set(name, read)
    }
    return read
  })
  return filter
}

/** Mark inputs that template call planning can omit. Independent roots still need their serialized inputs. */
export function markUnreadChildConsts(components: readonly ComponentIR[]): void {
  const units = new Map(components.map(ir => [ir.metadata.componentName, ir.metadata.scopeUnits]))
  const needsSerializedInputs = (call: IRComponent, host: ComponentIR) =>
    crossesUnit(resolveCallUnit(call, name => units.get(name)), host.metadata.scopeUnits?.root) !== false
  const readsChildInput = siblingChildInputReadFilter(components, needsSerializedInputs)
  for (const ir of components) {
    markLocalInputs(ir, (position, propsObjectName) =>
      needsSerializedInputs(position.childCall!, ir) || readsChildInput(position, propsObjectName))
  }
}

function markLocalInputs(
  ir: ComponentIR,
  readsChildInput: NonNullable<ServerReadWalkOptions['readsChildInput']>,
): void {
  const { localConstants, propsObjectName } = ir.metadata
  if (!localConstants.some(c => !c.isModule && c.declarationKind === 'const')) return
  walkTemplatePositions(ir.root, position => {
    const { childCall, expr, role, loc, attrName, scope } = position
    if (!childCall || role !== 'prop' || expr.kind !== 'identifier') return
    const constant = resolveStaticConstBinding(expr.name, localConstants, name => scope?.isBound(name) ?? false)
    if (!constant?.parsed || constant.isModule || constant.declarationKind !== 'const' ||
        isFullyStaticLiteral(constant.parsed) || readsChildInput(position, propsObjectName)) return
    const prop = childCall.props.find(prop => prop.loc === loc && prop.name === attrName)
    if (prop) prop.unreadInTemplate = true
  }, BindingScope.forComponent(propsObjectName))
}

/** Follow a forwarded prop without treating a wrapper's own computation as forwarding. */
function forwardsInput({ expr, role, scope }: TemplatePosition, metadata: ComponentIR['metadata']): boolean {
  if (role !== 'prop') return false
  if (expr.kind === 'identifier') {
    return !scope?.isBound(expr.name) && metadata.propsParams.some(param => param.name === expr.name && !param.isRest)
  }
  return expr.kind === 'member' && expr.object.kind === 'identifier' &&
    expr.object.name === metadata.propsObjectName && !scope?.isBound(expr.object.name)
}
