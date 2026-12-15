import { walkServerReads, type ComponentIR } from '@barefootjs/jsx'

/** The JSX keys supplying the bindings a child's server render reads. */
export function childServerReadKeys(ir: Pick<ComponentIR, 'metadata' | 'root'>): ReadonlySet<string> {
  const { propsObjectName, restPropsName, propsParams } = ir.metadata
  const params = new Map(propsParams.filter(p => !p.isRest).map(p => [p.name, p.sourceName ?? p.name]))
  const declared = new Set(params.values())
  const reads = new Set<string>()
  walkServerReads(ir as ComponentIR, () => {}, {
    visitPropAccess(name, key) {
      if (name === propsObjectName || name === restPropsName) {
        if (key !== undefined) reads.add(key)
        else if (name === propsObjectName) for (const input of declared) reads.add(input)
        return
      }
      const input = params.get(name)
      if (input !== undefined) reads.add(input)
    },
  })
  return reads
}
