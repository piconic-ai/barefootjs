/**
 * BarefootJS JSX Compiler
 *
 * Multi-backend JSX compiler that generates Marked Templates and Client JS.
 */

// Main compiler API
export { compileJSX, buildMetadata } from './compiler.ts'
export type { CompileResult, CompileOptions, CompileOptionsWithAdapter, FileOutput } from './compiler.ts'

// SSR template-variable defaults (manifest seeds for stash-based adapters)
export { extractSsrDefaults, deriveStashFromDefaults, encodeUndefinedMembers, decodeUndefinedMembers, UNDEFINED_SENTINEL } from './ssr-defaults.ts'

// #3144: shared "is this a component-body local bound to an opaque call"
// check, consulted by every non-JS-runtime adapter's `call()` fallback
// before it treats a zero-arg identifier call as a signal getter.
export { isOpaqueLocalAccessorName } from './opaque-local-accessor.ts'

// The one event-handler-name classification (`on[A-Z]`) — `only`/`once` are
// data props, not handlers. Shared by the IR builder, client-JS prop wiring
// and the SSR adapters' "a handler has no SSR value" skips.
export { isEventHandlerName, isHydrationPayloadPropName } from './event-handler-name.ts'
export { fallbackChainParts, nullishChainParts } from './children-nullish.ts'

// Shared props-destructure binding + alias-map helpers (#2524, #2788)
export { propsDestructureBinding, buildPropAliasMap, isIdentifierName, resolveBodyDestructuredPropAliases } from './props-binding.ts'
export type { SsrDefault } from './ssr-defaults.ts'

// Bare local-const alias-hop resolution for a signal/memo getter name
// (`const items__alias = items`) — #2778's CSR-template fix, reused (not
// re-walked) by SSR-side alias resolution (#2813: DSL stash seeding,
// Go's zero-arg-call field routing).
export { resolveGetterAliases, collectAliasableGetterNames } from './ir-to-client-js/csr-substitute.ts'

// Import-alias resolution (#2777 client-JS registry key; #2822 SSR cross-template
// call names) — a local alias -> declared/exported name map built from
// `ir.metadata.imports`. DSL adapters build this once per compile and look up
// `aliasMap.get(comp.name) ?? comp.name` at each cross-template-call-name site.
export { buildImportAliasMap } from './ir-to-client-js/component-scope.ts'

// Backend-neutral SSR seed plan (in-template derived signal/memo seeding)
export { appliedPropDefaults, computeSsrSeedPlan, hasComputedDefault, inDefaultReadOrder, type PropDefaultApplication } from './ssr-seed-plan.ts'
export type { ResolvedPropDefault } from './prop-default-resolution.ts'
export type { SeedRefuseReason, SsrSeedPlan, SsrSeedStep } from './ssr-seed-plan.ts'

// Pure IR types
export type {
  JsSourceText,
  ComponentIR,
  IRNode,
  IRElement,
  IRAttribute,
  IRText,
  IRExpression,
  IRConditional,
  IRLoop,
  IRLoopChildComponent,
  LoopParamBinding,
  LoopBindingPathSegment,
  RestExcludeKey,
  IRComponent,
  IRFragment,
  IRSlot,
  IRIfStatement,
  IRProvider,
  IRAsync,
  IRMetadata,
  AttrValue,
  LiteralAttr,
  ExpressionAttr,
  TypedExprSource,
  BooleanAttr,
  BooleanShorthandAttr,
  TemplateAttr,
  SpreadAttr,
  SpreadAliasOverrider,
  JsxChildrenAttr,
  IRTemplatePart,
  IRProp,
  IRScopeUnit,
  IRPermanentKey,
  IRPlacedVia,
  IRRowPathStep,
  IRUnsendableProp,
  IRScopeUnits,
  IRSlotPlacement,
  ParamInfo,
  PropDefaultPart,
  PropDefaultRead,
  PropertyInfo,
  MemoInfo,
  ConstantInfo,
  TypeInfo,
  TypeDefinition,
  SourceLocation,
  CompilerError,
  ErrorSuggestion,
  EscapeKind,
  EscapeSsrCost,
  ConformancePin,
  ConformancePins,
  RenderDivergences,
  ImportInfo,
} from './types.ts'
export { isElidedFactoryGetter, isChildrenPropParam } from './types.ts'

// Analyzer
export { analyzeComponent, listComponentFunctions, listComponentFunctions as listExportedComponents, scanComponentFile, findAliasedClientImportsOfServerComponents, createProgramForFile, createAnchoredProgram, needsTypeBasedDetection, resolveRelativeImportToFile, REACTIVE_PRIMITIVES, CLIENT_EXPORTS, BROWSER_ONLY_CLIENT_APIS, type AnalyzerContext, type ComponentFileScan, type ComponentImportRef, type ClientImportCorpusRow, type CorpusImportResolver } from './analyzer.ts'
export { createProgramForCorpus, type SharedProgramOptions } from './shared-program.ts'

// JSX to IR transformer
export { jsxToIR, createRegionIdState, type RegionIdState } from './jsx-to-ir.ts'
export { decideClientOnlyElision } from './ir-to-client-js/client-only-elision.ts'
export { checkStatementWrites } from './statement-write-refusal.ts'
export { checkRichTypeMethodCalls } from './rich-type-refusal.ts'

// Module exports generation (compiler layer)
export { generateModuleExports, extractFunctionParams, formatParamWithType, findReachableNames } from './module-exports.ts'

// Adapters
export { BaseAdapter } from './adapters/interface.ts'
export { DslTemplateAdapter, emitDerivedSeedAssignments } from './adapters/dsl-template-adapter.ts'
export type {
  LoopPlanSpelling,
  LoopRefusalSpelling,
  LoopRow,
  LoopRowSpelling,
  TemplateIdentifierSpelling,
} from './adapters/dsl-template-adapter.ts'
// Dependency-free adapter for tooling that only needs client JS (e.g. the
// profiler scenario driver) — the client output is adapter-independent.
export { TestAdapter, testAdapter } from './adapters/test-adapter.ts'
export type {
  TemplateAdapter,
  AdapterOutput,
  AdapterGenerateOptions,
  TemplateSections,
  TemplatePrimitiveEmit,
  TemplatePrimitiveRegistry,
  TemplateCallAcceptor,
} from './adapters/interface.ts'
export { JsxAdapter } from './adapters/jsx-adapter.ts'
export type { JsxAdapterConfig } from './adapters/jsx-adapter.ts'
export { rewriteImportsForTemplate, rewriteDynamicImportsInSource } from './adapters/template-imports.ts'
export { emitParsedExpr, emitParsedValue, primitivePlanFor, arithmeticHelper, groupBinaryOperand, groupUnaryOperand, groupObjectLiteralSegments, isStringTypedOperand, isStringConcatBinary, isNumericArithmeticResult } from './adapters/parsed-expr-emitter.ts'
export type { StringNameTest } from './adapters/parsed-expr-emitter.ts'
export { concatType, declaredValueMayBeNil, declaredValueTypes, loopRowType, type DeclaredValueTypes } from './adapters/loop-row-type.ts'
export { collectNumberValueNames, isNumberValuedExpr, numberValuedSeedNames } from './adapters/number-value.ts'
export { operandFacts, planPrimitive, planTest, spellTest, primitivesAt, isNativePlan, relationalHelper, isNativeToNumber, booleanValueSites, planTextDisplay, foldNegatedNumberLiteral, numberLiteralSpelling, isRuntimeNumberLiteral, plusSpelling, planToString, needsToString, strictEqSpelling, mayHoldObject, isNullishTest, isNilLiteralOperand, nilTestOperand, refuseUnspelledNilTest, NON_PRIMITIVE_EQUALITY_REASON } from './adapters/primitive-plan.ts'
export { refuseNonPrimitiveStrictEquality, type NonPrimitiveEqualitySink } from './adapters/non-primitive-equality.ts'
export { refuseInheritedConstServerReads } from './adapters/inherited-const-server-read.ts'
export { refuseUnloweredOperators } from './adapters/unlowered-operator.ts'
export { refuseUninlinableSeedCalls, type UninlinableSeedCallSink } from './adapters/uninlinable-seed-call.ts'
export { refuseUnloweredArrayElements } from './adapters/unlowered-array-element.ts'
export { refuseUnloweredIifeConsts } from './adapters/unlowered-iife-const.ts'
export { refuseSettledSeeds } from './adapters/refuse-settled-seeds.ts'
export { refuseUnappliedPropDefaults, type UnappliedPropDefaultSink } from './adapters/unapplied-prop-default.ts'
export { rewriteNilReadings, rewriteNilReadingsDeep, isNilReadingFallback, NAN_LITERAL } from './adapters/nil-reading.ts'
export type { PrimitiveOp, Proof, NativeSafeClaims, NativeSafeTable, PrimitiveHelper, NilTestHelper, PrimitivePlan, PrimitiveInputs, TextDisplay, NumberLiteralSpelling, PlusSpelling, StrictEqSpelling } from './adapters/primitive-plan.ts'
export {
  collectOperandTyping,
  withProvenStoredTypes,
  EMPTY_OPERAND_TYPING,
  UNKNOWN_FACTS,
  factsOf,
  factsOfType,
  isExactly,
  isNeverNil,
  provenPrimitive,
  typingFromNameTest,
  unionFacts,
} from './adapters/operand-typing.ts'
export type { OperandFacts, OperandType, NilReading, OperandTyping, ScopedOperandTyping, OperandTypingOptions } from './adapters/operand-typing.ts'
export { collectBooleanCarrierNames, mayYieldBooleanCarrier } from './adapters/boolean-carrier.ts'
export type { ArithmeticHelper, ParsedExprEmitter, LoweringEmitter, HigherOrderMethod, ArrayMethod, SortMethod, LiteralType } from './adapters/parsed-expr-emitter.ts'
export { collectLoopBoundNames } from './adapters/loop-bound-names.ts'
export { planStyleObject, type StyleObjectPlanEntry } from './adapters/style-object.ts'
export { filterCaptureCollisions } from './adapters/filter-capture-collisions.ts'
export { templateNameCollisionErrors } from './adapters/template-name-collisions.ts'
export {
  collectBooleanValueNames,
  isAriaBooleanAttr,
  isBooleanResultExpr, planTestOfSource,
  isBooleanResultParsed,
  isExplicitStringCall,
  stringifyBooleanBranches,
} from './adapters/boolean-result.ts'
export { isBareStringLiteral, isLiteralIndex, isStringTypeInfo } from './adapters/literal-value.ts'
export { collectBooleanTypedProps, collectNullableOptionalProps, isBooleanTypedPropRef } from './adapters/prop-classes.ts'
export type { BooleanTypedPropContext } from './adapters/prop-classes.ts'
export { collectImportedLoopChildComponentErrors, containsComponentCall, hasClientInteractivity } from './adapters/component-tree.ts'
export { isServerComponent, isServerOnlyComponent } from './server-component.ts'
export {
  ARRAY_METHOD_CATALOGUE,
  emitArrayMethod,
  lowerArrayMethod,
  prefixedArrayMethodSpelling,
} from './adapters/array-method.ts'
export {
  emitCallbackEval,
  evalBody,
  isPredicateMethod,
  lowerCallbackMethod,
  lowerSortComparator,
  nestedCallbackRefusal,
  filterPredicateShapeRefusal,
  missingFilterPredicateRefusal,
  isUnloweredCall,
  unloweredCallRefusal,
  sortEvalPlan,
  sortRefusal,
} from './adapters/callback-method.ts'
export type {
  CallbackCapture,
  CallbackEvalHelper,
  CallbackEvalOperand,
  CallbackEvalPlan,
  CallbackEvalSpelling,
  CallbackLoweringOptions,
  CallbackPlan,
  EvalBody,
  NilReadingSite,
  PredicateMethod,
  SortPlan,
} from './adapters/callback-method.ts'
export type {
  ArrayMethodArg,
  ArrayMethodDefault,
  ArrayMethodEntry,
  ArrayMethodHelper,
  ArrayMethodParam,
  ArrayMethodPlan,
  ArrayMethodSpelling,
} from './adapters/array-method.ts'
export { derivesScopeFromSlot } from './adapters/child-scope.ts'
export { decideScopeUnits, resolveCallUnit, crossesUnit, unitOpenedByElement, unitOpenedByCall, type ResolvedUnit, type ScopeUnitsLookup } from './scope-units.ts'
export { childTemplateName, componentPropKey, isEmptyComponentProps, planComponentProps, propsSpreadParam, resolveComponentPropKeys, spellComponentProps, templatePropValue } from './adapters/component-props.ts'
export type { ComponentPropEntry, ComponentPropSegment, ComponentPropSpelling, ComponentPropsOptions, ComponentPropsParam, EarlierComponentProps, ResolvedComponentProp, SpelledComponentPropSegment } from './adapters/component-props.ts'
export { parseUndefinedAlternateTernary, planAttrExpression, planSpreadAttr, spreadsPropsObject, } from './adapters/attr-plan.ts'
export { codeSafeStringLiteral, codeSafeStringArray } from './js-string-literal.ts'
export type { AttrExpressionPlan, AttrPlanContext, SpreadAttrPlan, SpreadPlanContext, UndefinedAlternateTernary } from './adapters/attr-plan.ts'
export { loopHeaderTargets, planLoop, savedLoopBindings, spellDestructureLocals, spellFilteredRow, spellSortedSource } from './adapters/loop-plan.ts'
export { computedConstContext, inlineComputedConstAttr, inlineComputedConsts } from './adapters/computed-const.ts'
export type { ComputedConstContext } from './adapters/computed-const.ts'
export type {
  DestructureSpelling,
  DestructureValue,
  LoopFilterPlan,
  LoopFilterPredicate,
  LoopFilterSpelling,
  LoopPlan,
  LoopPlanContext,
  LoopRowScopes,
  LoopSortSpelling,
  SavedLoopBinding,
} from './adapters/loop-plan.ts'
export { evaluateStaticLiteral, foldStaticBindings, isFullyStaticLiteral, resolveStaticLoopSource } from './static-literal.ts'
export { inlineIntersectionMembers } from './rich-type-evidence.ts'
export {
  arithmeticOperandIsNull,
  arithmeticOperandIsUndefined,
  arithmeticOperandCoercion,
  bareGetterCallName,
  attrValueMayBeNullish,
  collectAbsentPropSeedReads,
  collectNullableSignalGetters,
  collectNullishAttrContext,
  nullablePropsYieldedBy,
  isNeverNullishOperand,
  isNullableSignal,
  isNullishLiteral,
  NULL_COERCING_ARITHMETIC_OPS,
  nullableSignalAttrGetter,
  type NullishAttrContext,
  type ArithmeticCoercion,
} from './nullable-signal-attr.ts'
export { importsSearchParams, searchParamsLocalNames, envSignalLocalNames, envSignalReaderFor, ENV_SIGNAL_READERS, queryHrefLocalNames, matchSearchParamsMethodCall } from './adapters/env-signal.ts'
export type { EnvSignalReader } from './adapters/env-signal.ts'
export { matchQueryHrefCall, queryHrefArgs, type QueryHrefCall, type QueryHrefTriple } from './query-href-lowering.ts'
export {
  registerLoweringPlugin,
  getLoweringPlugins,
  prepareLoweringMatchers,
  matchLoweringCall,
  isValidHelperId,
  loweringNodeChildren,
  __resetLoweringPluginsForTest,
  type LoweringPlugin,
  type LoweringNode,
  type LoweringTriple,
  type LoweringMatcher,
} from './lowering-registry.ts'
export {
  queryHrefPlugin,
  registerBuiltinLoweringPlugins,
  BUILTIN_LOWERING_PLUGINS,
} from './builtin-lowering-plugins.ts'
// Register the built-in lowering plugins (queryHref, …) into the shared registry
// on load, so every adapter that imports @barefootjs/jsx recognises them with no
// explicit setup — queryHref is a default-applied plugin, not an adapter branch.
import { registerBuiltinLoweringPlugins as __registerBuiltins } from './builtin-lowering-plugins.ts'
__registerBuiltins()
export { emitIRNode } from './adapters/ir-node-emitter.ts'
export type { IRNodeEmitter, EmitIRNode } from './adapters/ir-node-emitter.ts'
export { emitAttrValue } from './adapters/attr-value-emitter.ts'
export type { AttrValueEmitter } from './adapters/attr-value-emitter.ts'
export { escapeLineStatementSigil } from './adapters/line-statement-text.ts'
export { escapeBraceDelimiters } from './adapters/brace-delimiter-text.ts'
export {
  isDangerousInnerHtmlAttr,
  resolveDangerousInnerHtml,
  dangerousInnerHtmlMetacharViolation,
  dangerousInnerHtmlDiagnostic,
  renderDangerousInnerHtml,
} from './adapters/dangerous-inner-html.ts'
export { renderElementAttributes, renderElementShell, renderFragmentScope, rawTextPartList, rawTextChildError } from './adapters/element-shell.ts'
export type { ElementShellSpelling } from './adapters/element-shell.ts'
export type { DangerousInnerHtmlResolution } from './adapters/dangerous-inner-html.ts'

// Client JS Generator
export { generateClientJs, generateClientJsWithSourceMap, analyzeClientNeeds } from './ir-to-client-js/index.ts'
export type { ClientJsResult } from './ir-to-client-js/index.ts'

// Source Map
export { SourceMapGenerator, buildSourceMapFromIR } from './ir-to-client-js/source-map.ts'
export type { SourceMapV3 } from './ir-to-client-js/source-map.ts'

// Client JS Combiner (for build scripts)
export { combineParentChildClientJs } from './combine-client-js.ts'

export interface PostBuildContext {
  /** Collected types: componentName → types content */
  types: Map<string, string>
  /** Absolute path to the output directory */
  outDir: string
  /** Absolute path to the project directory */
  projectDir: string
  /** Build manifest */
  manifest: Record<string, { clientJs?: string; markedTemplate: string; ssrDefaults?: Record<string, unknown> }>
  /**
   * Signal that the post-build step wrote (or otherwise altered) outputs the
   * CLI does not track directly — e.g. adapter-generated files produced
   * outside `outDir`. Used by the CLI's dev-reload sentinel so the browser
   * reloads only when a build actually changed the world.
   *
   * Adapters should call this after a real write (use your own
   * write-if-changed logic to decide). Safe to call multiple times per build.
   *
   * Optional on the type so older callers that construct a ctx manually (e.g.
   * in tests) don't have to supply one; the CLI always provides one at runtime.
   */
  markChanged?: () => void
}

/**
 * Project layout paths used by registry tooling (`bf add`, `search`,
 * `meta:extract`, `tokens`, `inspect`, etc.). These are consumed only by
 * non-build tooling — the build pipeline ignores them — but they live in
 * `barefoot.config.ts` so the project has a single source of truth.
 */
export interface BarefootPaths {
  /** Component registry root (where `bf add` lands new components). */
  components: string
  /** Tokens directory (tokens.json, tokens.css). */
  tokens: string
  /** Meta directory (meta/index.json + per-component meta files). */
  meta: string
}

// AttrValue constructors
export { AttrValueOf } from './types.ts'

// Per-escape-kind SSR cost — the one place every renderer reads the trade from (#2613)
export { ESCAPE_SSR_COST } from './types.ts'

// CSS Layer Prefixer
export { applyCssLayerPrefix } from './css-layer-prefixer.ts'

// Compiler instrumentation (bench + perf debugging)
export {
  enableCompilerInstrumentation,
  disableCompilerInstrumentation,
  resetCompilerCounters,
  getCompilerCounters,
  type CompilerCounters,
} from './instrumentation.ts'

// Errors
export { ErrorCodes, createError, formatError, generateCodeFrame } from './errors.ts'

// Value-reference classifier (#2432) — shared "is this a real value use"
// door for import-emission sites and the CLI's stripped-reference scan.
export { isValueReferenceIdentifier, collectValueReferencedNames } from './value-references.ts'

// Expression Parser
export { parseExpression, tsNodeToParsedExpr, asCallbackMethodCall, hasOpaqueCall, unboundCallbackParamRead, unboundCallbackParamReason, CALLBACK_METHODS, sortComparatorFromArrow, serializeParsedExpr, freeVarsInBody, freeIdentifiers, renameFreeIdentifiers, materializeGetterCalls, isSupported, isSupportedValue, exprToString, stringifyParsedExpr, identifierPath, parseBlockBody, parseBlockBodyTolerant, foldBlockToExpr, predicateTernaryToLogical, containsHigherOrder, extractArrowBodyExpression, hasUnsafeStyleValue, parseProviderObjectLiteral, isFunctionShapedExpression, type ProviderObjectMember, type FoldBlockOptions } from './expression-parser.ts'
export { literalMemberIndex } from './literal-member-index.ts'
export { PARSED_EXPR_KINDS, ARRAY_METHOD_NAMES, SORT_KEY_TYPES, SORT_KEY_TARGETS, SORT_KEY_DIRECTIONS } from './expression-parser.ts'
export type { ParsedExpr, ObjectLiteralProperty, ParsedStatement, SortComparator, SortKey, FlatDepth, SupportLevel, SupportResult, TemplatePart } from './expression-parser.ts'
export { buildLoopChainExpr } from './loop-chain.ts'
export type { LoopChainInputs } from './loop-chain.ts'
export { isLowerableLoopDestructure, isLowerableObjectRestDestructure } from './loop-destructure.ts'

// Binding scope (#2482) — shared loop-bound-name resolution service
export { BindingScope, PROPS_OBJECT_IDENTIFIER, propsObjectIdentifier } from './scope/binding-scope.ts'
export type { ScopeBindingSource, ScopeBinding, ScopeFrame, LoopBindingSource, LoopValueType, NamedTypeFields } from './scope/binding-scope.ts'
export { arrayElementType, isSameLoopValueShape, loopValueTypeAt, unionOfLoopValueTypes } from './scope/binding-scope.ts'
export { isRootPropsObject, rootPropAliasNames, rootPropAliasesForLoop, rootPropReadName } from './scope/root-prop-alias.ts'

// Debug analysis
export {
  buildComponentGraph,
  buildComponentAnalysis,
  buildGraphFromIR,
  buildEventSummary,
  buildLoopSummary,
  buildWhyUpdate,
  traceUpdatePath,
  traceableNames,
  formatComponentGraph,
  formatUpdatePath,
  formatEventSummary,
  formatLoopSummary,
  formatWhyUpdate,
  describeFallback,
  formatFallbackExplanations,
  buildComponentSummary,
  formatComponentSummary,
  formatSignalTrace,
  generateStaticTrace,
  graphToJSON,
  resolveSetters,
  buildLocalFunctionSetterMap,
  makeIdCallRegex,
} from './debug.ts'
export type { ComponentGraph, ComponentAnalysis, SignalNode, MemoNode, EffectNode, DomBinding, UpdatePath, SignalTrace, EventBinding, SetterRef, FnSetterResolution, EventSummary, LoopInfo, LoopChildBinding, LoopSummary, WhyUpdateResult, WhyUpdateDep, WhyUpdateSource, FallbackExplanation, ComponentSummary } from './debug.ts'
export type { WrapReason } from './ir-to-client-js/reactivity.ts'

// Reactive performance profiler (#1690). Static half (SR5 budget, SR6 diff) +
// dynamic half (SR2/SR4 join, SR7 report, v1 analyses).
export {
  PROFILE_SCHEMA_VERSION,
  buildStaticBudget,
  formatStaticBudget,
  diffStaticBudget,
  formatBudgetDiff,
  buildProfileReport,
  formatProfileReport,
  buildIdIndex,
  joinProfilerEvents,
  parseProfilerId,
  analyzeHotSubscribers,
  formatHotSubscribers,
  findUninstrumentedEffects,
  analyzeWastedReReruns,
  formatWastedReReruns,
  analyzeBatchAdvisor,
  formatBatchAdvisor,
  evaluateProfileGates,
} from './profiler.ts'
export type {
  StaticBudget,
  StaticBudgetOptions,
  FanOutEntry,
  BudgetHandler,
  BudgetDiff,
  FanOutChange,
  ProfileReport,
  ProfileReportInput,
  ProfileCoverage,
  DiagnosticsSummary,
  EffectCandidate,
  IdIndex,
  ResolvedNode,
  JoinResult,
  JoinedEvent,
  UnattributedId,
  HotSubscribersResult,
  HotSubscriber,
  HotSubscribersOptions,
  WastedReRunsResult,
  WastedSubscriber,
  WastedReRunsOptions,
  BatchAdvisorResult,
  BatchCandidate,
  BatchSafety,
  ProfileSeverity,
  ProfileStatus,
  AgentFinding,
  ScenarioGuidance,
  GateName,
  GateConfig,
  GateCheck,
  GateResult,
} from './profiler.ts'

// Reactive profile — findings layer (#1690 dogfood: Bug A/C/D fixes, batch-candidate dedup,
// fallback-heavy detection, multi-component table, SR6 compile-diff).
export {
  buildReactiveProfile,
  buildProfileFromGraph,
  diffProfiles,
  formatSingleProfile,
  formatProfileTable,
  formatProfileDiff,
  profileToJSON,
} from './debug-profile.ts'
export type {
  ComponentProfile,
  ComponentProfileMetrics,
  ProfileFinding,
  ProfileDiff,
  ProfileDiffEntry,
} from './debug-profile.ts'

// HTML constants
export { BOOLEAN_ATTRS, isBooleanAttr } from './html-constants.ts'

// The compiler's source-level directives (single definition of their spelling)
export { USE_CLIENT_DIRECTIVE, CLIENT_EXPRESSION_DIRECTIVE } from './directives.ts'

// Shared props-object-pattern helpers for the Go / Mojo template adapters
export { augmentInheritedPropAccesses, parseRecordIndexAccess, evalStringArrayJoin, collectModuleStringConsts, lookupStaticRecordLiteral, resolveStaticConstBinding, lookupLiteralConst, collectContextConsumers, contextConsumerSeed, providerObjectMembers, type LiteralConst } from './augment-inherited-props.ts'
export type { RecordIndexAccess, RecordIndexEntry, ContextConsumer } from './augment-inherited-props.ts'
export { lookupStaticConstMember, readStaticConstMember, spellStaticConstMember, staticIndexKey, type StaticConstMemberRead, type StaticConstMemberSink } from './static-const-member.ts'

// HTML element attribute types
export type {
  // Event types
  TargetedEvent,
  TargetedInputEvent,
  TargetedFocusEvent,
  TargetedKeyboardEvent,
  TargetedMouseEvent,

  // Event handlers
  InputEventHandler,
  FocusEventHandler,
  KeyboardEventHandler,
  MouseEventHandler,
  ChangeEventHandler,

  // Base attributes
  BaseEventAttributes,
  HTMLBaseAttributes,

  // Form attribute helper types
  HTMLAttributeFormEnctype,
  HTMLAttributeFormMethod,
  HTMLAttributeAnchorTarget,

  // Element-specific attributes
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  TextareaHTMLAttributes,
  SelectHTMLAttributes,
  FormHTMLAttributes,
  AnchorHTMLAttributes,
  ImgHTMLAttributes,
  LabelHTMLAttributes,
  OptionHTMLAttributes,

  // SVG attributes (for components whose root is an `<svg>`, e.g. icons)
  SVGSVGAttributes,
} from './html-types.ts'

export { ServerValueSettlements } from './server-value-settlements.ts'
export { isServerReadSeedStep, refusalOwner } from './server-value-settlements.ts'

export { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
export { childReadFacts, childCallReadKeys, type ChildReadFacts } from './child-server-reads.ts'
export { childInputIsFunction, classifyEventNamedChildInput } from './child-input-value.ts'
export { seedServerReads, settleSsrSeedPlan } from './ssr-seed-settlement.ts'
