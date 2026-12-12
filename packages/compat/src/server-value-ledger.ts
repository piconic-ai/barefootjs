import { compileJSX, type ComponentIR, type CompileResult, type TemplateAdapter } from '@barefootjs/jsx'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { harnessProgramFor } from '../../adapter-tests/src/harness-program'
import { matchesSource, serverValueCorpus, type CorpusSource } from '../../adapter-tests/src/server-value-corpus'
import { loadAllCompatAdapters, type LoadedCompatAdapter } from './adapter-registry'

type Expectation = 'static' | 'derived' | 'refuse'

type SettlementRule = Expectation | 'constant-derived'

function expectations(ir: ComponentIR) {
  const rows = new Map<string, SettlementRule>()
  const { componentName, ssrSeedPlan, serverValueShadow } = ir.metadata
  for (const step of ssrSeedPlan?.steps ?? []) {
    if (step.kind === 'env-reader') continue
    if (step.kind === 'derived' && !step.serverRead) continue
    const kind = step.kind === 'opaque'
      ? serverValueShadow?.find(s => s.origin === step.origin && s.name === step.name)?.kind
      : step.kind === 'derived' && step.constant ? 'constant-derived' : step.kind
    if (!kind) throw Error(`Missing shadow for ${componentName}.${step.name}`)
    if (kind !== 'unread') rows.set(`${componentName}.${step.origin}:${step.name}`, kind)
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

/** Constant derived steps also settle with the same recorded seed as static steps. */
function settled(kind: SettlementRule, key: string, adapter: TemplateAdapter, result: CompileResult) {
  const record = adapter.serverValueSettlements?.get(key)
  if (kind === 'static') return record?.outcome === 'seeded'
  if (kind === 'constant-derived' && record?.outcome === 'seeded') return true
  if (record?.outcome === 'refused') {
    return record.error.code === 'BF101' && record.error.severity === 'error' && result.errors.includes(record.error)
  }
  return (kind === 'derived' || kind === 'constant-derived') && record?.outcome === 'lowered'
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
  rows: [string, SettlementRule][],
): boolean {
  const instance = ledger.adapter.factory()
  if (instance.registerChildComponentShape) {
    for (const children of shapes.values()) {
      for (const child of children) instance.registerChildComponentShape(structuredClone(child))
    }
  }
  const result = compileJSX(source.text, source.filename, { adapter: instance, program })
  for (const [key, kind] of rows) {
    if (!settled(kind, key, instance, result)) ledger.holes.set(source.path + '#' + key, kind === 'constant-derived' ? 'derived' : kind)
  }
  return !result.errors.some(e => e.severity === 'error')
}

export async function runServerValueLedger(prefix = '', adapterId?: string, sources: Iterable<CorpusSource> | AsyncIterable<CorpusSource> = serverValueCorpus(prefix)) {
  const includes = (key: string) => matchesSource(key.split('#')[0]!, prefix)
  const results = (await loadAllCompatAdapters()).filter(a => a.id !== 'hono' && (!adapterId || adapterId === a.id))
    .map(adapter => ({ adapter, holes: new Map<string, Expectation>(), includes }))
  if (!results.length) throw Error(`Unknown ledger adapter: ${adapterId}`)
  let siblings: CorpusSource['siblings']
  let shapes = new Map<string, ComponentIR[]>()
  const shadow = { unread: 0, static: 0, refuse: 0, knownReason: 0, anyClean: 0, allClean: 0 }
  for await (const source of sources) {
    if (source.siblings !== siblings) {
      siblings = source.siblings
      shapes = siblings ? siblingReferences(siblings) : new Map()
    }
    const program = harnessProgramFor(source.text, source.filename)
    const components = shapes.get(source.filename) ?? referenceIR(source.text, source.filename, program)
    const rows = components.flatMap(ir => [...expectations(ir)])
    const opaque = components.flatMap(ir => ir.metadata.serverValueShadow ?? [])
    for (const step of opaque) {
      shadow[step.kind]++
      if (step.kind === 'refuse' && step.reason !== 'unresolved') shadow.knownReason++
    }
    if (!rows.length) continue
    const clean = results.filter(ledger => measureAdapter(ledger, source, program, shapes, rows)).length
    const refuse = opaque.filter(s => s.kind === 'refuse').length
    if (clean) shadow.anyClean += refuse
    if (clean === results.length) shadow.allClean += refuse
  }
  return { results, shadow }
}
