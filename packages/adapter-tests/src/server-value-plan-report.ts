import type { CorpusSource } from './server-value-corpus'
import type { CompileResult, ComponentIR, SsrSeedStep, TemplateAdapter } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { DSL_ADAPTERS } from './dsl-helper-calls'
import { compileFixtureJSX, registerFixtureSiblingShapes } from './harness-program'

type Step = SsrSeedStep
interface Row {
  source: string
  component: string
  step: Step
  clean: string[]
  bf101: string[]
}

export interface SeedPlanReport {
  rows: Row[]
  failures: string[]
}

export function collectSteps(source: string, compiled: CompileResult): Row[] {
  return compiled.files.filter(file => file.type === 'ir').flatMap(file => {
    const { metadata } = JSON.parse(file.content) as ComponentIR
    return (metadata.ssrSeedPlan?.steps ?? []).map(step => ({
      source, component: metadata.componentName, step, clean: [], bf101: [],
    }))
  })
}

const adapters = [...DSL_ADAPTERS, { name: 'go-template', make: () => new GoTemplateAdapter() }]

/** BF101 today is per source file: any BF101 error from its adapter compile applies to every refusal row. */
function classify(report: SeedPlanReport, source: CorpusSource, rows: Row[], name: string, adapter: TemplateAdapter) {
  if (source.siblings) registerFixtureSiblingShapes(adapter, source.siblings)
  const result = compileFixtureJSX(source.text, source.filename, { adapter })
  const errors = result.errors.filter(error => error.severity === 'error')
  const failures = errors.filter(error => error.code !== 'BF101')
  for (const error of failures) report.failures.push(`${source.path} (${name}): ${error.code} ${error.message}`)
  const hasBF101 = errors.some(error => error.code === 'BF101')
  for (const { step, clean, bf101 } of rows) {
    if (step.kind !== 'refuse') continue
    if (hasBF101) bf101.push(name)
    else if (!failures.length) clean.push(name)
  }
}

export function measureSource(report: SeedPlanReport, source: CorpusSource) {
  const result = compileFixtureJSX(source.text, source.filename, { adapter: new HonoAdapter(), outputIR: true })
  const errors = result.errors.filter(error => error.severity === 'error')
  for (const error of errors) report.failures.push(`${source.path} (hono): ${error.code} ${error.message}`)
  const rows = collectSteps(source.path, result)
  report.rows.push(...rows)
  if (!rows.some(row => row.step.kind === 'refuse')) return
  for (const { name, make } of adapters) {
    try {
      classify(report, source, rows, name, make())
    } catch (error) {
      report.failures.push(`${source.path} (${name}): ${error}`)
    }
  }
}

function escapeCell(value: string) {
  return value.replaceAll('|', '\\|').replace(/\s*\r?\n\s*/g, ' ')
}

function table(headers: string[], rows: string[][]) {
  if (!rows.length) return '(none)'
  return [headers, headers.map(() => '---'), ...rows]
    .map(cells => '| ' + cells.map(escapeCell).join(' | ') + ' |').join('\n')
}

export function renderReport(rows: Row[], failures: string[]): string {
  const counts = { 'env-reader': 0, derived: 0, static: 0, unread: 0, refuse: 0 }
  const reasons = new Map<string, number>()
  const refusals: string[][] = []
  const sorted = [...rows].sort((a, b) => a.source.localeCompare(b.source) ||
    a.step.name.localeCompare(b.step.name) || a.component.localeCompare(b.component))
  for (const { source, component, step, clean, bf101 } of sorted) {
    counts[step.kind]++
    if (step.kind !== 'refuse') continue
    reasons.set(step.reason, (reasons.get(step.reason) ?? 0) + 1)
    refusals.push([source + '#' + component, `${step.name} (${step.origin})`, step.reason,
      [...clean].sort().join(', '), [...bf101].sort().join(', ')])
  }
  return [
    'BF101 today is per source file: any BF101 error from an adapter compile applies to every refusal row in that source.',
    '## Totals', [
      ...Object.entries(counts).map(([kind, count]) => `- ${kind}: ${count}`),
      ...[...reasons].sort().map(([reason, count]) => `- refuse (${reason}): ${count}`),
    ].join('\n'),
    '## Refuse', table(['source', 'declaration (name, origin)', 'reason', 'clean on', 'BF101 on'], refusals),
    '## Compile failures', failures.length ? [...failures].sort().map(f => '- ' + escapeCell(f)).join('\n') : '(none)',
  ].join('\n\n')
}
