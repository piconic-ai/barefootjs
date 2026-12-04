/**
 * @barefootjs/adapter-tests — Public API
 *
 * Provides a conformance test suite for TemplateAdapter implementations.
 */

export { runJSXConformanceTests, normalizeHTML, stripConditionalMarkersForCrossAdapter } from './jsx-runner'
export { createFixture, normalizeExpectedHtml } from './types'
export { defineLimitation, limitationActual, limitationDiagnostics, LIMITATION_ID_RE } from './limitations'
export type { Limitation, LimitationKind, LimitationSpec } from './limitations'
export { limitations, findLimitation, listLimitationIds } from '../limitations'
export type { JSXFixture, JSXDataPoint, ExpectedDiagnostic } from './types'
export { runDataPointConformance } from './data-point-conformance'
export type { RunDataPointConformanceOptions } from './data-point-conformance'
export { indentHTML } from './indent-html'
// Adapter `test-render` modules import these through the narrow
// `@barefootjs/adapter-tests/harness-program` subpath instead (see that file).
export { compileFixtureJSX, harnessProgramFor } from './harness-program'
export type { RunJSXConformanceOptions, RenderOptions } from './jsx-runner'
export { runConformanceSuite } from './conformance'
export type {
  ConformanceAdapter,
  ConformanceCase,
  RunSuiteArgs,
} from './conformance'
export {
  templatePrimitiveCases,
  TemplatePrimitiveCaseId,
  runTemplatePrimitiveCase,
  FALLBACK_SENTINEL,
} from './cases/template-primitives'
export type { TemplatePrimitiveInput } from './cases/template-primitives'
export { runAdapterConformanceTests } from './run-adapter-conformance'
export type { RunAdapterConformanceOptions } from './run-adapter-conformance'
export { buildIslandProject, islandCases, runIslandConformance } from './island-conformance'
export type { IslandCaseId, IslandProject, IslandRenderer, RenderIslandsOptions } from './island-conformance'
export { compareHydrationProps } from './hydration-props-conformance'
export type { BfPDivergenceKind, HydrationPropsComparisonResult } from './hydration-props-conformance'
export { runHydrationPropsInventory } from './hydration-props-inventory'
export type { HydrationPropsInventorySpec } from './hydration-props-inventory'
export { assertDevReloadContract } from './dev-reload.contract'
export type { DevReloadFacts } from './dev-reload.contract'
export { assertScaffoldContract, ensureCreateCli } from './scaffold.contract'
export type { ScaffoldFacts } from './scaffold.contract'
export { assertRenderContract, decodeHtmlEntities } from './render.contract'
export type { AssertRenderContractOptions } from './render.contract'
