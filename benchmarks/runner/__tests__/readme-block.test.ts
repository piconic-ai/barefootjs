/**
 * The README results block and its charts: framework order, display names,
 * brand colours, the capped DOM axis, and the theme pair of every chart.
 *
 * Runs in benchmark.yml (`bun test benchmarks/runner`).
 */
import { describe, expect, test } from 'bun:test'
import { escapeXml, niceAxis, renderChart } from '../charts.ts'
import { BRAND_COLOR, DISPLAY_ORDER, inDisplayOrder } from '../frameworks.ts'
import {
  CHARTS,
  END,
  renderBlock,
  renderCharts,
  START,
  type AllResults,
  type SsrResults,
} from '../readme-block.ts'
import { formatReportMd, OP_ORDER, type FullResults } from '../report.ts'

function stats(median: number) {
  return { n: 10, median, min: median, max: median, q1: median, q3: median, mean: median, stddev: 0 }
}

const ENV = {
  date: '2026-11-30T03:17:00.000Z',
  bunVersion: '1.3.14',
  chromiumVersion: '159.0.0.0',
  reactVersion: '19.3.1',
  solidVersion: '1.9.20',
  cpuModel: 'Test CPU',
}

/** Bench run order, deliberately not the display order. */
const DOM_RUN_ORDER = ['vanilla', 'solid', 'react', 'barefoot']
const FACTOR: Record<string, number> = { vanilla: 1, barefoot: 1.1, react: 1.5, solid: 0.9 }

function fixture(): AllResults {
  const dom: FullResults = {
    environment: ENV,
    frameworks: DOM_RUN_ORDER,
    ops: OP_ORDER.flatMap((op) =>
      DOM_RUN_ORDER.map((framework) => {
        // React's swap stands far past the axis cap, as it does in real runs.
        const median = 10 * FACTOR[framework]! * (op === 'swap' && framework === 'react' ? 3 : 1)
        return { op, framework, ok: true, iterations: Array(10).fill(median), stats: stats(median) }
      }),
    ),
    extras: DOM_RUN_ORDER.map((framework) => ({
      framework,
      startupIterations: [20],
      startupStats: stats(20 * FACTOR[framework]!),
      memoryIterations: [1],
      memoryStats: stats(256 * 1024 * FACTOR[framework]!),
    })),
    shippedJs: DOM_RUN_ORDER.map((framework) => ({ framework, raw: 4096, gzip: 1024 * FACTOR[framework]! })),
  }
  const ssrResult = (framework: string, render: number): SsrResults['results'][number] => ({
    framework,
    serverRender: { iterations: Array(20).fill(render), stats: stats(render) },
    hydration: { iterations: Array(10).fill(10), stats: stats(10) },
    interactivity: { ok: true },
    payload: { clientJsRaw: 20_000, clientJsGzip: 8_000, htmlRaw: 200_000, htmlGzip: 18_000 },
  })
  return {
    dom,
    ssr: {
      environment: { ...ENV, rowCount: 1000 },
      results: [ssrResult('react', 12), ssrResult('solid', 0.4), ssrResult('barefoot', 4)],
    },
    mem: {
      environment: ENV,
      iterations: 3,
      results: ['react', 'solid', 'barefoot'].map((framework) => ({ framework, median: 2_000_000, stddev: 100 })),
    },
    re: {
      environment: ENV,
      rows: [{ label: 'Create 100,000 signals', bfMs: 1.7, bfOps: 5.9e7, solidMs: 2.0, solidOps: 5e7 }],
    },
  }
}

const NAMES = ['BarefootJS', 'React', 'Solid']

function positions(haystack: string, needles: string[]): number[] {
  return needles.map((n) => haystack.indexOf(n))
}

describe('display order', () => {
  test('sorts into BarefootJS, React, Solid, Vanilla JS and keeps unknowns last', () => {
    expect(inDisplayOrder(['vanilla', 'solid', 'other', 'react', 'barefoot'], (f) => f)).toEqual([
      'barefoot',
      'react',
      'solid',
      'vanilla',
      'other',
    ])
    expect(DISPLAY_ORDER[0]).toBe('barefoot')
  })

  test('the DOM table lists columns in display order with display names, whatever the run order', () => {
    const [header] = formatReportMd(fixture().dom)
    expect(header).toBe('| Operation | BarefootJS | React | Solid | Vanilla JS |')
  })

  test('the SSR table lists columns in display order', () => {
    const block = renderBlock(fixture())
    expect(block).toContain('| Metric | BarefootJS | React | Solid |')
    expect(block).not.toContain('| react |')
  })
})

describe('renderBlock', () => {
  test('is wrapped in the markers and pairs each chart with a dark variant', () => {
    const block = renderBlock(fixture())
    expect(block.startsWith(START)).toBe(true)
    expect(block.endsWith(END)).toBe(true)
    for (const name of CHARTS) {
      expect(block).toContain(`srcset="charts/${name}-dark.svg"`)
      expect(block).toContain(`src="charts/${name}.svg"`)
    }
  })

  test('keeps the reactive microbench as a table-only appendix after the charts', () => {
    const block = renderBlock(fixture())
    const appendix = block.indexOf('### Appendix: reactive primitives')
    expect(appendix).toBeGreaterThan(block.indexOf('charts/ssr.svg'))
    expect(block.slice(appendix)).not.toContain('<picture>')
    expect(block).toContain('| Case | BarefootJS (ms) | Solid (ms) |')
  })
})

describe('renderCharts', () => {
  const charts = renderCharts(fixture())

  test('writes a light and a dark SVG per chart', () => {
    expect([...charts.keys()].sort()).toEqual(
      CHARTS.flatMap((n) => [`charts/${n}-dark.svg`, `charts/${n}.svg`]).sort(),
    )
  })

  test('uses each framework brand colour for its theme', () => {
    for (const [path, svg] of charts) {
      const theme = path.endsWith('-dark.svg') ? 'dark' : 'light'
      for (const brand of Object.values(BRAND_COLOR)) expect(svg).toContain(`fill="${brand[theme]}"`)
    }
  })

  test('draws bars in display order within every group', () => {
    const svg = charts.get('charts/dom.svg')!
    const createGroup = svg.slice(svg.indexOf('>create1k<'))
    const order = positions(
      createGroup,
      NAMES.map((n) => `<title>${n}:`),
    )
    expect(order.every((p) => p > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  test('caps the DOM axis and marks a bar cut at the cap with its real value', () => {
    const svg = charts.get('charts/dom.svg')!
    expect(svg).toContain('React: 4.50×')
    expect(svg).toContain('>4.50×<')
    expect(svg).toMatch(/<path d="M[\d.]+ [\d.]+l4 14M/)
  })

  test('leaves the vanilla baseline as a reference line, not a bar', () => {
    for (const svg of charts.values()) expect(svg).not.toContain('<title>Vanilla JS:')
    expect(charts.get('charts/dom.svg')).toContain('Vanilla JS = 1.00×')
  })

  test('labels single-bar panels by framework in display order', () => {
    const svg = charts.get('charts/ssr.svg')!
    const order = positions(svg, NAMES.map((n) => `>${n}<`))
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
})

describe('chart primitives', () => {
  test('niceAxis picks a round end with four to six ticks', () => {
    expect(niceAxis(21.25)).toEqual({ end: 25, ticks: [0, 5, 10, 15, 20, 25] })
    expect(niceAxis(2050.7)).toEqual({ end: 2500, ticks: [0, 500, 1000, 1500, 2000, 2500] })
    expect(niceAxis(0)).toEqual({ end: 1, ticks: [0, 1] })
  })

  test('escapes text it writes', () => {
    expect(escapeXml(`<a & "b">`)).toBe('&lt;a &amp; &quot;b&quot;&gt;')
    const svg = renderChart(
      [{ title: 'x < y', groups: [{ label: 'a&b', bars: [{ framework: 'barefoot', value: 1 }] }], format: String }],
      { theme: 'light', description: 'd' },
    )
    expect(svg).toContain('x &lt; y')
    expect(svg).toContain('>a&amp;b<')
  })

  test('labels a missing value instead of drawing a bar', () => {
    const svg = renderChart(
      [
        {
          title: 't',
          groups: [{ label: 'op', bars: [{ framework: 'react', value: null, note: 'failed' }] }],
          format: String,
        },
      ],
      { theme: 'light', description: 'd' },
    )
    expect(svg).toContain('React: failed')
    expect(svg).not.toContain('<rect')
  })
})
