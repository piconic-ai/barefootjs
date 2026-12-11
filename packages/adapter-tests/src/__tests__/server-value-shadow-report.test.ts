import { expect, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { fixture } from '../../fixtures/server-value/server-value-signal-seed-typeof-out-of-vocabulary'
import { fixture as blockMemo } from '../../fixtures/memo-block-shadowing-local-reads-typeof-const'
import { compileFixtureJSX } from '../harness-program'
import { collectSteps, measureSource, renderReport, type ShadowReport } from '../server-value-shadow-report'

test('counts a read-site BF101 for the entire source', () => {
  const report: ShadowReport = { rows: [], failures: [] }
  const text = blockMemo.source + `
    export function Other() {
      const value = createMemo(() => external())
      return <p>{value()}</p>
    }`
  measureSource(report, { path: blockMemo.id, filename: 'memo.tsx', text })
  expect(report.failures).toEqual([])
  expect(report.rows.map(row => row.component)).toEqual(['MemoBlockShadowingLocalReadsTypeofConst', 'Other'])
  for (const row of report.rows) {
    expect(row.bf101).toHaveLength(9)
    expect(row.clean).toEqual([])
  }
})

test('renders unresolved clean rows again in the decision list', () => {
  const report = renderReport([{
    source: 'c.tsx', component: 'C', step: { name: 'v', kind: 'refuse', origin: 'signal', cause: 'unsupported-shape', reason: 'unresolved' },
    clean: ['go-template'], bf101: ['erb'],
  }], [])
  expect(report).toContain('- by cause (unsupported-shape): 1')
  expect(report).toContain('### unsupported-shape (1)')
  expect(report).toContain('| c.tsx#C | v (signal) | unsupported-shape | unresolved | go-template | erb |')
  expect(report.split('## Decision list')[1]).toContain('| c.tsx#C | v (signal) | go-template |')
  expect(renderReport([], [])).toContain('## Decision list\n\n(none)')
})

test('collects the opaque typeof signal from fixture IR', () => {
  const compiled = compileFixtureJSX(fixture.source, 'c.tsx', { adapter: new HonoAdapter(), outputIR: true })
  expect(collectSteps(fixture.id, compiled)).toMatchObject([{
    component: 'C', step: { name: 'v', origin: 'signal', kind: 'refuse', reason: 'operator' },
  }])
})
