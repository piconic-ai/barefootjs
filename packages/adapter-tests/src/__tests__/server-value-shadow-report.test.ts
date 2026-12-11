import { expect, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { fixture } from '../../fixtures/server-value/server-value-signal-seed-typeof-out-of-vocabulary'
import { compileFixtureJSX } from '../harness-program'
import { collectSteps, hasBF101, renderReport } from '../server-value-shadow-report'

const loc = { file: 'c.tsx', start: { line: 4, column: 1 }, end: { line: 4, column: 2 } }

test('matches BF101 by file and declaration line or by component for unlocated errors', () => {
  const matches = (code: string, file: string, line: number) =>
    hasBF101('C', loc, [{ code, loc: { file, start: { line } } }])
  expect(matches('BF101', 'c.tsx', 4)).toBe(true)
  expect(matches('BF101', 'd.tsx', 4)).toBe(false)
  expect(matches('BF101', 'c.tsx', 5)).toBe(false)
  expect(matches('BF021', 'c.tsx', 4)).toBe(false)
  expect(hasBF101('C', loc, [{ code: 'BF101', component: 'D' }])).toBe(false)
  expect(hasBF101('C', loc, [{ code: 'BF101', component: 'C' }])).toBe(true)
})

test('renders unresolved clean rows again in the decision list', () => {
  const report = renderReport([{
    source: 'c.tsx', component: 'C', step: { name: 'v', kind: 'refuse', origin: 'signal', reason: 'unresolved' },
    clean: ['go-template'], bf101: ['erb'],
  }], [])
  expect(report).toContain('| c.tsx#C | v (signal) | unresolved | go-template | erb |')
  expect(report.split('## Decision list')[1]).toContain('| c.tsx#C | v (signal) | go-template |')
  expect(renderReport([], [])).toContain('## Decision list\n\n(none)')
})

test('collects the opaque typeof signal from fixture IR', () => {
  const compiled = compileFixtureJSX(fixture.source, 'c.tsx', { adapter: new HonoAdapter(), outputIR: true })
  expect(collectSteps(fixture.id, compiled)).toMatchObject([{
    component: 'C', step: { name: 'v', origin: 'signal', kind: 'refuse', reason: 'operator' },
  }])
})
