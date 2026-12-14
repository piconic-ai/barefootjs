import { expect, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { fixture } from '../../fixtures/server-value/server-value-signal-seed-typeof-out-of-vocabulary'
import { fixture as blockMemo } from '../../fixtures/memo-block-shadowing-local-reads-typeof-const'
import { compileFixtureJSX } from '../harness-program'
import { collectSteps, measureSource, renderReport, type SeedPlanReport } from '../server-value-plan-report'

test('counts a read-site BF101 for the entire source', () => {
  const report: SeedPlanReport = { rows: [], failures: [] }
  const text = blockMemo.source + `
    export function Other() {
      const value = createMemo(() => external())
      return <p>{value()}</p>
    }`
  measureSource(report, { path: blockMemo.id, filename: 'memo.tsx', text })
  expect(report.failures).toEqual([])
  const refused = report.rows.filter(row => row.step.kind === 'refuse')
  expect(refused.map(row => row.component)).toEqual(['MemoBlockShadowingLocalReadsTypeofConst', 'Other'])
  for (const row of refused) {
    expect(row.bf101).toHaveLength(9)
    expect(row.clean).toEqual([])
  }
})

test('renders the plan reason and current compile results', () => {
  const report = renderReport([{
    source: 'c.tsx', component: 'C', step: { name: 'v', kind: 'refuse', origin: 'signal', reason: 'unsupported-shape' },
    clean: ['go-template'], bf101: ['erb'],
  }], [])
  expect(report).toContain('- refuse (unsupported-shape): 1')
  expect(report).toContain('| c.tsx#C | v (signal) | unsupported-shape | go-template | erb |')
  expect(renderReport([], [])).toContain('## Refuse\n\n(none)')
})

test('collects the refused typeof signal from fixture IR', () => {
  const compiled = compileFixtureJSX(fixture.source, 'c.tsx', { adapter: new HonoAdapter(), outputIR: true })
  expect(collectSteps(fixture.id, compiled)).toMatchObject([{
    component: 'C', step: { name: 'v', origin: 'signal', kind: 'refuse', reason: 'operator' },
  }])
})
