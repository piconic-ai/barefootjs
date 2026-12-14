import { compileJSX, type ComponentIR, type CompileResult, type TemplateAdapter } from '@barefootjs/jsx'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { harnessProgramFor } from '../../adapter-tests/src/harness-program'
import { matchesSource, serverValueCorpus, type CorpusSource } from '../../adapter-tests/src/server-value-corpus'
import { loadAllCompatAdapters, type LoadedCompatAdapter } from './adapter-registry'

type Expectation = 'static' | 'derived' | 'refuse'

function expectations(ir: ComponentIR) {
  const rows = new Map<string, Expectation>()
  const { componentName, ssrSeedPlan } = ir.metadata
  for (const step of ssrSeedPlan?.steps ?? []) {
    if (step.kind === 'env-reader' || step.kind === 'unread') continue
    if (step.kind === 'refuse' || step.serverRead) rows.set(`${componentName}.${step.origin}:${step.name}`, step.kind)
  }
  return rows
}

function referenceIR(text: string, filename: string, program = harnessProgramFor(text, filename)): ComponentIR[] {
  const result = compileJSX(text, filename, { adapter: new HonoAdapter(), outputIR: true, program })
  return result.files.filter(f => f.type === 'ir').map(f => JSON.parse(f.content))
}

// Reuse the reference IR for each fixture sibling, both for its own rows and
// for the child-shape registration needed by Go when compiling the parent.
function siblingReferences(siblings: Record<string, string>) {
  return new Map(Object.entries(siblings).map(([filename, text]) => [filename, referenceIR(text, filename)]))
}

function settled(kind: Expectation, key: string, adapter: TemplateAdapter, result: CompileResult) {
  const record = adapter.serverValueSettlements?.get(key)
  if (kind === 'static') return record?.outcome === 'seeded'
  if (record?.outcome === 'refused') {
    return record.error.code === 'BF101' && record.error.severity === 'error' && result.errors.includes(record.error)
  }
  return kind === 'derived' && record?.outcome === 'lowered'
}

interface AdapterLedger {
  adapter: LoadedCompatAdapter
  holes: Map<string, Expectation>
}

function measureAdapter(
  ledger: AdapterLedger,
  source: CorpusSource,
  program: ReturnType<typeof harnessProgramFor>,
  shapes: Map<string, ComponentIR[]>,
  rows: [string, Expectation][],
): void {
  const instance = ledger.adapter.factory()
  if (instance.registerChildComponentShape) {
    for (const children of shapes.values()) {
      for (const child of children) instance.registerChildComponentShape(structuredClone(child))
    }
  }
  const result = compileJSX(source.text, source.filename, { adapter: instance, program })
  for (const [key, kind] of rows) {
    if (!settled(kind, key, instance, result)) ledger.holes.set(source.path + '#' + key, kind)
  }
}

export async function runServerValueLedger(prefix = '', adapterId?: string, sources: Iterable<CorpusSource> | AsyncIterable<CorpusSource> = serverValueCorpus(prefix)) {
  const includes = (key: string) => matchesSource(key.split('#')[0]!, prefix)
  const results = (await loadAllCompatAdapters()).filter(a => a.id !== 'hono' && (!adapterId || adapterId === a.id))
    .map(adapter => ({ adapter, holes: new Map<string, Expectation>(), includes }))
  if (!results.length) throw Error(`Unknown ledger adapter: ${adapterId}`)
  let siblings: CorpusSource['siblings']
  let shapes = new Map<string, ComponentIR[]>()
  for await (const source of sources) {
    if (source.siblings !== siblings) {
      siblings = source.siblings
      shapes = siblings ? siblingReferences(siblings) : new Map()
    }
    const program = harnessProgramFor(source.text, source.filename)
    const components = shapes.get(source.filename) ?? referenceIR(source.text, source.filename, program)
    const rows = components.flatMap(ir => [...expectations(ir)])
    if (!rows.length) continue
    for (const ledger of results) measureAdapter(ledger, source, program, shapes, rows)
  }
  return { results }
}
