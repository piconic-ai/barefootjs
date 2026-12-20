import { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
import type { ParsedExpr } from './expression-parser.ts'
import type { ComponentIR, IRComponent, IRProp } from './types.ts'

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
export function childReadFacts(ir: Pick<ComponentIR, 'metadata' | 'root'>): ChildReadFacts {
  const { propsParams, propsObjectName, restPropsOmittedKeys } = ir.metadata
  const params = new Map(propsParams.filter(p => !p.isRest).map(p => [p.name, p.sourceName ?? p.name]))
  const restOmitted = new Set(restPropsOmittedKeys ?? (propsObjectName ? [] : params.values()))
  const defaults = new Map<string, InputReads>()
  for (const param of propsParams) {
    if ((param.defaultValue === undefined && !param.parsed) || param.isRest) continue
    const names = param.defaultFreeIdentifiers && new Set(param.defaultFreeIdentifiers)
    defaults.set(param.sourceName ?? param.name, inputReads(ir, params, restOmitted, { expr: param.parsed, names }))
  }
  return {
    template: inputReads(ir, params, restOmitted),
    defaults,
    restOmitted,
  }
}

function inputReads(
  ir: Pick<ComponentIR, 'metadata' | 'root'>,
  params: ReadonlyMap<string, string>,
  restOmitted: ReadonlySet<string>,
  propDefault?: ServerReadWalkOptions['propDefault'],
): InputReads {
  const { propsObjectName, restPropsName } = ir.metadata
  const keys = new Set<string>()
  let whole = false
  let rest = false
  walkServerReads(ir, () => {}, {
    propDefault,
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
  const supplied = new Set<string>()
  const defined = new Set<string>()
  const write = (name: string, knownDefined: boolean) => {
    supplied.add(name)
    if (knownDefined) defined.add(name)
    else defined.delete(name)
  }
  for (const { name, value, clientOnly } of props) {
    if (value.kind === 'spread') {
      applySpread(value.parsed, write, () => defined.clear())
    } else {
      write(name, !clientOnly && (value.kind !== 'expression' ||
        (!value.presenceOrUndefined && (value.parts !== undefined || isKnownDefinedExpression(value.parsed)))))
    }
  }
  return followDefaultReads(facts, supplied, defined)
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
    else write(property.key, isKnownDefinedExpression(property.value))
  }
}

function followDefaultReads(facts: ChildReadFacts, supplied: ReadonlySet<string>, defined: ReadonlySet<string>): ReadonlySet<string> {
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

function* possibleInputKeys(reads: InputReads, facts: ChildReadFacts, supplied: ReadonlySet<string>): Iterable<string> {
  yield* reads.keys
  if (reads.whole) {
    yield* supplied
    yield* facts.defaults.keys()
  } else if (reads.rest) {
    for (const key of supplied) {
      if (!facts.restOmitted.has(key)) yield key
    }
  }
}

/** Filter child inputs at each call site. Unknown receivers and spreads may read any input. */
export function childInputReadFilter(
  factsFor: (name: string) => ChildReadFacts | undefined,
): NonNullable<ServerReadWalkOptions['readsChildInput']> {
  const calls = new WeakMap<IRComponent, ReadonlySet<string> | undefined>()
  return ({ childCall, attrName, role }) => {
    if (!childCall || attrName === undefined || role === 'spread') return true
    if (!calls.has(childCall)) {
      const facts = factsFor(childCall.name)
      calls.set(childCall, facts && childCallReadKeys(facts, childCall.props))
    }
    return calls.get(childCall)?.has(attrName) ?? true
  }
}

/** Resolve receivers within a compilation unit, computing facts only for queried siblings. */
export function siblingChildInputReadFilter(
  components: readonly ComponentIR[],
): NonNullable<ServerReadWalkOptions['readsChildInput']> {
  const siblings = new Map(components.map(ir => [ir.metadata.componentName, ir]))
  const facts = new Map<string, ChildReadFacts>()
  return childInputReadFilter(name => {
    const sibling = siblings.get(name)
    if (!sibling) return undefined
    let read = facts.get(name)
    if (!read) {
      read = childReadFacts(sibling)
      facts.set(name, read)
    }
    return read
  })
}
