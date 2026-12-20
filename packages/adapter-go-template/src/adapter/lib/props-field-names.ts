/**
 * The Props struct field each props param is held in (#3572). One
 * allocation, read by every site that names a prop's Props field: the
 * struct and constructor emitters, the template's field reads
 * (`propDestructureAliases`, `propKeyFields`), and the signal/prop
 * shared-field checks (`state-fields.ts`).
 */

import {
  hasComputedDefault,
  isChildrenPropParam,
  walkServerReads,
  type CompilerError,
  type ComponentIR,
  type ParamInfo,
  type ServerReadWalkOptions,
} from '@barefootjs/jsx'
import { capitalizeFieldName } from './go-naming.ts'

export type PropsFieldMeta = Pick<ComponentIR['metadata'], 'propsParams' | 'signals' | 'memos'>

/** The field name `Children`, which only the children prop may hold. */
export const CHILDREN_FIELD = capitalizeFieldName('children')

/** The runtime sets the allocated JSX children field by name. */
function isReservedPropField(field: string): boolean {
  return field === CHILDREN_FIELD
}

/**
 * The Props struct field each props param is held in, by local binding.
 *
 * - The caller's children prop holds `Children`, renamed or not
 *   (`{ children: kids }`, #3572): that is the field the parent's children
 *   reach it through (`bf_with_children` sets `Children` by name, and
 *   `New<Comp>Props` copies the caller's `Input.Children`). When the caller
 *   key has multiple bindings, the first owns the payload field.
 * - Any other param is held in its LOCAL binding's field (`{ n: count }` →
 *   `Count`), what the template reads, unless that field is `Children`
 *   (`{ label: children }`): `Children` is reserved for the children
 *   payload, so the binding takes its caller-facing key's field instead
 *   (`Label`), with `_` appended while another prop, signal or memo field
 *   already has that name.
 *
 * The template's reads of a binding whose field is not its local's resolve
 * through `propDestructureAliases` (`propFieldAliases`).
 */
export function propsFieldNames(meta: PropsFieldMeta): ReadonlyMap<string, string> {
  const fields = new Map<string, string>()
  const displaced: { name: string; sourceName?: string }[] = []
  const taken = new Set<string>([
    ...(meta.signals ?? []).map(sig => capitalizeFieldName(sig.getter)),
    ...(meta.memos ?? []).map(m => capitalizeFieldName(m.name)),
  ])
  let childrenAllocated = false
  for (const param of meta.propsParams ?? []) {
    const ownsChildren: boolean = isChildrenPropParam(param) && !childrenAllocated
    const field = ownsChildren ? CHILDREN_FIELD : capitalizeFieldName(param.name)
    if (!ownsChildren && isReservedPropField(field)) {
      displaced.push(param)
      continue
    }
    fields.set(param.name, field)
    taken.add(field)
    childrenAllocated ||= ownsChildren
  }
  taken.add(CHILDREN_FIELD)
  for (const param of displaced) {
    let field = capitalizeFieldName(param.sourceName ?? param.name)
    while (taken.has(field)) field = `${field}_`
    fields.set(param.name, field)
    taken.add(field)
  }
  return fields
}

/** The Props struct field `param` is held in (`propsFieldNames`). */
export function propsFieldName(param: { name: string; sourceName?: string }, meta: PropsFieldMeta): string {
  return propsFieldNames(meta).get(param.name) ?? capitalizeFieldName(param.name)
}

/** Caller-facing prop key → its Props field (`CompileState.propKeyFields`). */
export function propKeyFields(meta: PropsFieldMeta): Map<string, string> {
  const fields = new Map<string, string>()
  const byLocal = propsFieldNames(meta)
  for (const param of meta.propsParams ?? []) {
    if (param.isRest) continue
    const key = param.sourceName ?? param.name
    const field = byLocal.get(param.name)
    if (field && !fields.has(key)) fields.set(key, field)
  }
  return fields
}

/** Plan the raw/defaulted representation before either Go emitter names a prop field. */
export function planDefaultedPropFields(
  ir: ComponentIR,
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
): { ir: ComponentIR; errors: CompilerError[] } {
  const { propsParams, propsObjectName, localConstants } = ir.metadata
  const bodyBindings = new Set(localConstants.filter(c => c.propsDestructure).map(c => c.name))
  const fields = propKeyFields(ir.metadata)
  const reserved = propsParams.filter(param => param.defaultValue !== undefined &&
    fields.get(param.sourceName ?? param.name) === CHILDREN_FIELD)
  const ordinary = signalDefaultBindings(ir, bodyBindings).filter(param => !reserved.includes(param))
  const errors = reservedDefaultErrors(ir, reserved, bodyBindings, readsChildInput)
  if (errors.length || ordinary.length === 0) return { ir, errors }

  const raw = new Set<string | undefined>()
  walkServerReads(ir, () => {}, {
    // Following an analyzer-generated body binding would count it as a raw read.
    followsThrough: read => read.kind !== 'const' || read.scope !== 'component' || !bodyBindings.has(read.name),
    visitPropAccess: (name, key) => {
      if (name === propsObjectName) raw.add(key)
    },
  })
  return { ir: addRawSignalProps(ir, ordinary.filter(p => raw.has(p.name) || raw.has(undefined))), errors }
}

function signalDefaultBindings(ir: ComponentIR, bodyBindings: ReadonlySet<string>): ParamInfo[] {
  const { propsObjectName, propsParams, signals } = ir.metadata
  if (!propsObjectName) return []
  const seedNames = new Set(signals.flatMap(({ parsed }) => parsed?.kind === 'identifier' ? [parsed.name] : []))
  const rawKeys = new Set(propsParams.filter(p => p.defaultValue === undefined).map(p => p.sourceName))
  return propsParams.filter(p => p.sourceName === undefined && !rawKeys.has(p.name) &&
    seedNames.has(p.name) && bodyBindings.has(p.name) && hasComputedDefault(p))
}

function reservedDefaultErrors(
  ir: ComponentIR,
  bindings: ParamInfo[],
  bodyBindings: ReadonlySet<string>,
  readsChildInput: ServerReadWalkOptions['readsChildInput'],
): CompilerError[] {
  if (bindings.length === 0) return []
  const { propsObjectName, signals } = ir.metadata
  const raw = new Set<string | undefined>()
  const defaulted = new Set<string>()
  const seedReads = new Set<string>()
  const readSignals = new Set<string>()
  walkServerReads(ir, read => {
    if (read.kind === 'signal') readSignals.add(read.name)
  }, {
    ...defaultedBindingWalk(defaulted, bodyBindings, propsObjectName),
    readsChildInput,
    visitPropAccess: (name, key) => {
      if (name === propsObjectName) raw.add(key)
    },
  })
  for (const signal of signals) {
    if (!readSignals.has(signal.getter)) continue
    walkServerReads(ir, () => {}, {
      ...defaultedBindingWalk(seedReads, bodyBindings, propsObjectName),
      propDefault: { expr: signal.parsed, names: signal.initialFreeIdentifiers },
    })
  }
  // A literal default used only by a seed already has a constructor path
  // without the computed-default split (e.g. children ?? 'missing').
  return bindings.filter(param => (hasComputedDefault(param) && seedReads.has(param.name)) ||
    (defaulted.has(param.name) && (raw.has(param.sourceName ?? param.name) || raw.has(undefined))))
    .map(param => ({
      code: 'BF101',
      severity: 'error',
      message: `The Go template adapter cannot render the defaulted binding '${param.name}' of reserved prop '${param.sourceName ?? param.name}' alongside its raw value or as a signal seed. The reserved field can receive its value after the props constructor runs.`,
      loc: param.defaultLoc ?? ir.root.loc,
      suggestion: { message: 'Pass the default as a regular prop or apply it where the template reads the reserved prop.' },
    }))
}

function defaultedBindingWalk(
  reads: Set<string>,
  bodyBindings: ReadonlySet<string>,
  propsObjectName: string | null,
): ServerReadWalkOptions {
  return {
    visitProp(name) {
      if (name !== propsObjectName) reads.add(name)
    },
    followsThrough(read) {
      if (read.kind !== 'const' || read.scope !== 'component' || !bodyBindings.has(read.name)) return true
      reads.add(read.name)
      return false
    },
  }
}

function addRawSignalProps(ir: ComponentIR, bindings: ParamInfo[]): ComponentIR {
  if (bindings.length === 0) return ir
  const { metadata } = ir
  const taken = new Set([
    ...propsFieldNames(metadata).values(),
    ...metadata.signals.map(signal => capitalizeFieldName(signal.getter)),
    ...metadata.memos.map(memo => capitalizeFieldName(memo.name)),
    ...metadata.localConstants.map(local => capitalizeFieldName(local.name)),
  ])
  const split = new Set(bindings)
  const propsParams = metadata.propsParams.flatMap(param => {
    if (!split.has(param)) return [param]
    let name = `bfRaw${capitalizeFieldName(param.name)}`
    while (taken.has(capitalizeFieldName(name))) name += '_'
    taken.add(capitalizeFieldName(name))
    const raw = { name, sourceName: param.name, type: param.type, optional: param.optional }
    return [raw, param]
  })
  return { ...ir, metadata: { ...metadata, propsParams } }
}
