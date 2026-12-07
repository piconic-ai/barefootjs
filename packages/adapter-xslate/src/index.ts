/**
 * BarefootJS Text::Xslate (Kolon) Template Adapter
 *
 * Generates Text::Xslate Kolon template files (.tx) from BarefootJS IR.
 */

export { XslateAdapter, xslateAdapter } from './adapter/index.ts'
export type { XslateAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences, scopeIdLedger } from './render-divergences.ts'
