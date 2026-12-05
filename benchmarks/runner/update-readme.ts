/**
 * Rewrites the auto-generated results block of benchmarks/README.md from
 * the JSON each bench writes to benchmarks/results/:
 *
 *   latest.json             runner/bench-dom.ts      (DOM update suite)
 *   ssr-latest.json         ssr/bench-ssr.ts         (SSR + hydration)
 *   ssr-memory-latest.json  ssr/bench-ssr-memory.ts  (post-hydration heap)
 *   reactive-latest.json    reactive.ts              (reactive primitives)
 *
 * Only the text between the `<!-- benchmark-results:start -->` and
 * `<!-- benchmark-results:end -->` markers is replaced; the prose around it
 * is hand-written and left alone. The block (built by readme-block.ts)
 * embeds the charts this script also writes to benchmarks/charts/, one SVG
 * per theme, with the exact numbers in a collapsed table under each chart.
 *
 * Run every bench in full first — this script refuses a `--quick`, `--framework=` or `--op=` run (see
 * validate-results.ts), since those overwrite the same JSON files.
 *
 * `.github/workflows/update-benchmark-results.yml` runs the four benches and
 * this script on a schedule and opens a PR with the diff.
 *
 * Usage:
 *   bun benchmarks/runner/update-readme.ts [--dry-run]
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  END,
  renderBlock,
  renderCharts,
  START,
  type ReactiveResults,
  type SsrMemoryResults,
  type SsrResults,
} from './readme-block.ts'
import type { FullResults } from './report.ts'
import { assertCompleteDomRun, assertCompleteSsrRun } from './validate-results.ts'

const runnerDir = import.meta.dirname
const benchDir = join(runnerDir, '..')
const resultsDir = join(benchDir, 'results')
const readmePath = join(benchDir, 'README.md')

const dryRun = process.argv.slice(2).includes('--dry-run')

async function loadJson<T>(name: string, producer: string): Promise<T> {
  const path = join(resultsDir, name)
  const file = Bun.file(path)
  if (!(await file.exists())) {
    throw new Error(`missing ${path} — run \`bun ${producer}\` first`)
  }
  return JSON.parse(await file.text()) as T
}

async function main() {
  const dom = await loadJson<FullResults>('latest.json', 'benchmarks/runner/bench-dom.ts')
  const ssr = await loadJson<SsrResults>('ssr-latest.json', 'benchmarks/ssr/bench-ssr.ts')
  const mem = await loadJson<SsrMemoryResults>('ssr-memory-latest.json', 'benchmarks/ssr/bench-ssr-memory.ts')
  const re = await loadJson<ReactiveResults>('reactive-latest.json', 'benchmarks/reactive.ts')
  assertCompleteDomRun(dom)
  assertCompleteSsrRun(ssr)
  assertCompleteSsrRun(mem, { file: 'ssr-memory-latest.json', producer: 'bench-ssr-memory.ts' })

  const readme = await Bun.file(readmePath).text()
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`${readmePath} has no ${START} … ${END} block`)
  }

  const all = { dom, ssr, mem, re }
  const block = renderBlock(all)
  const charts = renderCharts(all)
  const next = readme.slice(0, start) + block + readme.slice(end + END.length)

  if (dryRun) {
    console.log(block)
    console.log(`\n(charts not written: ${[...charts.keys()].join(', ')})`)
    return
  }
  for (const [rel, svg] of charts) {
    const path = join(benchDir, rel)
    mkdirSync(dirname(path), { recursive: true })
    await Bun.write(path, svg)
  }
  console.log(`benchmarks/charts: wrote ${charts.size} charts`)
  if (next === readme) {
    console.log('benchmarks/README.md: results block already up to date')
    return
  }
  await Bun.write(readmePath, next)
  console.log('benchmarks/README.md: results block updated')
}

await main()
