/**
 * Slot unification Step A4 (spec/slot-unification.md §5a) — post-hydration
 * JS heap size for the SSR bench's three apps, n=3, forced GC, borrowing
 * benchmarks/runner/bench-dom.ts's memory methodology (CDP
 * `HeapProfiler.collectGarbage` + `Performance.getMetrics` /
 * `JSHeapUsedSize`).
 *
 * Adapted from the Stage 0 spike's four-column version (commit e1e0666c,
 * branch claude/slot-claim-spike) — that version added a throwaway
 * `barefoot-claim` hand-written prototype app as a fourth column to bound
 * the claim-once model's memory ceiling before any real implementation
 * existed. This repo has no such app (A2/A3 already landed the real
 * claim-plan interpreter into `barefoot` itself), so this script only ever
 * measures the three real SSR bench apps.
 *
 * NOT the same measurement as the "1755KB / 1480KB" figures quoted
 * elsewhere in spec/slot-unification.md — those come from
 * benchmarks/runner/bench-dom.ts's DOM-update suite (benchmarks/apps/, a
 * different app harness), which measures the heap DELTA of a `#run` button
 * click that CREATES 1,000 rows client-side. This script's apps are SSR'd
 * (rows already exist as parsed HTML before any JS runs) and there's no
 * equivalent "create" action to delta against — so this instead reports
 * the ABSOLUTE post-hydration JS heap per app, which isolates each
 * framework's JS-side hydration bookkeeping (signals, effects, closures,
 * listener maps, claim-plan tables) for the same 1,000-row DOM, not the DOM
 * node memory itself (that part should be near-identical across apps
 * modulo marker byte/node-count differences). Treat this as a DIRECTIONAL
 * number, not as comparable to the DOM-suite figures.
 *
 * Usage:
 *   bun benchmarks/ssr/bench-ssr-memory.ts [--md] [--framework=a,b]
 *
 * Besides the table, the run is persisted to
 * `benchmarks/results/ssr-memory-latest.json` so `runner/update-readme.ts`
 * can fold it into the README's results section.
 */
import { join } from 'node:path'
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test'
import { chromiumLaunchOptions } from '../runner/chromium.ts'
import { displayName, inDisplayOrder } from '../runner/frameworks.ts'
import { median, computeStats } from '../runner/stats.ts'
import { startServer } from './serve.ts'

const ssrDir = import.meta.dirname
const resultsDir = join(ssrDir, '..', 'results')

const ALL_FRAMEWORKS = ['react', 'solid', 'barefoot'] as const
const ITERS = 3

/** Shape of `benchmarks/results/ssr-memory-latest.json`. */
export interface SsrMemoryResults {
  environment: { date: string; bunVersion: string; chromiumVersion: string }
  iterations: number
  results: Array<{ framework: string; median: number; stddev: number; iterations: number[] }>
}

async function waitHydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.dataset.hydrated === '1', undefined, { timeout: 10_000 })
}

async function forceGC(session: CDPSession): Promise<void> {
  await session.send('HeapProfiler.collectGarbage')
}

async function getJsHeapUsed(session: CDPSession): Promise<number> {
  const { metrics } = await session.send('Performance.getMetrics')
  const m = metrics.find((x) => x.name === 'JSHeapUsedSize')
  return m ? m.value : Number.NaN
}

async function measureHeapOnce(browser: Browser, appUrl: string): Promise<number> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(appUrl)
  await waitHydrated(page)

  const session = await context.newCDPSession(page)
  await session.send('Performance.enable')
  await forceGC(session)
  const heap = await getJsHeapUsed(session)

  await context.close()
  return heap
}

function fmtBytes(n: number): string {
  return `${(n / 1024).toFixed(1)}KB`
}

/**
 * `--md` emits the same numbers as a markdown table so CI can paste it into
 * the benchmark PR comment alongside the DOM and SSR suites. This metric is
 * the one the lazy row graph (`spec/slot-unification.md` §9) moves most, so
 * it needs an automated guard rather than local runs only.
 */
const args = process.argv.slice(2)
const mdMode = args.includes('--md')
// Same filter as bench-dom.ts / bench-ssr.ts. runner/compare.ts measures
// BarefootJS alone; update-readme.ts refuses a filtered run, as it does
// the other benches' (validate-results.ts).
const frameworkFilter = args.find((a) => a.startsWith('--framework='))?.split('=')[1]?.split(',')
const FRAMEWORKS = ALL_FRAMEWORKS.filter((f) => !frameworkFilter || frameworkFilter.includes(f))

async function main() {
  const server = startServer(0)
  const browser = await chromium.launch(chromiumLaunchOptions())
  const chromiumVersion = browser.version()
  const rows: Array<{ framework: string; med: number; iterations: number[]; stddev: number }> = []
  try {
    if (!mdMode) console.log(`Post-hydration JS heap (forced GC), n=${ITERS}, 1000 rows\n`)
    for (const framework of FRAMEWORKS) {
      const appUrl = `http://localhost:${server.port}/${framework}/index.html`
      const iterations: number[] = []
      for (let i = 0; i < ITERS; i++) iterations.push(await measureHeapOnce(browser, appUrl))
      const stats = computeStats(iterations)
      rows.push({ framework, med: median(iterations), iterations, stddev: stats.stddev })
      if (!mdMode) {
        console.log(
          `${framework.padEnd(16)} median ${fmtBytes(median(iterations)).padStart(10)}  (n=${ITERS}: ${iterations
            .map(fmtBytes)
            .join(', ')})  stdev ${fmtBytes(stats.stddev)}`,
        )
      }
    }
  } finally {
    await browser.close()
    server.stop()
  }

  if (mdMode) {
    const shown = inDisplayOrder(rows, (r) => r.framework)
    console.log(`| Metric | ${shown.map((r) => displayName(r.framework)).join(' | ')} |`)
    console.log(`|---|${shown.map(() => '---').join('|')}|`)
    console.log(
      `| Post-hydration heap (median, n=${ITERS}) | ${shown.map((r) => fmtBytes(r.med)).join(' | ')} |`,
    )
    console.log(`| stdev | ${shown.map((r) => fmtBytes(r.stddev)).join(' | ')} |`)
  }

  const data: SsrMemoryResults = {
    environment: { date: new Date().toISOString(), bunVersion: Bun.version, chromiumVersion },
    iterations: ITERS,
    results: rows.map((r) => ({ framework: r.framework, median: r.med, stddev: r.stddev, iterations: r.iterations })),
  }
  await Bun.write(join(resultsDir, 'ssr-memory-latest.json'), `${JSON.stringify(data, null, 2)}\n`)
}

await main()
