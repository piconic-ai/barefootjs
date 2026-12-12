/**
 * BarefootJS Go html/template Adapter
 *
 * Generates Go html/template files from BarefootJS IR.
 */

export { GoTemplateAdapter, goTemplateAdapter } from './adapter/index.ts'
export type { GoTemplateAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences } from './render-divergences.ts'
export { serverValueHoles } from './server-value-holes.ts'
