/**
 * BarefootJS Blade (PHP) Template Adapter
 *
 * Generates Blade template files (.blade.php) from BarefootJS IR.
 */

export { BladeAdapter, bladeAdapter } from './adapter/index.ts'
export type { BladeAdapterOptions } from './adapter/index.ts'
export { conformancePins } from './conformance-pins.ts'
export { renderDivergences, dataPointDivergences, scopeIdLedger } from './render-divergences.ts'
