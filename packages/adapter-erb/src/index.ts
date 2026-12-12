/**
 * BarefootJS ERB (Embedded Ruby) Template Adapter
 *
 * Generates ERB template files (.erb) from BarefootJS IR.
 */

export { ErbAdapter, erbAdapter } from './adapter/index.ts'
export type { ErbAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences } from './render-divergences.ts'
export { serverValueHoles } from './server-value-holes.ts'
