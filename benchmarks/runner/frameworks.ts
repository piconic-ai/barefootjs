/**
 * One place for how a framework is presented in every benchmark table and
 * chart: its column order, its display name and its colour.
 *
 * The benches run frameworks in whatever order suits the measurement
 * (bench-ssr.ts runs react first, bench-dom.ts discovers apps from disk);
 * presentation re-sorts into DISPLAY_ORDER so a reader always finds
 * BarefootJS, React and Solid in the same place, with the vanilla baseline
 * last.
 */

export const DISPLAY_ORDER = ['barefoot', 'react', 'solid', 'vanilla'] as const

export type DisplayFramework = (typeof DISPLAY_ORDER)[number]

export const DISPLAY_NAME: Record<DisplayFramework, string> = {
  barefoot: 'BarefootJS',
  react: 'React',
  solid: 'Solid',
  vanilla: 'Vanilla JS',
}

/**
 * Brand colours, light and dark theme. BarefootJS is the site's brand green
 * (`--gradient-start` in site/shared/styles/tokens.css: oklch(0.65 0.18 145)
 * light, oklch(0.70 0.18 145) dark, as sRGB hex). React is its logo cyan.
 * Solid is its logo navy, stepped to the logo's lighter blue on a dark
 * surface where the navy would sink into the background. `edge` outlines
 * a bar whose fill is too pale to hold its shape on the light surface.
 */
export const BRAND_COLOR: Record<
  Exclude<DisplayFramework, 'vanilla'>,
  { light: string; dark: string; edgeLight?: string }
> = {
  barefoot: { light: '#31aa40', dark: '#45ba50' },
  react: { light: '#61dafb', dark: '#61dafb', edgeLight: '#2aa3c7' },
  solid: { light: '#2c4f7c', dark: '#518ac8' },
}

export function displayName(framework: string): string {
  return DISPLAY_NAME[framework as DisplayFramework] ?? framework
}

function rank(framework: string): number {
  const i = DISPLAY_ORDER.indexOf(framework as DisplayFramework)
  return i === -1 ? DISPLAY_ORDER.length : i
}

/** Sorts into DISPLAY_ORDER; unknown frameworks keep their order, last. */
export function inDisplayOrder<T>(items: readonly T[], key: (item: T) => string): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(key(a.item)) - rank(key(b.item)) || a.index - b.index)
    .map(({ item }) => item)
}
