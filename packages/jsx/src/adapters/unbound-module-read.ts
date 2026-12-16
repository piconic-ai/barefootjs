import { walkServerReads, type ServerRead, type ServerReadWalkOptions } from '../server-read-walk.ts'
import { hasStableRenderValue } from '../stable-render-binding.ts'
import type { CompilerError, ComponentIR, SourceLocation } from '../types.ts'
import type { AdapterOutput } from './interface.ts'

/** A module binding the template cannot inline has no server template variable. */
export function refuseUnboundModuleReads(
  ir: ComponentIR,
  extension: string,
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
): AdapterOutput | null {
  const unbound = new Map(ir.metadata.localConstants.filter(c => c.isModule && !hasStableRenderValue(c)).map(c => [c.name, c]))
  if (unbound.size === 0) return null

  const isUnbound = (read: ServerRead) => read.scope === 'module' && read.kind === 'const' && unbound.has(read.name)
  let refused = false
  walkServerReads(ir, (read, readLoc) => {
    if (!isUnbound(read)) return
    refused = true
    if (ir.errors.some(error => isDeclarationRefusal(error, read.loc))) return
    ir.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Module value '${read.name}' has no binding in template scope and its initializer cannot be inlined.`,
      loc: unbound.get(read.name)?.moduleReassignedInControlFlow ? read.loc : readLoc ?? read.loc,
      suggestion: {
        message: 'Compute the value in a single const initializer (for example, const B = 2), or read it where it is written and pass it as a prop.',
      },
    })
  }, {
    readsChildInput,
    followsThrough: read => !isUnbound(read) && (read.kind === 'const' || read.kind === 'function'),
  })
  return refused ? { template: '', extension, sections: { imports: '', types: '', component: '', defaultExport: '' } } : null
}

function isDeclarationRefusal(error: CompilerError, declaration: SourceLocation): boolean {
  const loc = error.loc
  return error.code === 'BF101' && loc?.file === declaration.file &&
    loc.start.line === declaration.start.line && loc.start.column === declaration.start.column
}
