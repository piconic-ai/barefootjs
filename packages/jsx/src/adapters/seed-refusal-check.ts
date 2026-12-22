import type { BindingScope } from '../scope/binding-scope.ts'
import type { ServerRead, ServerReadWalkOptions } from '../server-read-walk.ts'
import type { PropDefaultApplication } from '../ssr-seed-plan.ts'
import type { TemplatePosition } from '../template-position-walk.ts'
import type { CompilerError, SourceLocation } from '../types.ts'

export interface SeedRefusalSink {
  readonly errors: CompilerError[]
  readonly componentName: string
  readonly readsChildInput?: ServerReadWalkOptions['readsChildInput']
}

export interface SeedRefusalCheck extends SeedRefusalSink {
  readonly owners: Map<CompilerError, Pick<ServerRead, 'kind' | 'name'>>
  readonly reads: readonly ServerRead[]
  readonly positions: readonly (TemplatePosition & { scope: BindingScope })[]
  readonly readByChild: (read: ServerRead) => boolean
  /** Whether a same-file child reads an input on the server; a receiver it does not know reads every input. */
  readonly readsSiblingInput?: ServerReadWalkOptions['readsChildInput']
  readonly defaults: PropDefaultApplication['defaults']
  readonly props: ReadonlySet<string>
  readonly childProps: ReadonlySet<string>
}

export const seedSubject: Record<ServerRead['kind'], (name: string) => string> = {
  signal: name => `Signal '${name}' is seeded from`,
  memo: name => `Memo '${name}' computes`,
  const: name => `'${name}' is initialized from`,
  function: name => `Function '${name}' returns`,
}

export function seedReadKey(read: ServerRead): string {
  return `${read.scope}:${read.kind}:${read.name}`
}

export function recordSeedRefusal(
  sink: SeedRefusalCheck,
  source: SourceLocation | ServerRead,
  message: string,
  advice: string,
  escape?: string,
  deduplicateByMessage = false,
): void {
  const read = 'scope' in source ? source : undefined
  const loc = 'scope' in source ? source.loc : source
  if (sink.errors.some(error => error.message === message && (deduplicateByMessage ||
    (error.loc.start.line === loc.start.line && error.loc.start.column === loc.start.column)))) return
  const error: CompilerError = {
    code: 'BF101', severity: 'error', message, loc,
    suggestion: escape ? { message: escape, escape: [{ kind: 'client-directive' }] } : { message: advice },
  }
  sink.errors.push(error)
  if (read?.scope === 'component' && (read.kind === 'signal' || read.kind === 'memo')) sink.owners.set(error, read)
}
