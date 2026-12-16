import { walkServerReads } from '../server-read-walk.ts'
import { hasStableRenderValue } from '../stable-render-binding.ts'
import type { ComponentIR } from '../types.ts'
import type { AdapterOutput } from './interface.ts'

/** A module binding the template cannot inline has no server template variable. */
export function refuseUnboundModuleReads(ir: ComponentIR, extension: string): AdapterOutput | null {
  const unbound = new Set(ir.metadata.localConstants.filter(c => c.isModule && !hasStableRenderValue(c)).map(c => c.name))
  if (unbound.size === 0) return null

  let refused = false
  walkServerReads(ir, read => {
    if (read.scope !== 'module' || read.kind !== 'const' || !unbound.has(read.name)) return
    refused = true
    ir.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Module value '${read.name}' has no binding in template scope and its initializer cannot be inlined.`,
      loc: read.loc,
      suggestion: {
        message: 'Compute the value on the server and pass it as a prop, or defer the read with /* @client */.',
        escape: [{ kind: 'client-directive' }],
      },
    })
  }, {
    startsAt: position => position.role !== 'prop',
    followsThrough: read => read.kind === 'const' || read.kind === 'function',
  })
  return refused ? { template: '', extension, sections: { imports: '', types: '', component: '', defaultExport: '' } } : null
}
