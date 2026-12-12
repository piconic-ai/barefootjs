/**
 * BarefootJS Twig (PHP) Template Adapter
 *
 * Generates Twig template files (.twig) from BarefootJS IR.
 */

export { TwigAdapter, twigAdapter } from './adapter/index.ts'
export type { TwigAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences } from './render-divergences.ts'
export { serverValueHoles } from './server-value-holes.ts'
