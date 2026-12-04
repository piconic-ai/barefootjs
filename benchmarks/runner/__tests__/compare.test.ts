/**
 * The decision rule behind benchmark.yml's PR comment (compare.ts): a timing
 * is flagged only when every run of one side lies beyond every run of the
 * other AND the medians differ by the metric's threshold; sizes are exact.
 *
 * Runs in benchmark.yml (`bun test benchmarks/runner`).
 */
import { describe, expect, test } from 'bun:test'
import { addRound, analyze, diffBlobIds, emptySamples, formatReport, METRICS, type Samples } from '../compare.ts'
import type { FullResults } from '../report.ts'
import { OP_ORDER } from '../report.ts'

function stats(median: number) {
  return { n: 1, median, min: median, max: median, q1: median, q3: median, mean: median, stddev: 0 }
}

interface RoundShape {
  /** Per-op iterations; defaults to 10 ms each. */
  op?: Partial<Record<string, number[]>>
  shippedGzip?: number
  heap?: number[]
  interactive?: boolean
}

function round(shape: RoundShape = {}) {
  const dom: FullResults = {
    environment: {
      date: '2026-12-04T00:00:00.000Z',
      bunVersion: '1.3.14',
      chromiumVersion: '159',
      reactVersion: null,
      solidVersion: null,
      cpuModel: 'test',
    },
    frameworks: ['barefoot'],
    ops: OP_ORDER.map((op) => {
      const iterations = shape.op?.[op] ?? [10, 10, 10]
      return { op, framework: 'barefoot', ok: true, iterations, stats: stats(10) }
    }),
    extras: [
      {
        framework: 'barefoot',
        startupIterations: [20, 20],
        startupStats: stats(20),
        memoryIterations: [750_000],
        memoryStats: stats(750_000),
      },
    ],
    shippedJs: [{ framework: 'barefoot', raw: 38_000, gzip: shape.shippedGzip ?? 13_000 }],
  }
  const ssr = {
    results: [
      {
        framework: 'barefoot',
        serverRender: { iterations: [4, 4] },
        hydration: { iterations: [13, 13] },
        interactivity: shape.interactive === false ? { ok: false, reason: 'no danger row' } : { ok: true },
        payload: { clientJsGzip: 12_000, htmlGzip: 19_000 },
      },
      // The base of the first PR still measures every framework; only barefoot counts.
      { framework: 'react', serverRender: { iterations: [99] }, hydration: { iterations: [99] }, interactivity: { ok: true }, payload: { clientJsGzip: 1, htmlGzip: 1 } },
    ],
  }
  const mem = { results: [{ framework: 'barefoot', iterations: shape.heap ?? [1_700_000, 1_700_000] }] }
  return { dom, ssr, mem }
}

function samplesOf(base: RoundShape[], head: RoundShape[]): Samples {
  const samples = emptySamples()
  for (const r of base) {
    const { dom, ssr, mem } = round(r)
    addRound(samples, 'base', dom, ssr, mem)
  }
  for (const r of head) {
    const { dom, ssr, mem } = round(r)
    addRound(samples, 'head', dom, ssr, mem)
  }
  return samples
}

const rowFor = (samples: Samples, key: string) => analyze(samples).find((r) => r.metric.key === key)!

describe('analyze', () => {
  test('identical runs are unchanged everywhere', () => {
    const rows = analyze(samplesOf([{}, {}, {}], [{}, {}, {}]))
    expect(rows.map((r) => r.verdict)).toEqual(METRICS.map(() => 'same'))
  })

  test('flags a timing when every head run is slower than every base run by the threshold', () => {
    const base = [9, 10, 11].map((v) => ({ op: { swap: [v, v, v] } }))
    const head = [12, 13, 14].map((v) => ({ op: { swap: [v, v, v] } }))
    const row = rowFor(samplesOf(base, head), 'dom.swap')
    expect(row.verdict).toBe('worse')
    expect(row.change).toBeCloseTo(0.3)
    expect(row.spread).toBeCloseTo(0.2)
  })

  test('does not flag overlapping runs, however far apart their medians are', () => {
    // One slow base run overlaps the head runs: the runs do not separate.
    const base = [9, 10, 30].map((v) => ({ op: { swap: [v] } }))
    const head = [13, 14, 15].map((v) => ({ op: { swap: [v] } }))
    expect(rowFor(samplesOf(base, head), 'dom.swap').verdict).toBe('same')
  })

  test('does not flag a separated change below the threshold', () => {
    const base = [10, 10.1, 10.2].map((v) => ({ op: { swap: [v] } }))
    const head = [10.3, 10.4, 10.5].map((v) => ({ op: { swap: [v] } }))
    expect(rowFor(samplesOf(base, head), 'dom.swap').verdict).toBe('same')
  })

  test('uses each round once: a long round does not outvote short ones', () => {
    // Pooling iterations would let the 9-iteration head round dominate.
    const base = [{ op: { remove: [10] } }, { op: { remove: [10] } }]
    const head = [{ op: { remove: [10] } }, { op: { remove: Array(9).fill(20) } }]
    const row = rowFor(samplesOf(base, head), 'dom.remove')
    expect(row.head).toBe(15)
    expect(row.verdict).toBe('same')
  })

  test('marks better as well as worse', () => {
    const base = [{ heap: [1_800_000] }, { heap: [1_800_000] }]
    const head = [{ heap: [1_700_000] }, { heap: [1_700_000] }]
    expect(rowFor(samplesOf(base, head), 'ssr.heap').verdict).toBe('better')
  })

  test('marks any size change, byte-exact', () => {
    const row = rowFor(samplesOf([{}], [{ shippedGzip: 13_001 }]), 'dom.shippedGzip')
    expect(row.verdict).toBe('worse')
    expect(row.spread).toBeNull()
  })
})

describe('failures', () => {
  test('a failed op is reported and leaves its row missing', () => {
    const samples = emptySamples()
    const head = round()
    head.dom.ops = head.dom.ops.map((o) => (o.op === 'swap' ? { ...o, ok: false, reason: 'wrong rows', iterations: [] } : o))
    const base = round()
    addRound(samples, 'base', base.dom, base.ssr, base.mem)
    addRound(samples, 'head', head.dom, head.ssr, head.mem)
    expect(samples.failures.head).toEqual(['swap: wrong rows'])
    expect(rowFor(samples, 'dom.swap').verdict).toBe('missing')
  })

  test('a failed interactivity gate is a head failure in the report', () => {
    const samples = samplesOf([{}], [{ interactive: false }])
    expect(samples.interactive.head).toBe(false)
    const report = formatReport(analyze(samples), samples, { baseLabel: 'b', headLabel: 'h', rounds: 1, harnessChanges: [] })
    expect(report).toContain("❌ **This PR's benchmark run failed:** SSR interactivity gate: no danger row")
  })
})

describe('incomplete rounds', () => {
  test('a metric with fewer rounds than requested is never marked', () => {
    // One surviving base round against five head rounds would otherwise separate.
    const base = [{ op: { swap: [10] } }]
    const head = [20, 20, 20, 20, 20].map((v) => ({ op: { swap: [v] } }))
    const row = analyze(samplesOf(base, head), 5).find((r) => r.metric.key === 'dom.swap')!
    expect(row.verdict).toBe('incomplete')
    expect(row.head).toBe(20)
  })

  test('sizes still compare from a single round', () => {
    const rows = analyze(samplesOf([{}], [{ shippedGzip: 13_001 }, {}]), 2)
    expect(rows.find((r) => r.metric.key === 'dom.shippedGzip')!.verdict).toBe('worse')
  })

  test('a failed base never reads as "no change"', () => {
    const samples = samplesOf([], [{}, {}])
    samples.failures.base.push('no results written: latest.json')
    const report = formatReport(analyze(samples, 2), samples, { baseLabel: 'b', headLabel: 'h', rounds: 2, harnessChanges: [] })
    expect(report).not.toContain('No change beyond run-to-run noise.')
    expect(report).toContain('❔ Not compared (a side has fewer than 2 good runs): create1k')
    expect(report).toContain('❔ The base run reported failures: no results written: latest.json')
  })
})

describe('formatReport', () => {
  const ctx = { baseLabel: 'abc', headLabel: 'def', rounds: 5, harnessChanges: [] as string[] }

  test('says so when nothing moved beyond noise', () => {
    const samples = samplesOf([{}, {}], [{}, {}])
    const report = formatReport(analyze(samples), samples, ctx)
    expect(report).toContain('No change beyond run-to-run noise.')
    expect(report).toContain('| | base | this PR | change | run-to-run spread | |')
    expect(report).not.toMatch(/\| (react|React|solid|Solid) /)
  })

  test('summarises regressions first and notes a changed harness', () => {
    const samples = samplesOf([{}], [{ shippedGzip: 13_512 }])
    const report = formatReport(analyze(samples), samples, { ...ctx, harnessChanges: ['benchmarks/runner/bench-dom.ts'] })
    expect(report).toContain('⚠️ **Slower or larger than base:** shipped JS (gzip) (+512 B (+3.9 %))')
    expect(report).toContain('`benchmarks/runner/bench-dom.ts`')
  })
})

describe('diffBlobIds', () => {
  test('lists added, removed and changed files', () => {
    const base = new Map([
      ['a', '1'],
      ['b', '2'],
    ])
    const head = new Map([
      ['b', '3'],
      ['c', '4'],
    ])
    expect(diffBlobIds(base, head)).toEqual(['a', 'b', 'c'])
  })
})
