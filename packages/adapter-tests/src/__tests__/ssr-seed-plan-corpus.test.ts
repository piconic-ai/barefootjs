import { expect, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { computeSsrSeedPlan, type SsrSeedStep } from '@barefootjs/jsx'
import { compileFixtureJSX } from '../harness-program'
import { serverValueCorpus } from '../server-value-corpus'

type MigrationRow = [string, string, string, SsrSeedStep['kind'], SsrSeedStep['kind'], string, boolean]

function migrationRow(component: string, prior: SsrSeedStep, step: SsrSeedStep): MigrationRow {
  return [
    component, step.name, step.kind === 'env-reader' ? 'signal' : step.origin, prior.kind, step.kind,
    step.kind === 'refuse' ? step.reason : '',
    (step.kind === 'static' || step.kind === 'derived') && step.serverRead,
  ]
}

const kinds = ['env-reader', 'derived', 'static', 'unread', 'refuse'] satisfies SsrSeedStep['kind'][]

test('the live seed plan settles and round-trips across the corpus', async () => {
  // An optional pre-migration snapshot can pin each source's full multiset
  // without making future fixture additions require updating a second corpus.
  const snapshot = process.env.SSR_SEED_MIGRATION_SNAPSHOT
  const baseline: Record<string, MigrationRow[]> | undefined = snapshot
    ? (await Bun.file(snapshot).json()).rows
    : undefined
  const paths = new Set<string>()
  const seen = new Set<SsrSeedStep['kind']>()
  for await (const source of serverValueCorpus()) {
    paths.add(source.path)
    const rows: MigrationRow[] = []
    const adapter = new HonoAdapter()
    const generate = adapter.generate.bind(adapter)
    adapter.generate = (ir, options) => {
      const plan = ir.metadata.ssrSeedPlan!
      const initial = computeSsrSeedPlan(ir.metadata)
      expect(JSON.parse(JSON.stringify(plan)), source.path).toStrictEqual(plan)
      expect(plan.steps, source.path).toHaveLength(initial.steps.length)
      for (const [index, step] of plan.steps.entries()) {
        const prior = initial.steps[index]!
        expect(kinds, source.path).toContain(step.kind)
        expect(step.name, source.path).toBe(prior.name)
        if (prior.kind === 'refuse') {
          expect(['static', 'unread', 'refuse'], source.path).toContain(step.kind)
        } else if (prior.kind === 'derived' && step.kind === 'static' && step.serverRead && prior.origin === 'memo') {
          // A server-read getter projection of an aggregate settles to its proven value.
          expect(typeof step.value, source.path).toBe('object')
        } else {
          expect(step.kind, source.path).toBe(prior.kind)
        }
        if (baseline) rows.push(migrationRow(ir.metadata.componentName, prior, step))
        seen.add(step.kind)
      }
      return generate(ir, options)
    }
    compileFixtureJSX(source.text, source.filename, { adapter })
    if (baseline) {
      rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
      expect(rows, source.path).toEqual(baseline[source.path])
    }
  }
  if (baseline) expect(paths).toEqual(new Set(Object.keys(baseline)))
  expect(seen).toEqual(new Set(kinds))
}, 600_000)
