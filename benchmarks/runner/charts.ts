/**
 * Static SVG bar charts for the README results snapshot.
 *
 * GitHub renders an `<img>`-referenced SVG but runs no script in it, so each
 * chart is drawn here at a fixed size, once per theme (`update-readme.ts`
 * pairs the two with `<picture>` so GitHub picks the one matching the
 * reader's theme). Every chart shares the same geometry — width, bar
 * thickness, type sizes — so the README's charts read as one set.
 *
 * Colours and framework order come from `frameworks.ts`. Exact values stay
 * in the tables `update-readme.ts` writes under each chart; a bar carries a
 * value label and a `<title>` tooltip, never colour alone.
 */
import { BRAND_COLOR, DISPLAY_ORDER, displayName, inDisplayOrder, type DisplayFramework } from './frameworks.ts'

export type Theme = 'light' | 'dark'

export interface Bar {
  framework: string
  /** `null` draws no bar and labels the row `note` (e.g. a failed run). */
  value: number | null
  note?: string
}

export interface BarGroup {
  /** Row label. Omit to label each bar with its framework's name instead. */
  label?: string
  bars: Bar[]
}

export interface Panel {
  title: string
  groups: BarGroup[]
  format: (value: number) => string
  /** Axis tick text; defaults to `format`. */
  tick?: (value: number) => string
  /** A dashed vertical line, e.g. the vanilla baseline. */
  reference?: { value: number; label: string }
  /**
   * Upper end of the axis. Bars past it are cut at the edge with a break
   * mark and keep their real value label. Defaults to a round number above
   * the largest value.
   */
  cap?: number
}

export interface ChartOptions {
  theme: Theme
  /** Framework legend above the first panel. */
  legend?: boolean
  /** Accessible description, written as the SVG's `<title>`. */
  description: string
}

const WIDTH = 760
const LABEL_COL = 130
const VALUE_COL = 84
const BAR_H = 12
const BAR_GAP = 2
const GROUP_GAP = 10
const SINGLE_GAP = 4
const TITLE_H = 30
const REF_H = 16
const AXIS_H = 22
const PANEL_GAP = 18
const LEGEND_H = 28
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif`

const INK: Record<Theme, { text: string; muted: string; grid: string; reference: string; background: string }> = {
  light: { text: '#1f2328', muted: '#59636e', grid: '#d1d9e0', reference: '#8c959f', background: '#ffffff' },
  dark: { text: '#e6edf3', muted: '#9198a1', grid: '#3d444d', reference: '#6e7681', background: '#0d1117' },
}

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function fill(framework: string, theme: Theme): { fill: string; edge?: string } {
  const brand = BRAND_COLOR[framework as Exclude<DisplayFramework, 'vanilla'>]
  if (!brand) return { fill: INK[theme].reference }
  return { fill: brand[theme], edge: theme === 'light' ? brand.edgeLight : undefined }
}

/** A round axis end and its ticks: steps of 1, 2, 2.5 or 5 × 10^k, four to six of them. */
export function niceAxis(max: number): { end: number; ticks: number[] } {
  if (!(max > 0) || !Number.isFinite(max)) return { end: 1, ticks: [0, 1] }
  const rough = max / 5
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!
  const end = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let t = 0; t <= end + step / 1e6; t += step) ticks.push(Number(t.toPrecision(12)))
  return { end, ticks }
}

function axisFor(panel: Panel): { end: number; ticks: number[] } {
  if (panel.cap !== undefined) {
    const { ticks } = niceAxis(panel.cap)
    return { end: panel.cap, ticks: ticks.filter((t) => t <= panel.cap!) }
  }
  const values = panel.groups.flatMap((g) => g.bars.map((b) => b.value ?? 0))
  if (panel.reference) values.push(panel.reference.value)
  return niceAxis(Math.max(...values))
}

function panelHeight(panel: Panel): number {
  const rows = panel.groups.map((g) => groupHeight(g))
  return TITLE_H + (panel.reference ? REF_H : 0) + rows.reduce((a, b) => a + b, 0) + AXIS_H
}

function isSingle(group: BarGroup): boolean {
  return group.label === undefined
}

function groupHeight(group: BarGroup): number {
  const n = group.bars.length
  if (isSingle(group)) return n * (BAR_H + SINGLE_GAP)
  return n * BAR_H + (n - 1) * BAR_GAP + GROUP_GAP
}

/** A halo in the background colour keeps a value label legible where it crosses a grid or reference line. */
function valueLabelAttrs(ink: (typeof INK)[Theme]): string {
  return `font-size="11" fill="${ink.muted}" stroke="${ink.background}" stroke-width="3" stroke-linejoin="round" paint-order="stroke"`
}

function text(x: number, y: number, content: string, attrs: string): string {
  return `<text x="${x}" y="${y}" ${attrs}>${escapeXml(content)}</text>`
}

function renderPanel(panel: Panel, top: number, theme: Theme): string {
  const ink = INK[theme]
  const plotLeft = LABEL_COL
  const plotRight = WIDTH - VALUE_COL
  const { end, ticks } = axisFor(panel)
  const x = (v: number) => plotLeft + ((plotRight - plotLeft) * Math.min(v, end)) / end
  const out: string[] = []

  out.push(text(0, top + 18, panel.title, `font-size="14" font-weight="600" fill="${ink.text}"`))
  const plotTop = top + TITLE_H + (panel.reference ? REF_H : 0)
  const plotBottom = top + panelHeight(panel) - AXIS_H
  const tick = panel.tick ?? panel.format

  for (const t of ticks) {
    const tx = x(t)
    out.push(`<line x1="${tx}" x2="${tx}" y1="${plotTop - 4}" y2="${plotBottom}" stroke="${ink.grid}" stroke-width="1"/>`)
    out.push(text(tx, plotBottom + 15, tick(t), `font-size="11" fill="${ink.muted}" text-anchor="middle"`))
  }

  let y = plotTop
  for (const group of panel.groups) {
    const single = isSingle(group)
    const bars = inDisplayOrder(group.bars, (b) => b.framework)
    if (!single) {
      const mid = y + (bars.length * BAR_H + (bars.length - 1) * BAR_GAP) / 2
      out.push(text(plotLeft - 10, mid + 4, group.label!, `font-size="12" fill="${ink.text}" text-anchor="end"`))
    }
    for (const bar of bars) {
      if (single) {
        out.push(
          text(plotLeft - 10, y + BAR_H - 2, displayName(bar.framework), `font-size="12" fill="${ink.text}" text-anchor="end"`),
        )
      }
      const name = displayName(bar.framework)
      if (bar.value === null || !Number.isFinite(bar.value)) {
        out.push(text(plotLeft + 4, y + BAR_H - 2, `${name}: ${bar.note ?? 'n/a'}`, `font-size="11" fill="${ink.muted}"`))
      } else {
        const w = Math.max(2, x(bar.value) - plotLeft)
        const { fill: color, edge } = fill(bar.framework, theme)
        const stroke = edge ? ` stroke="${edge}" stroke-width="1"` : ''
        out.push(
          `<rect x="${plotLeft}" y="${y}" width="${w.toFixed(1)}" height="${BAR_H}" rx="2" fill="${color}"${stroke}><title>${escapeXml(`${name}: ${panel.format(bar.value)}`)}</title></rect>`,
        )
        if (bar.value > end) {
          const bx = plotLeft + w
          out.push(
            `<path d="M${bx - 7} ${y - 1}l4 ${BAR_H + 2}M${bx - 3} ${y - 1}l4 ${BAR_H + 2}" stroke="${ink.background}" stroke-width="2"/>`,
          )
        }
        out.push(text(plotLeft + w + 4, y + BAR_H - 2, panel.format(bar.value), valueLabelAttrs(ink)))
      }
      y += single ? BAR_H + SINGLE_GAP : BAR_H + BAR_GAP
    }
    if (!single) y += GROUP_GAP - BAR_GAP
  }

  if (panel.reference) {
    const rx = x(panel.reference.value)
    out.push(
      `<line x1="${rx}" x2="${rx}" y1="${plotTop - 6}" y2="${plotBottom}" stroke="${ink.reference}" stroke-width="2" stroke-dasharray="4 3"/>`,
    )
    out.push(text(rx + 4, plotTop - 6, panel.reference.label, `font-size="11" fill="${ink.muted}"`))
  }
  return out.join('')
}

function renderLegend(frameworks: string[], theme: Theme, hasReference: boolean): string {
  const ink = INK[theme]
  const out: string[] = []
  let x = 0
  for (const f of frameworks) {
    const { fill: color, edge } = fill(f, theme)
    const stroke = edge ? ` stroke="${edge}" stroke-width="1"` : ''
    out.push(`<rect x="${x}" y="6" width="12" height="12" rx="3" fill="${color}"${stroke}/>`)
    const name = displayName(f)
    out.push(text(x + 18, 16, name, `font-size="12" fill="${ink.text}"`))
    x += 18 + name.length * 7 + 18
  }
  if (hasReference) {
    out.push(`<line x1="${x}" x2="${x + 16}" y1="12" y2="12" stroke="${ink.reference}" stroke-width="2" stroke-dasharray="4 3"/>`)
    out.push(text(x + 22, 16, `${displayName('vanilla')} (baseline)`, `font-size="12" fill="${ink.text}"`))
  }
  return out.join('')
}

/** One SVG document holding the panels stacked top to bottom. */
export function renderChart(panels: Panel[], options: ChartOptions): string {
  const { theme } = options
  let top = options.legend ? LEGEND_H : 0
  const body: string[] = []
  if (options.legend) {
    const present = new Set(panels.flatMap((p) => p.groups.flatMap((g) => g.bars.map((b) => b.framework))))
    const frameworks = DISPLAY_ORDER.filter((f) => f !== 'vanilla' && present.has(f))
    body.push(renderLegend(frameworks, theme, panels.some((p) => p.reference)))
  }
  panels.forEach((panel, i) => {
    if (i > 0) top += PANEL_GAP
    body.push(renderPanel(panel, top, theme))
    top += panelHeight(panel)
  })
  const height = Math.ceil(top + 4)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" font-family="${escapeXml(FONT)}">`,
    `<title>${escapeXml(options.description)}</title>`,
    ...body,
    '</svg>',
    '',
  ].join('\n')
}
