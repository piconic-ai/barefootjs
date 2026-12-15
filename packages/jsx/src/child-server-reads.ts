import { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
import type { ComponentIR } from './types.ts'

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

/**
 * Resolve which supplied inputs can be read. An open spread makes the
 * presence of a key uncertain, so a default may run even if the JSX
 * also writes that key explicitly.
 */
export function childCallReadKeys(facts: ChildReadFacts, supplied: ReadonlySet<string>, spread = false): ReadonlySet<string> {
  const read = new Set<string>()
  const seen = new Set<string>()
  const pending = [facts.template]
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const key of possibleInputKeys(next, facts, supplied)) {
      if (seen.has(key)) continue
      seen.add(key)
      if (supplied.has(key)) read.add(key)
      const fallback = facts.defaults.get(key)
      if (fallback && (spread || !supplied.has(key))) pending.push(fallback)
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
