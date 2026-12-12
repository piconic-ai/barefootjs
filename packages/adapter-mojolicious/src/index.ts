/**
 * BarefootJS Mojolicious EP Template Adapter
 *
 * Generates Mojolicious EP template files from BarefootJS IR.
 */

export { MojoAdapter, mojoAdapter } from './adapter/index.ts'
export type { MojoAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences } from './render-divergences.ts'
export { serverValueHoles } from './server-value-holes.ts'
