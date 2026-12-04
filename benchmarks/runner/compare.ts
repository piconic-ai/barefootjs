/**
 * BarefootJS on a PR against BarefootJS on its base, measured in one job.
 *
 * benchmark.yml's PR comment used to show a --quick run of all four
 * frameworks side by side. That answers "how does BarefootJS compare with
 * React and Solid", which a PR does not change (the README snapshot
 * answers it), and not "did this PR make BarefootJS slower or bigger",
 * which is what a reviewer needs. A single quick run cannot answer that
 * either: the same code moves by 10-20 % between runs on shared hardware.
 *
 * So this script takes two checkouts that have each built their BarefootJS
 * bench apps and runs each tree's own benches on BarefootJS alone,
 * alternating base and head for several rounds (the order flips each round,
 * so a drift of the runner over the job falls on both sides).
 *
 * The unit of evidence is a ROUND, not an iteration. Iterations inside one
 * run share that run's luck (browser process, CPU neighbours, thermal
 * state), so pooling them overstates certainty: an A/A comparison of one
 * commit against itself, pooled and Mann–Whitney-tested, flagged three
 * timings at ±12-18 %. Each round therefore contributes its median, and a
 * timing or heap metric is flagged only when EVERY head round lies beyond
 * EVERY base round in the same direction AND the medians of the rounds
 * differ by at least the metric's threshold. With five rounds a side, two
 * identical builds separate completely by chance with probability 2/252
 * (0.8 %) per metric. The report also shows each metric's run-to-run
 * spread, so a reader can see how large a change the noise could hide.
 * Sizes (shipped JS, client JS, HTML) are exact, so any change in them is
 * shown.
 *
 * Each tree runs its OWN harness. When a PR changes the harness or the
 * BarefootJS bench app, the report says so: a difference may then come
 * from the measurement rather than from the framework.
 *
 * Usage:
 *   bun benchmarks/runner/compare.ts --base=<checkout> [--head=<checkout>] [--head-label=<sha>] [--rounds=5] [--md]
 *
 * --head defaults to this checkout; --head-label names it in the report
 * (default: its HEAD commit). Both trees need `bun install`, the
 * packages built, and `bun benchmarks/runner/build.ts --app=barefoot` plus
 * the three `benchmarks/ssr/apps/<fw>/build.ts` run first (see
 * benchmark.yml). Exits non-zero when a bench run fails, never because of
 * a regression: the comment informs a reviewer, it does not gate the merge.
 */
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { FullResults } from './report.ts'
import { OP_ORDER } from './report.ts'
import { median } from './stats.ts'

const FRAMEWORK = 'barefoot'

// ---------------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------------

export type Side = 'base' | 'head'

export type MetricKind = 'time' | 'heap' | 'size'

export interface MetricDef {
  key: string
  section: 'dom' | 'ssr'
  label: string
  kind: MetricKind
}

/** Every metric the report lists, in report order. */
export const METRICS: MetricDef[] = [
  ...OP_ORDER.map((op) => ({ key: `dom.${op}`, section: 'dom' as const, label: op, kind: 'time' as const })),
  { key: 'dom.startup', section: 'dom', label: 'startup', kind: 'time' },
  { key: 'dom.memory', section: 'dom', label: 'JS heap after creating 1,000 rows', kind: 'heap' },
  { key: 'dom.shippedGzip', section: 'dom', label: 'shipped JS (gzip)', kind: 'size' },
  { key: 'dom.shippedRaw', section: 'dom', label: 'shipped JS (raw)', kind: 'size' },
  { key: 'ssr.render', section: 'ssr', label: 'server render', kind: 'time' },
  { key: 'ssr.hydration', section: 'ssr', label: 'hydration', kind: 'time' },
  { key: 'ssr.heap', section: 'ssr', label: 'post-hydration JS heap', kind: 'heap' },
  { key: 'ssr.clientJsGzip', section: 'ssr', label: 'client JS (gzip)', kind: 'size' },
  { key: 'ssr.htmlGzip', section: 'ssr', label: 'HTML document (gzip)', kind: 'size' },
]

/**
 * Smallest relative change of the medians that is flagged, on top of the
 * separation rule. Timings on shared runners wobble by a few percent even
 * between runs that pass the test, so a 2 % "regression" would be noise in
 * practice; the heap is close to deterministic, so 1 % of it is a real
 * per-row allocation.
 */
export const MIN_CHANGE: Record<Exclude<MetricKind, 'size'>, number> = { time: 0.05, heap: 0.01 }
export const DEFAULT_ROUNDS = 5

export interface Samples {
  /** Per metric and side: one array of iterations per round. */
  values: Map<string, Record<Side, number[][]>>
  /** Failures reported by a bench run, per side. */
  failures: Record<Side, string[]>
  /** Interactivity gate of the SSR bench, per side (false once any run failed it). */
  interactive: Record<Side, boolean>
}

export function emptySamples(): Samples {
  return { values: new Map(), failures: { base: [], head: [] }, interactive: { base: true, head: true } }
}

function push(samples: Samples, key: string, side: Side, values: number[]): void {
  let entry = samples.values.get(key)
  if (!entry) {
    entry = { base: [], head: [] }
    samples.values.set(key, entry)
  }
  entry[side].push(values.filter((v) => Number.isFinite(v)))
}

interface SsrJson {
  results: Array<{
    framework: string
    serverRender: { iterations: number[] }
    hydration: { iterations: number[] }
    interactivity: { ok: boolean; reason?: string }
    payload: { clientJsGzip: number; htmlGzip: number }
  }>
}

interface SsrMemoryJson {
  results: Array<{ framework: string; iterations: number[] }>
}

/** Folds one round of one tree's three result files into `samples`. */
export function addRound(
  samples: Samples,
  side: Side,
  dom: FullResults,
  ssr: SsrJson,
  mem: SsrMemoryJson,
): void {
  for (const op of OP_ORDER) {
    const r = dom.ops.find((o) => o.op === op && o.framework === FRAMEWORK)
    if (!r) samples.failures[side].push(`${op}: not measured`)
    else if (!r.ok) samples.failures[side].push(`${op}: ${r.reason ?? 'failed'}`)
    else push(samples, `dom.${op}`, side, r.iterations)
  }
  const extras = dom.extras.find((e) => e.framework === FRAMEWORK)
  if (extras) {
    push(samples, 'dom.startup', side, extras.startupIterations)
    push(samples, 'dom.memory', side, extras.memoryIterations)
  }
  const shipped = dom.shippedJs.find((s) => s.framework === FRAMEWORK)
  if (shipped) {
    push(samples, 'dom.shippedGzip', side, [shipped.gzip])
    push(samples, 'dom.shippedRaw', side, [shipped.raw])
  }
  const s = ssr.results.find((r) => r.framework === FRAMEWORK)
  if (!s) samples.failures[side].push('SSR: not measured')
  else {
    push(samples, 'ssr.render', side, s.serverRender.iterations)
    push(samples, 'ssr.hydration', side, s.hydration.iterations)
    push(samples, 'ssr.clientJsGzip', side, [s.payload.clientJsGzip])
    push(samples, 'ssr.htmlGzip', side, [s.payload.htmlGzip])
    if (!s.interactivity.ok) {
      samples.interactive[side] = false
      samples.failures[side].push(`SSR interactivity gate: ${s.interactivity.reason ?? 'failed'}`)
    }
  }
  const m = mem.results.find((r) => r.framework === FRAMEWORK)
  if (m) push(samples, 'ssr.heap', side, m.iterations)
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

/**
 * `incomplete`: a timing or heap metric with fewer rounds than requested on
 * either side (a bench run failed). It is shown but never marked, since the
 * separation rule's false-alarm rate holds only for full rounds.
 */
export type Verdict = 'worse' | 'better' | 'same' | 'incomplete' | 'missing'

export interface Row {
  metric: MetricDef
  /** Median of the per-round medians. */
  base: number
  head: number
  /** (head − base) / base. */
  change: number
  /** Largest (max − min) / median of either side's round medians; null for exact sizes. */
  spread: number | null
  verdict: Verdict
}

function relSpread(values: number[]): number {
  const m = median(values)
  return m > 0 ? (Math.max(...values) - Math.min(...values)) / m : 0
}

/** Whether every value of `a` lies strictly above every value of `b`. */
function above(a: number[], b: number[]): boolean {
  return Math.min(...a) > Math.max(...b)
}

/** `rounds`: how many rounds each side was meant to have (default: the most either side got). */
export function analyze(samples: Samples, rounds?: number): Row[] {
  return METRICS.map((metric) => {
    const entry = samples.values.get(metric.key)
    const medians = (side: Side) => (entry?.[side] ?? []).filter((r) => r.length > 0).map((r) => median(r))
    const b = medians('base')
    const h = medians('head')
    if (b.length === 0 || h.length === 0) {
      return { metric, base: Number.NaN, head: Number.NaN, change: Number.NaN, spread: null, verdict: 'missing' }
    }
    const base = median(b)
    const head = median(h)
    const change = base === 0 ? (head === 0 ? 0 : Number.POSITIVE_INFINITY) : (head - base) / base
    if (metric.kind === 'size') {
      // Exact: the bundle is the same bytes every run. Any difference is real.
      const verdict: Verdict = head === base ? 'same' : head > base ? 'worse' : 'better'
      return { metric, base, head, change, spread: null, verdict }
    }
    const spread = Math.max(relSpread(b), relSpread(h))
    const wanted = rounds ?? Math.max(b.length, h.length)
    if (b.length < wanted || h.length < wanted) return { metric, base, head, change, spread, verdict: 'incomplete' }
    const big = Math.abs(change) >= MIN_CHANGE[metric.kind]
    const verdict: Verdict = big && above(h, b) ? 'worse' : big && above(b, h) ? 'better' : 'same'
    return { metric, base, head, change, spread, verdict }
  })
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function fmtValue(kind: MetricKind, v: number): string {
  if (!Number.isFinite(v)) return 'n/a'
  if (kind === 'time') return v < 10 ? `${v.toFixed(2)} ms` : `${v.toFixed(1)} ms`
  return `${(v / 1024).toFixed(1)} KB`
}

function fmtChange(row: Row): string {
  if (row.verdict === 'missing') return '—'
  if (row.metric.kind === 'size') {
    const bytes = row.head - row.base
    if (bytes === 0) return '±0'
    return `${bytes > 0 ? '+' : '−'}${Math.abs(bytes).toLocaleString('en-US')} B (${pct(row.change)})`
  }
  return pct(row.change)
}

function pct(change: number): string {
  if (!Number.isFinite(change)) return 'n/a'
  const v = change * 100
  if (Math.abs(v) < 0.05) return '±0.0 %'
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} %`
}

const MARK: Record<Verdict, string> = { worse: '⚠️', better: '✅', same: '', incomplete: '❔', missing: '❔' }

function fmtSpread(row: Row): string {
  if (row.spread === null) return 'exact'
  return `${(row.spread * 100).toFixed(0)} %`
}

function table(rows: Row[]): string[] {
  return [
    '| | base | this PR | change | run-to-run spread | |',
    '|---|---:|---:|---:|---:|:-:|',
    ...rows.map(
      (r) =>
        `| ${r.metric.label} | ${fmtValue(r.metric.kind, r.base)} | ${fmtValue(r.metric.kind, r.head)} | ${fmtChange(r)} | ${fmtSpread(r)} | ${MARK[r.verdict]} |`,
    ),
  ]
}

export interface ReportContext {
  baseLabel: string
  headLabel: string
  rounds: number
  /** Harness or bench-app files that differ between the two trees. */
  harnessChanges: string[]
}

export function formatReport(rows: Row[], samples: Samples, ctx: ReportContext): string {
  const worse = rows.filter((r) => r.verdict === 'worse')
  const better = rows.filter((r) => r.verdict === 'better')
  const describe = (rs: Row[]) => rs.map((r) => `${r.metric.label} (${fmtChange(r)})`).join(', ')
  const summary: string[] = []
  if (samples.failures.head.length > 0) {
    summary.push(`❌ **This PR's benchmark run failed:** ${samples.failures.head.join('; ')}`)
  }
  if (samples.failures.base.length > 0) {
    summary.push(`❔ The base run reported failures: ${samples.failures.base.join('; ')}`)
  }
  if (worse.length > 0) summary.push(`⚠️ **Slower or larger than base:** ${describe(worse)}`)
  if (better.length > 0) summary.push(`✅ Faster or smaller than base: ${describe(better)}`)
  const gaps = rows.filter((r) => r.verdict === 'incomplete' || r.verdict === 'missing')
  if (gaps.length > 0) {
    summary.push(
      `❔ Not compared (a side has fewer than ${ctx.rounds} good runs): ${gaps.map((r) => r.metric.label).join(', ')}`,
    )
  }
  const failed = samples.failures.head.length > 0 || samples.failures.base.length > 0
  if (worse.length === 0 && better.length === 0 && gaps.length === 0 && !failed) {
    summary.push('No change beyond run-to-run noise.')
  }

  const lines = [
    `BarefootJS on this PR (\`${ctx.headLabel}\`) against its base (\`${ctx.baseLabel}\`), both measured in this job, alternating, ${ctx.rounds} rounds each.`,
    '',
    ...summary.flatMap((s) => [s, '']),
  ]
  if (ctx.harnessChanges.length > 0) {
    lines.push(
      `> [!NOTE]`,
      `> This PR changes the benchmark harness or the BarefootJS bench app (${ctx.harnessChanges
        .slice(0, 6)
        .map((f) => `\`${f}\``)
        .join(', ')}${ctx.harnessChanges.length > 6 ? ', …' : ''}). Each side ran its own copy, so a difference may come from the measurement rather than from the framework.`,
      '',
    )
  }
  lines.push(
    '### DOM update suite',
    '',
    ...table(rows.filter((r) => r.metric.section === 'dom')),
    '',
    '### SSR + hydration',
    '',
    ...table(rows.filter((r) => r.metric.section === 'ssr')),
    '',
    '<details>',
    '<summary>How to read this</summary>',
    '',
    `Each side ran ${ctx.rounds} times; a value is the median of the runs' medians. ⚠️ / ✅ mark a timing or heap change where every run of this PR was slower (or faster) than every run of base, and the medians differ by at least ${MIN_CHANGE.time * 100} % (timings) or ${MIN_CHANGE.heap * 100} % (heap). Anything else is within noise. *Run-to-run spread* is how far one side's runs scattered, (max − min) / median: a change smaller than it is not measurable here. Sizes are exact, so every byte of difference is shown and marked. ❔ marks a timing or heap metric that was not compared because a run failed on one side; sizes are compared from any run that succeeded.`,
    '',
    'Only BarefootJS is measured: a PR does not change React or Solid. For how BarefootJS compares with them, see the results snapshot in `benchmarks/README.md`.',
    '',
    '</details>',
  )
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/**
 * Files whose change alters what is measured or how: the bench scripts the
 * two trees run and the BarefootJS bench apps. Compared by git blob id.
 */
const HARNESS_PATHS = [
  'benchmarks/runner/bench-dom.ts',
  'benchmarks/runner/serve.ts',
  'benchmarks/runner/stats.ts',
  'benchmarks/runner/chromium.ts',
  'benchmarks/runner/build.ts',
  'benchmarks/ssr/bench-ssr.ts',
  'benchmarks/ssr/bench-ssr-memory.ts',
  'benchmarks/ssr/serve.ts',
  'benchmarks/ssr/data.json',
  'benchmarks/apps/barefoot',
  'benchmarks/apps/shared',
  'benchmarks/ssr/apps/barefoot',
]

async function blobIds(tree: string): Promise<Map<string, string>> {
  const proc = Bun.spawn(['git', 'ls-files', '-s', '--', ...HARNESS_PATHS], { cwd: tree, stdout: 'pipe' })
  const text = await new Response(proc.stdout).text()
  await proc.exited
  const ids = new Map<string, string>()
  for (const line of text.split('\n')) {
    const m = line.match(/^\d+ ([0-9a-f]+) \d+\t(.+)$/)
    if (m) ids.set(m[2]!, m[1]!)
  }
  return ids
}

export function diffBlobIds(base: Map<string, string>, head: Map<string, string>): string[] {
  const paths = new Set([...base.keys(), ...head.keys()])
  return [...paths].filter((p) => base.get(p) !== head.get(p)).sort()
}

/** Runs a bench in `tree`; its output goes to stderr, keeping stdout for the report. */
async function run(tree: string, script: string, args: string[]): Promise<boolean> {
  const proc = Bun.spawn(['bun', script, ...args], { cwd: tree, stdout: 'pipe', stderr: 'inherit' })
  for await (const chunk of proc.stdout) process.stderr.write(chunk)
  return (await proc.exited) === 0
}

const RESULT_FILES = ['latest.json', 'ssr-latest.json', 'ssr-memory-latest.json'] as const

async function measureTree(tree: string, side: Side, samples: Samples): Promise<void> {
  const results = join(tree, 'benchmarks', 'results')
  // Clear the previous round's files first: a bench that dies before writing
  // must leave a gap, not let the last round's numbers count twice.
  for (const f of RESULT_FILES) await rm(join(results, f), { force: true })
  const ok = [
    await run(tree, 'benchmarks/runner/bench-dom.ts', [`--framework=${FRAMEWORK}`]),
    await run(tree, 'benchmarks/ssr/bench-ssr.ts', [`--framework=${FRAMEWORK}`]),
    // A base that predates bench-ssr-memory.ts's --framework= measures all
    // three apps; addRound picks BarefootJS out either way.
    await run(tree, 'benchmarks/ssr/bench-ssr-memory.ts', [`--framework=${FRAMEWORK}`]),
  ]
  if (ok.some((x) => !x)) samples.failures[side].push('a bench script exited non-zero (see the job log)')
  const files = await Promise.all(
    RESULT_FILES.map(async (f) => {
      const file = Bun.file(join(results, f))
      return (await file.exists()) ? JSON.parse(await file.text()) : null
    }),
  )
  const missing = RESULT_FILES.filter((_, i) => files[i] === null)
  if (missing.length > 0) {
    samples.failures[side].push(`no results written: ${missing.join(', ')}`)
    return
  }
  const [dom, ssr, mem] = files as [FullResults, SsrJson, SsrMemoryJson]
  addRound(samples, side, dom, ssr, mem)
}

async function gitLabel(tree: string): Promise<string> {
  const proc = Bun.spawn(['git', 'rev-parse', '--short=10', 'HEAD'], { cwd: tree, stdout: 'pipe' })
  const text = (await new Response(proc.stdout).text()).trim()
  await proc.exited
  return text || tree
}

async function main() {
  const args = process.argv.slice(2)
  const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=')
  const baseArg = arg('base')
  if (!baseArg) {
    console.error(
      'usage: bun benchmarks/runner/compare.ts --base=<checkout> [--head=<checkout>] [--head-label=<sha>] [--rounds=5] [--md]',
    )
    process.exit(2)
  }
  const base = resolve(baseArg)
  const head = resolve(arg('head') ?? join(import.meta.dirname, '..', '..'))
  const rounds = Number(arg('rounds') ?? DEFAULT_ROUNDS)
  const md = args.includes('--md')

  const samples = emptySamples()
  for (let round = 0; round < rounds; round++) {
    // Flip the order each round so a runner that speeds up or slows down
    // over the job does not favour one side.
    const order: Array<[Side, string]> = round % 2 === 0 ? [['base', base], ['head', head]] : [['head', head], ['base', base]]
    for (const [side, tree] of order) {
      console.error(`\n=== round ${round + 1}/${rounds}: ${side} (${tree}) ===`)
      await measureTree(tree, side, samples)
    }
  }

  const ctx: ReportContext = {
    baseLabel: await gitLabel(base),
    // A pull_request checkout is GitHub's merge of the PR into its base, whose
    // SHA names nothing the reader knows; benchmark.yml passes the PR head's.
    headLabel: arg('head-label')?.slice(0, 10) || (await gitLabel(head)),
    rounds,
    harnessChanges: diffBlobIds(await blobIds(base), await blobIds(head)),
  }
  const report = formatReport(analyze(samples, rounds), samples, ctx)
  if (md) console.log(report)
  else console.error(`\n${report}`)
  if (samples.failures.head.length > 0) process.exitCode = 1
}

if (import.meta.main) {
  await main()
}
