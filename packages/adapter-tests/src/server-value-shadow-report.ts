import type { CompileResult, ComponentIR, TemplateAdapter } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { DSL_ADAPTERS } from './dsl-helper-calls'
import { compileFixtureJSX, registerFixtureSiblingShapes } from './harness-program'

type Step = NonNullable<ComponentIR['metadata']['serverValueShadow']>[number]
interface Row {
  source: string
  component: string
  step: Step
  clean: string[]
  bf101: string[]
}

export interface ShadowReport {
  rows: Row[]
  failures: string[]
}

export function collectSteps(source: string, compiled: CompileResult): Row[] {
  return compiled.files.filter(file => file.type === 'ir').flatMap(file => {
    const { metadata } = JSON.parse(file.content) as ComponentIR
    return (metadata.serverValueShadow ?? []).map(step => ({
      source, component: metadata.componentName, step, clean: [], bf101: [],
    }))
  })
}

const adapters = [...DSL_ADAPTERS, { name: 'go-template', make: () => new GoTemplateAdapter() }]

interface Source {
  path: string
  filename: string
  text: string
  siblings?: Record<string, string>
}

/** BF101 today is per source file: any BF101 error from its adapter compile applies to every refusal row. */
function classify(report: ShadowReport, source: Source, rows: Row[], name: string, adapter: TemplateAdapter) {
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

export function measureSource(report: ShadowReport, source: Source) {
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
  const counts = { unread: 0, static: 0, refuse: 0 }
  const reasons = new Map<string, number>()
  const components = new Set<string>()
  const refusals: string[][] = []
  const causes = new Map<Step['cause'], number>()
  const decisions = new Map<Step['cause'], string[][]>()
  const sorted = [...rows].sort((a, b) => a.source.localeCompare(b.source) ||
    a.step.name.localeCompare(b.step.name) || a.component.localeCompare(b.component))
  for (const { source, component, step, clean, bf101 } of sorted) {
    counts[step.kind]++
    causes.set(step.cause, (causes.get(step.cause) ?? 0) + 1)
    const id = source + '#' + component
    components.add(id)
    if (step.kind !== 'refuse') continue
    reasons.set(step.reason, (reasons.get(step.reason) ?? 0) + 1)
    const declaration = `${step.name} (${step.origin})`
    const accepted = [...clean].sort().join(', ')
    refusals.push([id, declaration, step.cause, step.reason, accepted, [...bf101].sort().join(', ')])
    if (step.reason === 'unresolved' && clean.length) {
      const group = decisions.get(step.cause) ?? []
      group.push([id, declaration, accepted])
      decisions.set(step.cause, group)
    }
  }
  return [
    'BF101 today is per source file: any BF101 error from an adapter compile applies to every declaration in that source.',
    '## Totals', [
      ...Object.entries(counts).map(([kind, count]) => `- ${kind}: ${count}`),
      ...[...causes].sort().map(([cause, count]) => `- by cause (${cause}): ${count}`),
      ...[...reasons].sort().map(([reason, count]) => `- refuse (${reason}): ${count}`),
      `- Components with opaque steps: ${components.size}`,
    ].join('\n'),
    '## Refuse', table(['source', 'declaration (name, origin)', 'cause', 'reason', 'clean on', 'BF101 on'], refusals),
    '## Decision list', [...decisions].sort(([a], [b]) => a.localeCompare(b)).map(([cause, group]) => {
      return `### ${cause} (${group.length})\n\n` + table(['source', 'declaration (name, origin)', 'clean on'], group)
    }).join('\n\n') || '(none)',
    '## Compile failures', failures.length ? [...failures].sort().map(f => '- ' + escapeCell(f)).join('\n') : '(none)',
  ].join('\n\n')
}
