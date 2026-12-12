/**
 * BarefootJS Jinja2 Template Adapter
 *
 * Generates Jinja2 template files (.jinja) from BarefootJS IR.
 */

export { JinjaAdapter, jinjaAdapter } from './adapter/index.ts'
export type { JinjaAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences } from './render-divergences.ts'
export { serverValueHoles } from './server-value-holes.ts'
