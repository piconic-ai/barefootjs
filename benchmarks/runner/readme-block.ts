/**
 * Builds the generated results block of benchmarks/README.md and the charts
 * it embeds, from the JSON the four benches write. Pure: no file access —
 * `update-readme.ts` loads the JSON and writes what this returns.
 *
 * Layout of the block, top to bottom: environment line; DOM update suite
 * (chart + collapsed table); payload & memory from the DOM suite (chart);
 * SSR + hydration including the post-hydration heap (chart + collapsed
 * table); an appendix with the reactive-primitives microbench (collapsed
 * table only — it compares BarefootJS with Solid alone, on Bun rather than
 * in a browser, so it is kept out of the charted comparison).
 *
 * Every table and chart lists frameworks in `frameworks.ts`'s DISPLAY_ORDER.
 */
import { renderChart, type Bar, type Panel, type Theme } from './charts.ts'
import { displayName, inDisplayOrder } from './frameworks.ts'
import { formatReportMd, OP_ORDER, type FullResults } from './report.ts'

export const START = '<!-- benchmark-results:start -->'
export const END = '<!-- benchmark-results:end -->'

// ---------------------------------------------------------------------------
// Result shapes (mirrors of what each bench's writeResultsJson emits)
// ---------------------------------------------------------------------------

interface Stats {
  median: number
}

export interface SsrResults {
  environment: {
    date: string
    bunVersion: string
    chromiumVersion: string
    reactVersion: string | null
    solidVersion: string | null
    cpuModel: string
    rowCount: number
  }
  results: Array<{
    framework: string
    serverRender: { iterations: number[]; stats: Stats }
    hydration: { iterations: number[]; stats: Stats }
    interactivity: { ok: boolean; reason?: string }
    payload: { clientJsRaw: number; clientJsGzip: number; htmlRaw: number; htmlGzip: number }
  }>
}

export interface SsrMemoryResults {
  environment: { date: string; bunVersion: string; chromiumVersion: string }
  iterations: number
  results: Array<{ framework: string; median: number; stddev: number }>
}

export interface ReactiveResults {
  environment: { date: string; bunVersion: string; solidVersion: string | null }
  rows: Array<{ label: string; bfMs: number; bfOps: number | null; solidMs: number; solidOps: number | null }>
}

export interface AllResults {
  dom: FullResults
  ssr: SsrResults
  mem: SsrMemoryResults
  re: ReactiveResults
}

/** Chart files, relative to benchmarks/; each has a light and a `-dark` variant. */
export const CHARTS = ['dom', 'payload', 'ssr'] as const
export type ChartName = (typeof CHARTS)[number]

export function chartPath(name: ChartName, theme: Theme): string {
  return `charts/${name}${theme === 'dark' ? '-dark' : ''}.svg`
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function fmtMs(ms: number): string {
  if (Number.isNaN(ms)) return 'n/a'
  if (ms < 0.01) return '<0.01'
  return ms.toFixed(2)
}

function fmtBytes(n: number): string {
  return `${(n / 1024).toFixed(1)}KB`
}

/** Charts plot sizes in KB, so their axes land on round KB values. */
const toKb = (bytes: number) => bytes / 1024

function fmtKb(kb: number): string {
  return kb >= 100 ? `${Math.round(kb).toLocaleString('en-US')} KB` : `${kb.toFixed(1)} KB`
}

function fmtDate(iso: string): string {
  return iso.slice(0, 10)
}

const fmtFactor = (v: number) => `${v.toFixed(2)}×`

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

/**
 * The DOM chart's axis ends here; a slower bar (React's `swap` sits near 4×)
 * is cut with a break mark and keeps its real label, so one outlier does not
 * squash every other bar into the first fifth of the width.
 */
const FACTOR_AXIS_CAP = 2.5

const COMPARED = (frameworks: readonly string[]) => frameworks.filter((f) => f !== 'vanilla')

function domPanel(dom: FullResults): Panel {
  const medianOf = (op: string, f: string) => {
    const r = dom.ops.find((o) => o.op === op && o.framework === f)
    return r?.ok && r.stats ? r.stats.median : null
  }
  const startupOf = (f: string) => dom.extras.find((e) => e.framework === f)?.startupStats.median ?? null
  const groups = [
    ...OP_ORDER.map((op) => ({ label: op as string, of: (f: string) => medianOf(op, f) })),
    { label: 'startup', of: startupOf },
  ].map(({ label, of }) => {
    const base = of('vanilla')
    const bars: Bar[] = COMPARED(dom.frameworks).map((f) => {
      const v = of(f)
      return v === null || base === null || base <= 0
        ? { framework: f, value: null, note: v === null ? 'failed' : 'no baseline' }
        : { framework: f, value: v / base }
    })
    return { label, bars }
  })
  return {
    title: 'Time relative to Vanilla JS (median, shorter is faster)',
    groups,
    format: fmtFactor,
    tick: (v) => `${v}×`,
    reference: { value: 1, label: 'Vanilla JS = 1.00×' },
    cap: FACTOR_AXIS_CAP,
  }
}

function singlePanel(
  title: string,
  entries: Array<{ framework: string; value: number }>,
  format: (v: number) => string,
  tick: (v: number) => string,
  reference?: { value: number; label: string },
): Panel {
  return {
    title,
    groups: [{ bars: entries.filter((e) => e.framework !== 'vanilla') }],
    format,
    tick,
    reference,
  }
}

const kbTick = (kb: number) => `${kb.toLocaleString('en-US')} KB`
const msTick = (ms: number) => `${ms} ms`

function payloadPanels(dom: FullResults): Panel[] {
  const shipped = dom.shippedJs.map((s) => ({ framework: s.framework, value: toKb(s.gzip) }))
  const memory = dom.extras.map((e) => ({ framework: e.framework, value: toKb(e.memoryStats.median) }))
  const ref = (entries: Array<{ framework: string; value: number }>) => {
    const v = entries.find((e) => e.framework === 'vanilla')?.value
    return v === undefined ? undefined : { value: v, label: `Vanilla JS ${fmtKb(v)}` }
  }
  return [
    singlePanel('Shipped JS (gzip, smaller is better)', shipped, fmtKb, kbTick, ref(shipped)),
    singlePanel('JS heap after creating 1,000 rows (median, smaller is better)', memory, fmtKb, kbTick, ref(memory)),
  ]
}

function ssrPanels(ssr: SsrResults, mem: SsrMemoryResults): Panel[] {
  const r = ssr.results
  const n = (pick: (x: SsrResults['results'][number]) => number[]) => Math.max(...r.map((x) => pick(x).length))
  return [
    singlePanel(
      `Server render (median, n=${n((x) => x.serverRender.iterations)}, shorter is faster)`,
      r.map((x) => ({ framework: x.framework, value: x.serverRender.stats.median })),
      (v) => `${fmtMs(v)} ms`,
      msTick,
    ),
    singlePanel(
      `Hydration (median, n=${n((x) => x.hydration.iterations)}, shorter is faster)`,
      r.map((x) => ({ framework: x.framework, value: x.hydration.stats.median })),
      (v) => `${fmtMs(v)} ms`,
      msTick,
    ),
    singlePanel(
      'Client JS (gzip, smaller is better)',
      r.map((x) => ({ framework: x.framework, value: toKb(x.payload.clientJsGzip) })),
      fmtKb,
      kbTick,
    ),
    singlePanel(
      `Post-hydration JS heap (median, n=${mem.iterations}, smaller is better)`,
      mem.results.map((x) => ({ framework: x.framework, value: toKb(x.median) })),
      fmtKb,
      kbTick,
    ),
  ]
}

/** Every chart file, keyed by its path relative to benchmarks/. */
export function renderCharts({ dom, ssr, mem }: AllResults): Map<string, string> {
  const files = new Map<string, string>()
  const charts: Record<ChartName, { panels: Panel[]; legend: boolean; description: string }> = {
    dom: {
      panels: [domPanel(dom)],
      legend: true,
      description: 'DOM update suite: median time of each operation relative to Vanilla JS, per framework.',
    },
    payload: {
      panels: payloadPanels(dom),
      legend: false,
      description: 'Shipped JS (gzip) and JS heap after creating 1,000 rows, per framework.',
    },
    ssr: {
      panels: ssrPanels(ssr, mem),
      legend: false,
      description: 'SSR + hydration of a 1,000-row table: server render, hydration, client JS and post-hydration heap.',
    },
  }
  for (const name of CHARTS) {
    for (const theme of ['light', 'dark'] as const) {
      const { panels, legend, description } = charts[name]
      files.set(chartPath(name, theme), renderChart(panels, { theme, legend, description }))
    }
  }
  return files
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

function picture(name: ChartName, alt: string): string {
  return [
    '<picture>',
    `  <source media="(prefers-color-scheme: dark)" srcset="${chartPath(name, 'dark')}">`,
    `  <img alt="${alt}" src="${chartPath(name, 'light')}">`,
    '</picture>',
  ].join('\n')
}

function details(summary: string, table: string[]): string[] {
  return ['<details>', `<summary>${summary}</summary>`, '', ...table, '', '</details>']
}

function ssrTable(ssr: SsrResults, mem: SsrMemoryResults): string[] {
  const r = inDisplayOrder(ssr.results, (x) => x.framework)
  const m = (f: string) => mem.results.find((x) => x.framework === f)
  const n = (pick: (x: SsrResults['results'][number]) => number[]) => Math.max(...r.map((x) => pick(x).length))
  return [
    `| Metric | ${r.map((x) => displayName(x.framework)).join(' | ')} |`,
    `|---|${r.map(() => '---').join('|')}|`,
    `| Server render (median, n=${n((x) => x.serverRender.iterations)}) | ${r
      .map((x) => `${fmtMs(x.serverRender.stats.median)} ms`)
      .join(' | ')} |`,
    `| Hydration time (median, n=${n((x) => x.hydration.iterations)}) | ${r
      .map((x) => `${fmtMs(x.hydration.stats.median)} ms`)
      .join(' | ')} |`,
    `| Interactivity gate | ${r
      .map((x) => (x.interactivity.ok ? 'PASS' : `FAILED: ${x.interactivity.reason ?? ''}`))
      .join(' | ')} |`,
    `| Client JS (raw / gzip) | ${r
      .map((x) => `${fmtBytes(x.payload.clientJsRaw)} / ${fmtBytes(x.payload.clientJsGzip)}`)
      .join(' | ')} |`,
    `| HTML document (raw / gzip) | ${r
      .map((x) => `${fmtBytes(x.payload.htmlRaw)} / ${fmtBytes(x.payload.htmlGzip)}`)
      .join(' | ')} |`,
    `| Post-hydration heap (median, n=${mem.iterations}) | ${r
      .map((x) => {
        const v = m(x.framework)
        return v ? fmtBytes(v.median) : 'n/a'
      })
      .join(' | ')} |`,
    `| Post-hydration heap stdev | ${r
      .map((x) => {
        const v = m(x.framework)
        return v ? fmtBytes(v.stddev) : 'n/a'
      })
      .join(' | ')} |`,
  ]
}

function reactiveTable(re: ReactiveResults): string[] {
  return [
    '| Case | BarefootJS (ms) | Solid (ms) |',
    '|---|---|---|',
    ...re.rows.map((r) => `| ${r.label} | ${r.bfMs.toFixed(3)} | ${r.solidMs.toFixed(3)} |`),
  ]
}

export function renderBlock({ dom, ssr, mem, re }: AllResults): string {
  const env = dom.environment
  const dates = [dom.environment.date, ssr.environment.date, mem.environment.date, re.environment.date].map(fmtDate)
  const uniqueDates = [...new Set(dates)].sort()
  const when =
    uniqueDates.length === 1
      ? `Snapshot from one full run on ${uniqueDates[0]}.`
      : `Snapshot from full runs between ${uniqueDates[0]} and ${uniqueDates.at(-1)}.`

  return [
    START,
    '<!-- Generated by `bun benchmarks/runner/update-readme.ts` from benchmarks/results/*.json. Do not edit by hand. -->',
    '',
    `${when} Environment: headless Chromium ${env.chromiumVersion}, Bun ${env.bunVersion},`,
    `React ${env.reactVersion ?? 'n/a'}, Solid ${env.solidVersion ?? 'n/a'}, ${env.cpuModel} (containerized`,
    'CI-class hardware — rerun locally for your own numbers; ratios are the signal, wall-clock',
    'will differ).',
    '',
    '### DOM update suite',
    '',
    picture('dom', 'DOM update suite: median time per operation relative to Vanilla JS, for BarefootJS, React and Solid'),
    '',
    ...details('Table: median per operation, ×factor vs Vanilla JS', formatReportMd(dom)),
    '',
    '### Payload & memory (DOM suite)',
    '',
    picture('payload', 'Shipped JS (gzip) and JS heap after creating 1,000 rows, for BarefootJS, React and Solid'),
    '',
    'Exact values are in the last two rows of the DOM update suite table above.',
    '',
    `### SSR + hydration (${ssr.environment.rowCount.toLocaleString('en-US')}-row table)`,
    '',
    picture('ssr', 'SSR + hydration: server render, hydration, client JS and post-hydration heap, for BarefootJS, React and Solid'),
    '',
    ...details('Table: SSR + hydration and post-hydration heap', ssrTable(ssr, mem)),
    '',
    '### Appendix: reactive primitives (BarefootJS vs Solid)',
    '',
    'Signal / effect / memo micro-operations on Bun, not in a browser — no DOM, paint or',
    'rendering tree. React has no comparable standalone primitive, so it is not part of',
    'this one. Which framework leads a case changes between runs; read it as a regression',
    'guard for the runtime, not as part of the comparison above.',
    '',
    ...details('Table: reactive primitives (median ms)', reactiveTable(re)),
    END,
  ].join('\n')
}
