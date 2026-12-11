import type { CompileResult, ComponentIR, TemplateAdapter } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { DSL_ADAPTERS } from './dsl-helper-calls'
import { compileFixtureJSX, registerFixtureSiblingShapes } from './harness-program'

type Step = NonNullable<ComponentIR['metadata']['serverValueShadow']>[number]
type Location = { file: string; start: { line: number } }
type Diagnostic = { code: string; loc?: Location; component?: string }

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

export function hasBF101(component: string, loc: Location | undefined, errors: Diagnostic[]): boolean {
  return errors.some(error => error.code === 'BF101' && (error.loc
    ? loc?.file === error.loc.file && loc.start.line === error.loc.start.line
    : error.component === component))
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

function classify(report: ShadowReport, source: Source, rows: Row[], name: string, adapter: TemplateAdapter) {
  if (source.siblings) registerFixtureSiblingShapes(adapter, source.siblings)
  // CompileResult merges every export's errors. Retain ownership for unlocated diagnostics.
  const owners = new Map<CompileResult['errors'][number], string>()
  const generate = adapter.generate.bind(adapter)
  adapter.generate = (ir, options) => {
    const output = generate(ir, options)
    for (const error of ir.errors) owners.set(error, ir.metadata.componentName)
    return output
  }
  const result = compileFixtureJSX(source.text, source.filename, { adapter })
  const errors = result.errors.filter(error => error.severity === 'error')
  const failures = errors.filter(error => error.code !== 'BF101')
  for (const error of failures) report.failures.push(`${source.path} (${name}): ${error.code} ${error.message}`)
  const diagnostics = errors.map(error => ({ ...error, component: owners.get(error) }))
  for (const { component, step, clean, bf101 } of rows) {
    if (step.kind !== 'refuse') continue
    if (hasBF101(component, step.loc, diagnostics)) bf101.push(name)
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
  const decisions: string[][] = []
  const sorted = [...rows].sort((a, b) => a.source.localeCompare(b.source) ||
    a.step.name.localeCompare(b.step.name) || a.component.localeCompare(b.component))
  for (const { source, component, step, clean, bf101 } of sorted) {
    counts[step.kind]++
    const id = source + '#' + component
    components.add(id)
    if (step.kind !== 'refuse') continue
    reasons.set(step.reason, (reasons.get(step.reason) ?? 0) + 1)
    const declaration = `${step.name} (${step.origin})`
    const accepted = [...clean].sort().join(', ')
    refusals.push([id, declaration, step.reason, accepted, [...bf101].sort().join(', ')])
    if (step.reason === 'unresolved' && clean.length) decisions.push([id, declaration, accepted])
  }
  return [
    '## Totals', [
      ...Object.entries(counts).map(([kind, count]) => `- ${kind}: ${count}`),
      ...[...reasons].sort().map(([reason, count]) => `- refuse (${reason}): ${count}`),
      `- Components with opaque steps: ${components.size}`,
    ].join('\n'),
    '## Refuse', table(['source', 'declaration (name, origin)', 'reason', 'clean on', 'BF101 on'], refusals),
    '## Decision list', table(['source', 'declaration (name, origin)', 'clean on'], decisions),
    '## Compile failures', failures.length ? [...failures].sort().map(f => '- ' + escapeCell(f)).join('\n') : '(none)',
  ].join('\n\n')
}
