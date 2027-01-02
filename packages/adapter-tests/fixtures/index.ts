import { fixture as conditionalSiblingRoots } from './conditional-sibling-roots'
import { fixture as templateLiteralAttributeQuotes } from './template-literal-attribute-quotes'
import { fixture as templateLiteralAttributeEscape } from './template-literal-attribute-escape'
import { fixture as templateLiteralTextEscape } from './template-literal-text-escape'
import { fixture as templateLiteralStaticDelimiters } from './template-literal-static-delimiters'
import { fixture as clientTemplateStaticDelimiters } from './client-template-static-delimiters'
import { fixture as jsxPropTemplateDelimiters } from './jsx-prop-template-delimiters'
import { fixture as jsxPropNestedComponentPositions } from './jsx-prop-nested-component-positions'
import { fixture as jsxPropNestedComponentConditional } from './jsx-prop-nested-component-conditional'
import { fixture as jsxPropNestedComponentForwarded } from './jsx-prop-nested-component-forwarded'
import { fixture as jsxPropLoopRow } from './jsx-prop-loop-row'
import { fixture as staticChildQuotedKeys } from './static-child-quoted-keys'
import { fixture as childrenNullishFallback } from './children-nullish-fallback'
import { fixture as conditionalNestedClient } from './conditional-nested-loop-client-reactivity'
import { fixture as conditionalNestedPrecomputed } from './conditional-nested-loop-precomputed-reactivity'
import { fixture as nestedLoopStringAddition } from './nested-loop-string-addition'
import { fixture as nestedLoopAdditionShadowing } from './nested-loop-addition-shadowing'
import { fixture as entriesLoopStringAddition } from './entries-loop-string-addition'
import { fixture as fractionalNumberArrayProp } from './fractional-number-array-prop'
import { fixture as fractionalNumberArrayRowOps } from './fractional-number-array-row-ops'
import { fixture as fractionalNumberCompareMatrix } from './fractional-number-compare-matrix'
import { fixture as optionalObjectNullishCompare } from './optional-object-nullish-compare'
import { fixture as loopParamPropMemberCollision } from './loop-param-prop-member-collision'
import { fixture as loopParamPropMemberCollisionShapes } from './loop-param-prop-member-collision-shapes'
import { fixture as loopParamPropAliasNameCollision } from './loop-param-prop-alias-name-collision'
import { fixture as underscorePrefixedProp } from './underscore-prefixed-prop'
import { fixture as numberAdditionTextFormatting } from './number-addition-text-formatting'
import { fixture as numberArithmeticTextFormatting } from './number-arithmetic-text-formatting'
import { fixture as numberArithmeticAttrFormatting } from './number-arithmetic-attr-formatting'
import { fixture as numberArithmeticAttrForms } from './number-arithmetic-attr-forms'
import { fixture as numberArithmeticAttrExponentBoundaries } from './number-arithmetic-attr-exponent-boundaries'
import { fixture as numberArithmeticTextExponentBoundaries } from './number-arithmetic-text-exponent-boundaries'
import { fixture as memoLiteralDivision } from './memo-literal-division'
import { fixture as memoLiteralDivisionDestructured } from './memo-literal-division-destructured'
import { fixture as ternaryBooleanBranchAttr } from './ternary-boolean-branch-attr'
import { fixture as memoLoopParamCollision } from './memo-loop-param-collision'
import { fixture as memoStringConcatSignal } from './memo-string-concat-signal'
import { fixture as loopSetBoundParamShadow } from './loop-set-bound-param-shadow'
import { fixture as loopPreambleLocalShadow } from './loop-preamble-local-shadow'
import { fixture as nestedLoopIndexShadowsRowBinding } from './nested-loop-index-shadows-row-binding'
import { fixture as loopParamShadowsInlinedConst } from './loop-param-shadows-inlined-const'
import { fixture as nestedLoopRowBindingShadowShapes } from './nested-loop-row-binding-shadow-shapes'
import { fixture as nestedLoopPreambleShadowsRowBinding } from './nested-loop-preamble-shadows-row-binding'
import { fixture as nestedLoopFilterCapturesShadowingParam } from './nested-loop-filter-captures-shadowing-param'
import { fixture as nestedLoopKeysShadowsRowBinding } from './nested-loop-keys-shadows-row-binding'
import { fixture as nestedLoopFilterCapturesOuterBindings } from './nested-loop-filter-captures-outer-bindings'
import { fixture as nestedLoopFilterReadsOuterDestructureList } from './nested-loop-filter-reads-outer-destructure-list'
import { fixture as nestedDestructuredRowsReadOuterList } from './nested-destructured-rows-read-outer-list'
import { fixture as filterCaptureShadowedByMapParam } from './filter-capture-shadowed-by-map-param'
import { fixture as filterCaptureKeepsSameNameLiteral } from './filter-capture-keeps-same-name-literal'
import { fixture as filterCaptureReservedAnd } from './filter-capture-reserved-and'
import { fixture as mapParamNamedLoop } from './map-param-named-loop'
import { fixture as filterParamNamedLoop } from './filter-param-named-loop'
import { fixture as filterParamLiteralMatchesRenamedName } from './filter-param-literal-matches-renamed-name'
import { fixture as filterFeedsMapItemNamedProps } from './filter-feeds-map-item-named-props'
import { fixture as loopParamShadowsSignalAfterLoop } from './loop-param-shadows-signal-after-loop'
import { fixture as reservedNameAndSuffixedTwin } from './reserved-name-and-suffixed-twin'
import { fixture as reservedNameAndInternalTwin } from './reserved-name-and-internal-twin'
import { fixture as reservedNameAndRenamedTwin } from './reserved-name-and-renamed-twin'
import { fixture as reservedNameInSiblingLoops } from './reserved-name-in-sibling-loops'
import { fixture as reservedNameFilterParamAndInternalProp } from './reserved-name-filter-param-and-internal-prop'
import { fixture as reservedNameFilterParamRenamed } from './reserved-name-filter-param-renamed'
import { fixture as reservedNameFilterParamFeedsInternalMapParam } from './reserved-name-filter-param-feeds-internal-map-param'
import { fixture as undefinedSignalArithmeticMemo } from './undefined-signal-arithmetic-memo'
import { fixture as undefinedSignalArithmeticDirect } from './undefined-signal-arithmetic-direct'
import { fixture as undefinedSignalArithmeticMemoChains } from './undefined-signal-arithmetic-memo-chains'
import { fixture as numberDivisionText } from './number-division-text'
import { fixture as numberDivisionMatrix } from './number-division-matrix'
import { fixture as conditionalNestedStatic } from './conditional-nested-loop-static-reactivity'
import { fixture as conditionalNestedSignal } from './conditional-nested-loop-signal-reactivity'
import { fixture as counter } from './counter'
// Same-file reactive-factory helpers (#931, #2325): a helper wrapping
// createSignal in a shorthand-object return inlines pre-analysis, so the
// compiled output — and thus every adapter's marked template — must be
// byte-identical to counter.ts's hand-written createSignal call. This is
// the cross-adapter proof that #2325's object-return inlining generalizes
// (the compiler unit tests already cover it against a single test
// adapter; this fixture is what actually exercises Hono / Go / PHP /
// Django / Rust / Ruby / Perl / ... through the shared harness).
import { fixture as reactiveFactoryObjectReturn } from './reactive-factory-object-return'
// Shared-component corpus (#1466): fixture-hydrate fixtures lifted
// from `integrations/shared/components/` also participate in
// cross-adapter HTML conformance so the same .tsx is guaranteed to
// lower to byte-equivalent normalised HTML across Hono / Echo / Mojo
// / Go. `defineSharedFixture` merges a deterministic `__instanceId`
// into `props` so live SSR renders and the frozen
// `__snapshots__/<id>.html` carry the same `<ComponentName>_test`
// root scope id, normalised to `<ComponentName>_*` by `normalizeHTML`.
import { fixture as counterShared } from './counter-shared'
import { fixture as toggleShared } from './toggle-shared'
import { fixture as conditionalReturnButton } from './conditional-return-button'
import { fixture as conditionalReturnLink } from './conditional-return-link'
import { fixture as reactiveProps } from './reactive-props'
import { fixture as propsReactivityComparison } from './props-reactivity-comparison'
import { fixture as destructuredPropsLive } from './destructured-props-live'
import { fixture as bodyDestructuredPropsLive } from './body-destructured-props-live'
import { fixture as bodyDestructuredPropDefaultRenamed } from './body-destructured-prop-default-renamed'
import { fixture as bodyDestructuredPropsObjectAlias } from './body-destructured-props-object-alias'
import { fixture as bodyDestructuredPropDefaultArrow } from './body-destructured-prop-default-arrow'
import { fixture as form } from './form'
import { fixture as portal } from './portal'
import { fixture as todoApp } from './todo-app'
import { fixture as tagCloud } from './tag-cloud'
// #2389 patch-on-update: a keyed .map() row whose preamble builds a JSX
// leaf from item state and embeds it as a bare interpolation (`{cells}`) —
// same-key updates must patch that region in place, not freeze it. DSL-
// refused (BF021, preamble+JSX is jsRuntime-only) like tagCloud above.
import { fixture as preambleCells } from './preamble-cells'
// #3894: a keyed .map() row whose conditional branch is a bare expression
// calling a function. A same-key reuse must re-render the branch. DSL
// adapters refuse the module-scope helper call (BF101).
import { fixture as keyedRowBranchCall } from './keyed-row-branch-call'
import { fixture as keyedRowBranchMethodCall } from './keyed-row-branch-method-call'
// #3913: a preamble local read by both branches of a keyed row's conditional
// must be current when the row is reused and the branch swaps.
import { fixture as keyedRowBranchPreamble } from './keyed-row-branch-preamble'
import { fixture as keyedRowBranchPreambleIndex } from './keyed-row-branch-preamble-index'
import { fixture as keyedRowBranchPreambleSignal } from './keyed-row-branch-preamble-signal'
import { fixture as todoAppSsr } from './todo-app-ssr'
import { fixture as aiChat } from './ai-chat'
// #1467 Phase 2a: first `site/ui` source-root fixture (Button + its
// auto-inferred Slot sibling), proving the UI loader infrastructure.
import { fixture as button } from './button'
// #1467 Phase 2b: basic interactive `site/ui` primitives. Uncontrolled
// state toggles (`toggle` / `switch` / `checkbox`), pass-through native
// form controls (`input` / `textarea`), and static helpers exercising the
// runner's `interactions: undefined` skip path (`label` / `kbd`).
import { fixture as toggle } from './toggle'
import { fixture as switchFixture } from './switch'
import { fixture as checkbox } from './checkbox'
import { fixture as input } from './input'
import { fixture as textarea } from './textarea'
import { fixture as label } from './label'
import { fixture as kbd } from './kbd'
// #1467 Phase 2b deferral: `radio-group` — first fixture on the `demo`
// source root (`site/ui/components/<name>.tsx`), composing RadioGroup +
// RadioGroupItem with context propagation, which the single-root `ui`
// fixture model can't express.
import { fixture as radioGroup } from './radio-group'
// #1467 Phase 2c (disclosure): composed demo-root fixtures. `accordion`
// pairs context/effect-driven children with reactive-prop attribute
// bindings (and nests siblings: accordion → icon); `tabs` is the
// pure-prop contrast — no context, parent memos drive every binding.
import { fixture as accordion } from './accordion'
import { fixture as tabs } from './tabs'
// #1467 Phase 2c (overlay): portal-mounted surfaces. `dialog` (modal:
// ESC + close-button paths, context across the portal boundary),
// `popover` (trigger-anchored positioning via getBoundingClientRect),
// `tooltip` (hover-driven signal -> template attribute bindings; first
// user of the `hover` interaction step).
import { fixture as dialog } from './dialog'
import { fixture as popover } from './popover'
import { fixture as tooltip } from './tooltip'
// #1467 Phase 2d (selection/menu composites): `select` (portal listbox
// selection round trip), `dropdown-menu` (checkbox items toggling
// without closing), `combobox` (typed filtering via the hidden
// attribute + empty-state effect), `command` (always-open palette,
// search fan-out to item/group/empty visibility effects).
import { fixture as select } from './select'
import { fixture as dropdownMenu } from './dropdown-menu'
import { fixture as combobox } from './combobox'
import { fixture as command } from './command'
// #1467 Phase 2e (complex): `pagination` (one signal fanned across
// seven href="#" links whose handlers must preventDefault) and
// `data-table` (keyed-loop reorder on sort — the corpus's first keyed
// reconciliation probe). `calendar` and `carousel` stay out of this
// frozen-HTML cross-adapter corpus (`jsxFixtures`), for different
// reasons: the calendar grid renders the current month (SSR output is a
// function of the wall clock — non-deterministic snapshot), so its
// cross-adapter SSR is pinned by the deterministic compile conformance in
// `src/__tests__/calendar-cross-adapter.test.ts` (Go/Mojo/Xslate/Hono,
// zero diagnostics — the #1467 predicate -> precomputed-field fix)
// instead. `carousel` *does* join the real-browser **fixture-hydrate**
// corpus as of #1971 — discovered there by directory convention
// (`loadAllSharedFixtures`), not by this list — once the host page grew a
// gated embla importmap + vendor-serving route (`externalImports`) and
// the `drag` interaction step. Its SSR is static, but it carries a
// browser-only embla dependency, so it stays a hydration fixture rather
// than a frozen cross-adapter HTML snapshot. E2E runtime behavior for
// both still lives in `site/ui/e2e/{calendar,carousel}.spec.ts`.
import { fixture as pagination } from './pagination'
import { fixture as dataTable } from './data-table'
// #1694: text-content HTML-escaping (parallel to the #1692 attribute fix).
import { fixture as textEscape } from './text-escape'
// Priority 1: Core reactivity
import { fixture as signalWithFallback } from './signal-with-fallback'
import { fixture as signalSeedAbsentOptionalPropAttr } from './signal-seed-absent-optional-prop-attr'
import { fixture as signalSeedAbsentOptionalPropChild } from './signal-seed-absent-optional-prop-child'
import { fixture as signalSeedPropNullishPropFallback } from './signal-seed-prop-nullish-prop-fallback'
import { fixture as signalSeedPropNullishPropFallbackDestructured } from './signal-seed-prop-nullish-prop-fallback-destructured'
import { fixture as signalSeedRenamedDefaultBesideRawNullish } from './signal-seed-renamed-default-beside-raw-nullish'
import { fixture as memoPropReadBesideSignalNullishSeed } from './memo-prop-read-beside-signal-nullish-seed'
import { fixture as memoPropReadBesideSignalNullishSeedDestructured } from './memo-prop-read-beside-signal-nullish-seed-destructured'
import { fixture as memoPropArithmeticBesideSignalNullishSeed } from './memo-prop-arithmetic-beside-signal-nullish-seed'
import { fixture as memoTemplateLiteralNillableProp } from './memo-template-literal-nillable-prop'
import { fixture as memoTemplateLiteralNillablePropDestructured } from './memo-template-literal-nillable-prop-destructured'
import { fixture as signalSeedDependentDefaultNullishLiteral } from './signal-seed-dependent-default-nullish-literal'
import { fixture as signalSeedDependentDefaultNullishLiteralBody } from './signal-seed-dependent-default-nullish-literal-body'
import { fixture as staticSeedUnresolvedLeftOr } from './static-seed-unresolved-left-or'
import { fixture as signalSeedLocalHelperCall } from './signal-seed-local-helper-call'
import { fixture as signalSeedSameNamedTransform } from './signal-seed-same-named-transform'
import { fixture as signalSeedSameNamedTransformKinds } from './signal-seed-same-named-transform-kinds'
import { fixture as memoSameNamedTransform } from './memo-same-named-transform'
import { fixture as signalSeedSameNamedTransformLoopRow } from './signal-seed-same-named-transform-loop-row'
import { fixture as signalSeedSameNamedFalsyFallback } from './signal-seed-same-named-falsy-fallback'
import { fixture as memoSameNamedPropFallback } from './memo-same-named-prop-fallback'
import { fixture as signalDefaultFromJsx } from './signal-default-from-jsx'
import { fixture as controlledSignal } from './controlled-signal'
import { fixture as createMutationElidedValue } from './create-mutation-elided-value'
import { fixture as signalPropSameName } from './signal-prop-same-name'
import { fixture as signalPropSameNameDerived } from './signal-prop-same-name-derived'
import { fixture as signalPropSameNameViaConst } from './signal-prop-same-name-via-const'
import { fixture as signalPropSameNameViaConstDerived } from './signal-prop-same-name-via-const-derived'
import { fixture as memo } from './memo'
import { fixture as effect } from './effect'
import { fixture as multipleSignals } from './multiple-signals'
// Priority 2: Props and composition
import { fixture as propsStatic } from './props-static'
import { fixture as propsReactive } from './props-reactive'
import { fixture as nestedElements } from './nested-elements'
// Priority 3: Conditionals
import { fixture as ternary } from './ternary'
import { fixture as nestedTernary } from './nested-ternary'
// #2470: nested ternary chain whose OUTER condition is non-reactive (module
// const, not a signal) — the branch the reactive `nestedTernary` above
// doesn't exercise. Hono used to double-wrap the nested ternary in `{…}`
// while it sat in the outer ternary's bare alternate position, breaking the
// emitted .tsx's parse.
import { fixture as nestedTernaryBareBranch } from './nested-ternary-bare-branch'
import { fixture as conditionPositionTernary } from './condition-position-ternary'
import { fixture as topLevelTernary } from './top-level-ternary'
import { fixture as logicalAnd } from './logical-and'
import { fixture as conditionalClass } from './conditional-class'
import { fixture as conditionalClassModulo } from './conditional-class-modulo'
import { fixture as ifStatement } from './if-statement'
// Priority 4: Loops
import { fixture as mapBasic } from './map-basic'
import { fixture as mapWithIndex } from './map-with-index'
import { fixture as filterSimple } from './filter-simple'
import { fixture as filterNestedCallbackPredicate } from './filter-nested-callback-predicate'
import { fixture as filterNestedCallbackPredicateClient } from './filter-nested-callback-predicate-client'
import { fixture as filterTypeofPredicate } from './filter-typeof-predicate'
import { fixture as filterTypeofPredicateClient } from './filter-typeof-predicate-client'
import { fixture as filterNestedFindPredicate } from './filter-nested-find-predicate'
import { fixture as filterNestedFindPredicateClient } from './filter-nested-find-predicate-client'
import { fixture as filterPredicateSignalAlias } from './filter-predicate-signal-alias'
import { fixture as filterPredicateRenamedProp } from './filter-predicate-renamed-prop'
import { fixture as memoFilterPropCapture } from './memo-filter-prop-capture'
import { fixture as memoFilterPropCaptureDestructured } from './memo-filter-prop-capture-destructured'
import { fixture as callbackPropCaptureMethods } from './callback-prop-capture-methods'
import { fixture as filterPredicatePropsMember } from './filter-predicate-props-member'
import { fixture as filterPredicateModulo } from './filter-predicate-modulo'
import { fixture as fillUnsupported } from './fill-unsupported'
import { fixture as fillUnsupportedClient } from './fill-unsupported-client'
import { fixture as componentSpreadRest } from './component-spread-rest'
import { fixture as bodyDestructureConstObject } from './body-destructure-const-object'
import { fixture as bodyDestructureRestProps } from './body-destructure-rest-props'
import { fixture as objectConstMemberRead } from './object-const-member-read'
import { fixture as recordConstIndexText } from './record-const-index-text'
import { fixture as recordConstIndexInheritedKey } from './record-const-index-inherited-key'
import { fixture as recordConstIndexInheritedKeyClient } from './record-const-index-inherited-key-client'
import { fixture as recordConstIndexEarlyReturn } from './record-const-index-early-return'
import { fixture as constObjectSpread } from './const-object-spread'
import { fixture as constObjectSpreadLastWins } from './const-object-spread-last-wins'
import { fixture as literalAttrBeforeSpread } from './literal-attr-before-spread'
import { fixture as attrSpreadKeyOverlap } from './attr-spread-key-overlap'
import { fixture as literalBooleanAttrBeforeSpread } from './literal-boolean-attr-before-spread'
import { fixture as propsObjectBodyRestSpread } from './props-object-body-rest-spread'
import { fixture as componentSpreadPropsThenExplicit } from './component-spread-props-then-explicit'
import { fixture as componentSpreadExplicitThenProps } from './component-spread-explicit-then-props'
import { fixture as componentSpreadPropsInLoopRow } from './component-spread-props-in-loop-row'
import { fixture as componentRestSpreadInLoopRow } from './component-rest-spread-in-loop-row'
import { fixture as componentSpreadPropsInStaticLoopRow } from './component-spread-props-in-static-loop-row'
import { fixture as componentSpreadPropsInStaticLoopRowScalars } from './component-spread-props-in-static-loop-row-scalars'
import { fixture as componentSpreadPropsSubset } from './component-spread-props-subset'
import { fixture as componentChildTemplateLiteralModuleLines } from './component-child-template-literal-module-lines'
import { fixture as componentSpreadPropsRestBag } from './component-spread-props-rest-bag'
import { fixture as componentSpreadExplicitNull } from './component-spread-explicit-null'
import { fixture as componentSpreadExplicitNullPositions } from './component-spread-explicit-null-positions'
import { fixture as componentSpreadExplicitUndefinedProp } from './component-spread-explicit-undefined-prop'
import { fixture as componentPropUndefinedLiteralSpread } from './component-prop-undefined-literal-spread'
import { fixture as componentPropUndefinedLiteralPositions } from './component-prop-undefined-literal-positions'
import { fixture as componentSpreadForwardedAbsent } from './component-spread-forwarded-absent'
import { fixture as componentSpreadForwardedNull } from './component-spread-forwarded-null'
import { fixture as componentSpreadForwardedReversedOrder } from './component-spread-forwarded-reversed-order'
import { fixture as nullishOperandArithmeticMatrix } from './nullish-operand-arithmetic-matrix'
import { fixture as nullishOperandDivisionRemainder } from './nullish-operand-division-remainder'
import { fixture as omittedOptionalNumberArithmetic } from './omitted-optional-number-arithmetic'
import { fixture as omittedOptionalNumberElementAccess } from './omitted-optional-number-element-access'
import { fixture as childForwardedOmittedOptionalNumber } from './child-forwarded-omitted-optional-number'
import { fixture as childForwardedOmittedOptionalNumberRelay } from './child-forwarded-omitted-optional-number-relay'
import { fixture as memoNullishOmittedLiteralUnionProp } from './memo-nullish-omitted-literal-union-prop'
import { fixture as childForwardedDefaultedOptionalProp } from './child-forwarded-defaulted-optional-prop'
import { fixture as omittedOptionalElementAccessOperands } from './omitted-optional-element-access-operands'
import { fixture as omittedOptionalNumberArithmeticDestructured } from './omitted-optional-number-arithmetic-destructured'
import { fixture as optionalNumberArithmeticMatrix } from './optional-number-arithmetic-matrix'
import { fixture as remainderNanOperand } from './remainder-nan-operand'
import { fixture as remainderNegativeOperands } from './remainder-negative-operands'
import { fixture as remainderFractionZeroDivisor } from './remainder-fraction-zero-divisor'
import { fixture as remainderNegativeZero } from './remainder-negative-zero'
import { fixture as numberPropFractionSeedMemo } from './number-prop-fraction-seed-memo'
import { fixture as numberPropIntegralSeedMemo } from './number-prop-integral-seed-memo'
import { fixture as numberPropFractionRemainder } from './number-prop-fraction-remainder'
import { fixture as numberPropFractionDefault } from './number-prop-fraction-default'
import { fixture as numberPropIndex } from './number-prop-index'
import { fixture as numberPropLargeInteger } from './number-prop-large-integer'
import { fixture as numberPropIntegerArgs } from './number-prop-integer-args'
import { fixture as numberRowKeyChildLoop } from './number-row-key-child-loop'
import { fixture as numberSynthRowKey } from './number-synth-row-key'
import { fixture as numberPreambleAlias } from './number-preamble-alias'
import { fixture as numberPropNamedLength } from './number-prop-named-length'
import { fixture as remainderNegativeZeroQuotient } from './remainder-negative-zero-quotient'
import { fixture as computedIndexOwnKey } from './computed-index-own-key'
import { fixture as literalIndexOwnKey } from './literal-index-own-key'
import { fixture as untypedRowsLiteralKeyNestedObject } from './untyped-rows-literal-key-nested-object'
import { fixture as indexKeyCanonicalForm } from './index-key-canonical-form'
import { fixture as indexKeyCanonicalFormCallback } from './index-key-canonical-form-callback'
import { fixture as indexReadPositions } from './index-read-positions'
import { fixture as indexReadMemberChain } from './index-read-member-chain'
import { fixture as relationalPositions } from './relational-positions'
import { fixture as relationalOmittedNumberMemo } from './relational-omitted-number-memo'
// `+` and ToString at every position (#3740, #3824 step 4).
import { fixture as plusTostringPositions } from './plus-tostring-positions'
import { fixture as plusBeyondSafeInteger } from './plus-beyond-safe-integer'
// An omitted optional prop's nil reading in every position (#3750).
import { fixture as nilReadingPositions } from './nil-reading-positions'
import { fixture as omittedOptionalAttrTernaryRelational } from './omitted-optional-attr-ternary-relational'
import { fixture as nilReadingConcreteZero } from './nil-reading-concrete-zero'
import { fixture as nilReadingConcreteZeroRowField } from './nil-reading-concrete-zero-row-field'
import { fixture as plusBooleanBranchOperand } from './plus-boolean-branch-operand'
// Shapes that keep today's output until the runtimes carry `undefined` (#3848).
import { fixture as awaitsUndefinedPlusShapes } from './awaits-undefined-plus-shapes'
import { fixture as styleObjectNilProperty } from './style-object-nil-property'
import { fixture as undefNullArraySearch } from './undef-null-array-search'
import { fixture as undefNullDestructureDefault } from './undef-null-destructure-default'
// The same default over a forwarded `null` / `undefined` / omitted prop,
// hydrated and updated in a real browser (fixture-hydrate, oracle).
import { fixture as destructureDefaultNullHydrate } from './destructure-default-null-hydrate'
// A default reading an earlier binding the client keeps as a local
// (shared array identity, an assignment in an earlier default).
import { fixture as destructureDefaultSharedArray } from './destructure-default-shared-array'
import { fixture as destructureDefaultSharedArrayRenamed } from './destructure-default-shared-array-renamed'
import { fixture as destructureDefaultSharedArrayClient } from './destructure-default-shared-array-client'
import { fixture as destructureDefaultSharedArrayRenamedClient } from './destructure-default-shared-array-renamed-client'
import { fixture as destructureDefaultEarlierAssignment } from './destructure-default-earlier-assignment'
import { fixture as destructureDefaultEarlierAssignmentAlias } from './destructure-default-earlier-assignment-alias'
import { fixture as destructureDefaultEarlierAssignmentClient } from './destructure-default-earlier-assignment-client'
import { fixture as destructureDefaultEarlierAssignmentEvent } from './destructure-default-earlier-assignment-event'
import { fixture as destructureDefaultEarlierAssignmentHelper } from './destructure-default-earlier-assignment-helper'
import { fixture as destructureDefaultEarlierAssignmentLateHelper } from './destructure-default-earlier-assignment-late-helper'
import { fixture as destructureDefaultEarlierAssignmentRewrite } from './destructure-default-earlier-assignment-rewrite'
import { fixture as undefNullJsonStringify } from './undef-null-json-stringify'
import { fixture as undefNullJsonStringifyObjectMember } from './undef-null-json-stringify-object-member'
import { fixture as undefArrayElementSignalSeed } from './undef-array-element-signal-seed'
import { fixture as undefObjectMemberSignalSeed } from './undef-object-member-signal-seed'
import { fixture as undefSentinelShapedSeedData } from './undef-sentinel-shaped-seed-data'
import { fixture as undefSentinelSeedGetterAlias } from './undef-sentinel-seed-getter-alias'
import { fixture as objectEntriesTypedObjectSignal } from './object-entries-typed-object-signal'
import { fixture as nullableMemberSignalSeedDestructured } from './nullable-member-signal-seed-destructured'
import { fixture as undefNullNonDivergingPositions } from './undef-null-non-diverging-positions'
import { fixture as undefNullNumberCoercion } from './undef-null-number-coercion'
import { fixture as undefNullNumberCoercionTyped } from './undef-null-number-coercion-typed'
import { fixture as undefNullOptionalChainResult } from './undef-null-optional-chain-result'
import { fixture as undefNullOptionalMethodArgs } from './undef-null-optional-method-args'
import { fixture as undefNullRelational } from './undef-null-relational'
import { fixture as undefNullRowFieldCoercion } from './undef-null-row-field-coercion'
import { fixture as undefNullSort } from './undef-null-sort'
import { fixture as undefNullStrictEquality } from './undef-null-strict-equality'
import { fixture as undefNullStringCoercion } from './undef-null-string-coercion'
import { fixture as undefNullStringIncludes } from './undef-null-string-includes'
import { fixture as indexReadExactKey } from './index-read-exact-key'
import { fixture as indexReadCapitalisedKeyOnly } from './index-read-capitalised-key-only'
import { fixture as remainderNegativeZeroString } from './remainder-negative-zero-string'
import { fixture as remainderNegativeZeroConcat } from './remainder-negative-zero-concat'
import { fixture as remainderNegativeZeroJson } from './remainder-negative-zero-json'
import { fixture as remainderNegativeZeroJsonPositions } from './remainder-negative-zero-json-positions'
import { fixture as jsonStringifyNumberSpelling } from './json-stringify-number-spelling'
import { fixture as truthinessPositions } from './truthiness-positions'
import { fixture as nullishPositions } from './nullish-positions'
import { fixture as numberLiteralPositions } from './number-literal-positions'
import { fixture as nullishOptionalRowField } from './nullish-optional-row-field'
import { fixture as nullishMixedTypeZeroFallback } from './nullish-mixed-type-zero-fallback'
import { fixture as logicalValueChains } from './logical-value-chains'
import { fixture as nullishValueChains } from './nullish-value-chains'
import { fixture as lazyFallbackNameCollision } from './lazy-fallback-name-collision'
import { fixture as jsonStringifyComparedStringProp } from './json-stringify-compared-string-prop'
import { fixture as numberDivisionZeroDivisor } from './number-division-zero-divisor'
import { fixture as memoDivisionZeroDivisor } from './memo-division-zero-divisor'
import { fixture as nonFinitePropHydrationPayload } from './non-finite-prop-hydration-payload'
import { fixture as nonFinitePropFragmentScopePayload } from './non-finite-prop-fragment-scope-payload'
import { fixture as nonFiniteArrayPropHydrationPayload } from './non-finite-array-prop-hydration-payload'
import { fixture as nonFiniteObjectMemberPropHydrationPayload } from './non-finite-object-member-prop-hydration-payload'
import { fixture as objectPropMemberNonFiniteText } from './object-prop-member-non-finite-text'
import { fixture as memoNumberOutputPositions } from './memo-number-output-positions'
import { fixture as memoNumberOutputPositionsDestructured } from './memo-number-output-positions-destructured'
import { fixture as unionPropZeroFallbackSignalSeed } from './union-prop-zero-fallback-signal-seed'
import { fixture as unionPropZeroFallbackSignalSeedDestructured } from './union-prop-zero-fallback-signal-seed-destructured'
import { fixture as storedBooleanValueOutputs } from './stored-boolean-value-outputs'
import { fixture as storedBooleanValueOutputsDestructured } from './stored-boolean-value-outputs-destructured'
import { fixture as loopRowUnionMemberAttr } from './loop-row-union-member-attr'
import { fixture as loopRowUnionMemberAttrDestructured } from './loop-row-union-member-attr-destructured'
import { fixture as objectPropMemberBooleanTextChild } from './object-prop-member-boolean-text-child'
import { fixture as nullishBooleanOutputPositions } from './nullish-boolean-output-positions'
import { fixture as nullishBooleanOutputPositionsDestructured } from './nullish-boolean-output-positions-destructured'
import { fixture as booleanTextChild } from './boolean-text-child'
import { fixture as booleanTextChildDestructured } from './boolean-text-child-destructured'
import { fixture as booleanValuePositions } from './boolean-value-positions'
import { fixture as booleanValuePositionsDestructured } from './boolean-value-positions-destructured'
import { fixture as logicalComparisonOutputPositions } from './logical-comparison-output-positions'
import { fixture as logicalComparisonOutputPositionsDestructured } from './logical-comparison-output-positions-destructured'
import { fixture as logicalMixedLeftOutput } from './logical-mixed-left-output'
import { fixture as logicalMixedLeftOutputDestructured } from './logical-mixed-left-output-destructured'
import { fixture as logicalMixedLeftNullish } from './logical-mixed-left-nullish'
import { fixture as logicalMixedLeftNullishDestructured } from './logical-mixed-left-nullish-destructured'
import { fixture as nullishConcreteFieldPositions } from './nullish-concrete-field-positions'
import { fixture as nullishConcreteFieldPositionsDestructured } from './nullish-concrete-field-positions-destructured'
import { fixture as logicalAndAbsentOptionalAttr } from './logical-and-absent-optional-attr'
import { fixture as logicalAndAbsentOptionalAttrDestructured } from './logical-and-absent-optional-attr-destructured'
import { fixture as jsonStringifyBooleanLiteral } from './json-stringify-boolean-literal'
import { fixture as jsonStringifyBooleanLiteralDestructured } from './json-stringify-boolean-literal-destructured'
import { fixture as unaryMinusCompoundOperand } from './unary-minus-compound-operand'
import { fixture as unaryPlusCompoundOperand } from './unary-plus-compound-operand'
import { fixture as omittedOptionalNumberNegation } from './omitted-optional-number-negation'
import { fixture as omittedOptionalNullableNumberArithmetic } from './omitted-optional-nullable-number-arithmetic'
import { fixture as omittedOptionalNullableNumberRelational } from './omitted-optional-nullable-number-relational'
import { fixture as omittedOptionalNumberRelational } from './omitted-optional-number-relational'
import { fixture as omittedOptionalNumberUnaryPlus } from './omitted-optional-number-unary-plus'
import { fixture as omittedOptionalNullableNumberUnaryPlus } from './omitted-optional-nullable-number-unary-plus'
import { fixture as omittedOptionalStringRelational } from './omitted-optional-string-relational'
import { fixture as omittedOptionalNullableStringRelational } from './omitted-optional-nullable-string-relational'
import { fixture as omittedOptionalNullableNumberArithmeticDestructured } from './omitted-optional-nullable-number-arithmetic-destructured'
import { fixture as nullableNumberArithmeticDestructured } from './nullable-number-arithmetic-destructured'
import { fixture as callbackIndexParam } from './callback-index-param'
import { fixture as callbackIndexParamClient } from './callback-index-param-client'
import { fixture as callbackNestedIndexParam } from './callback-nested-index-param'
import { fixture as filterIndexParamLoop } from './filter-index-param-loop'
import { fixture as filterIndexParamLoopClient } from './filter-index-param-loop-client'
import { fixture as sortOpaqueComparator } from './sort-opaque-comparator'
import { fixture as sortOpaqueComparatorClient } from './sort-opaque-comparator-client'
import { fixture as mapOpaqueProjection } from './map-opaque-projection'
import { fixture as mapOpaqueProjectionClient } from './map-opaque-projection-client'
import { fixture as reduceNonliteralSeed } from './reduce-nonliteral-seed'
import { fixture as reduceNonliteralSeedClient } from './reduce-nonliteral-seed-client'
import { fixture as filterOpaquePredicate } from './filter-opaque-predicate'
import { fixture as filterOpaquePredicateClient } from './filter-opaque-predicate-client'
import { fixture as filterNativeNestedIndex } from './filter-native-nested-index'
import { fixture as filterNativeNestedIndexClient } from './filter-native-nested-index-client'
import { fixture as filterArrayMethodPredicate } from './filter-array-method-predicate'
import { fixture as filterArrayMethodPredicateClient } from './filter-array-method-predicate-client'
import { fixture as findTypeofPredicate } from './find-typeof-predicate'
import { fixture as findTypeofPredicateClient } from './find-typeof-predicate-client'
import { fixture as someTypeofPredicate } from './some-typeof-predicate'
import { fixture as someTypeofPredicateClient } from './some-typeof-predicate-client'
import { fixture as everyTypeofPredicate } from './every-typeof-predicate'
import { fixture as everyTypeofPredicateClient } from './every-typeof-predicate-client'
import { fixture as reduceTypeofBody } from './reduce-typeof-body'
import { fixture as reduceTypeofBodyClient } from './reduce-typeof-body-client'
import { fixture as reduceRightTypeofBody } from './reduce-right-typeof-body'
import { fixture as reduceRightTypeofBodyClient } from './reduce-right-typeof-body-client'
import { fixture as flatMapTypeofProjection } from './flatmap-typeof-projection'
import { fixture as flatMapTypeofProjectionClient } from './flatmap-typeof-projection-client'
import { fixture as flatMapExpressionBody } from './flatmap-expression-body'
import { fixture as mapIfChainBody } from './map-if-chain-body'
import { fixture as mapSwitchFallthroughBody } from './map-switch-fallthrough-body'
import { fixture as mapPreambleBranchBody } from './map-preamble-branch-body'
import { fixture as mapArrayBuilderBody } from './map-array-builder-body'
import { fixture as mapArrayBuilderComponentChildren } from './map-array-builder-component-children'
import { fixture as mapArrayBuilderBodyClient } from './map-array-builder-body-client'
import { fixture as mapArrayBuilderEscaping } from './map-array-builder-escaping'
import { fixture as sortSimple } from './sort-simple'
import { fixture as filterSortChain } from './filter-sort-chain'
import { fixture as mapNested } from './map-nested'
import { fixture as mapDynamicClass } from './map-dynamic-class'
// Lazy row graph (spec/slot-unification.md §9) — eligible attr, eligible
// outer TEXT (§9.5 lifted), and refused
import { fixture as lazyRowOuterClass } from './lazy-row-outer-class'
import { fixture as lazyRowOuterText } from './lazy-row-outer-text'
import { fixture as lazyRowIneligibleFallback } from './lazy-row-ineligible-fallback'
import { fixture as siblingMaps } from './sibling-maps'
import { fixture as fragmentLoopChildren } from './fragment-loop-children'
// Priority 5: Elements and attributes
import { fixture as voidElements } from './void-elements'
import { fixture as dynamicAttributes } from './dynamic-attributes'
import { fixture as dataOnAttrDynamicValue } from './data-on-attr-dynamic-value'
import { fixture as dataOnAttrValueShapes } from './data-on-attr-value-shapes'
import { fixture as dataUrlAttrDynamicValue } from './data-url-attr-dynamic-value'
import { fixture as dataUrlAttrValueShapes } from './data-url-attr-value-shapes'
import { fixture as classVsClassname } from './class-vs-classname'
import { fixture as styleAttribute } from './style-attribute'
import { fixture as styleObjectStatic } from './style-object-static'
import { fixture as styleObjectDynamic } from './style-object-dynamic'
import { fixture as styleObjectNumeric } from './style-object-numeric'
import { fixture as styleObjectNumericSpread } from './style-object-numeric-spread'
// Priority 6: Advanced patterns
import { fixture as fragment } from './fragment'
import { fixture as fragmentConditional } from './fragment-conditional'
import { fixture as loopItemConditional } from './loop-item-conditional'
import { fixture as clientOnly } from './client-only'
import { fixture as clientOnlyLoop } from './client-only-loop'
import { fixture as clientOnlyLoopWithSiblingCond } from './client-only-loop-with-sibling-cond'
import { fixture as eventHandlers } from './event-handlers'
import { fixture as eventDelegationContainerHandler } from './event-delegation-container-handler'
import { fixture as defaultProps } from './default-props'
import { fixture as untypedPropsReads } from './untyped-props-reads'
import { fixture as bareTextOptionalScalar } from './bare-text-optional-scalar'
import { fixture as signalNamedLikeProp } from './signal-named-like-prop'
import { fixture as signalNamedLikeRenamedProp } from './signal-named-like-renamed-prop'
import { fixture as signalNamedLikeNumberProp } from './signal-named-like-number-prop'
import { fixture as signalNamedLikePropPositions } from './signal-named-like-prop-positions'
import { fixture as signalNamedLikePropCaseFold } from './signal-named-like-prop-case-fold'
import { fixture as signalFromSameNamedPropRawRead } from './signal-from-same-named-prop-raw-read'
import { fixture as signalFromSameNamedPropRawReadKinds } from './signal-from-same-named-prop-raw-read-kinds'
import { fixture as signalFromSameNamedPropRawReadPositions } from './signal-from-same-named-prop-raw-read-positions'
import { fixture as signalSeedNumberPropViaConstNullish } from './signal-seed-number-prop-via-const-nullish'
import { fixture as signalFromSameNamedPropRawReadUntyped } from './signal-from-same-named-prop-raw-read-untyped'
import { fixture as signalFromSameNamedPropRawReadElementAccess } from './signal-from-same-named-prop-raw-read-element-access'
import { fixture as signalFromSameNamedPropRawReadElementAccessUntyped } from './signal-from-same-named-prop-raw-read-element-access-untyped'
import { fixture as propsTemplateLiteralKeyRead } from './props-template-literal-key-read'
import { fixture as propsObjectNonPropsName } from './props-object-non-props-name'
import { fixture as propsObjectNonPropsNameSpread } from './props-object-non-props-name-spread'
import { fixture as propsObjectNonPropsNameOperandTyping } from './props-object-non-props-name-operand-typing'
import { fixture as propsObjectNonPropsNameRowBindingProps } from './props-object-non-props-name-row-binding-props'
import { fixture as memoNamedLikeProp } from './memo-named-like-prop'
import { fixture as namespaceImportPrimitive } from './namespace-import-primitive'
import { fixture as namespaceImportPrimitiveNamedEscape } from './namespace-import-primitive-named-escape'
import { fixture as nullishCoalescingText } from './nullish-coalescing-text'
import { fixture as nullishCoalescingDestructured } from './nullish-coalescing-destructured'
import { fixture as nullishCoalescingJsx } from './nullish-coalescing-jsx'
import { fixture as nullishCoalescingConditionOperand } from './nullish-coalescing-condition-operand'
import { fixture as optionalChainObjectCondition } from './optional-chain-object-condition'
import { fixture as optionalChainComputedCondition } from './optional-chain-computed-condition'
import { fixture as optionalChainPunctuationCondition } from './optional-chain-punctuation-condition'
import { fixture as optionalChainNumericKeyCondition } from './optional-chain-numeric-key-condition'
import { fixture as optionalComputedFilterPredicate } from './optional-computed-filter-predicate'
import { fixture as optionalComputedFilterPresence } from './optional-computed-filter-presence'
import { fixture as optionalNestedObjectSignalSeed } from './optional-nested-object-signal-seed'
import { fixture as signalPropSeedLogicalFallback } from './signal-prop-seed-logical-fallback'
import { fixture as signalComputedPropSeed } from './signal-computed-prop-seed'
import { fixture as signalComputedPropSeedAbsent } from './signal-computed-prop-seed-absent'
import { fixture as signalComputedCallSeed } from './signal-computed-call-seed'
import { fixture as signalComputedCallSeedDestructured } from './signal-computed-call-seed-destructured'
import { fixture as signalComputedSeedForwardedFraction } from './signal-computed-seed-forwarded-fraction'
import { fixture as signalComputedSeedSiblingFallbacks } from './signal-computed-seed-sibling-fallbacks'
import { fixture as signalComputedSeedSiblingFallbacksDestructured } from './signal-computed-seed-sibling-fallbacks-destructured'
import { fixture as signalComputedSeedDefaultedAlias } from './signal-computed-seed-defaulted-alias'
import { fixture as signalComputedPropSeedConsumers } from './signal-computed-prop-seed-consumers'
import { fixture as signalLiteralPropNameCollision } from './signal-literal-prop-name-collision'
import { fixture as signalLiteralPropScalarCollision } from './signal-literal-prop-scalar-collision'
import { fixture as signalLiteralPropObjectCollision } from './signal-literal-prop-object-collision'
import { fixture as signalLiteralPropFractionalCollision } from './signal-literal-prop-fractional-collision'
import { fixture as optionalChainLengthCondition } from './optional-chain-length-condition'
import { fixture as optionalChainLengthText } from './optional-chain-length-text'
import { fixture as optionalChainLengthBareText } from './optional-chain-length-bare-text'
import { fixture as optionalChainLengthPresenceMatrix } from './optional-chain-length-presence-matrix'
import { fixture as optionalChainLengthStringReceiver } from './optional-chain-length-string-receiver'
import { fixture as optionalChainLengthComposedReceiver } from './optional-chain-length-composed-receiver'
import { fixture as nullishCoalesceEmptyArray } from './nullish-coalesce-empty-array'
import { fixture as nullishCoalesceArrayMatrix } from './nullish-coalesce-array-matrix'
// A memo read in a loop row whose binding shadows the memo's dependency (#3352).
import { fixture as memoDependencyLoopShadow } from './memo-dependency-loop-shadow'
// An object-literal signal seed of a nullable-union-typed or untyped signal (#3353).
import { fixture as objectLiteralSignalSeedNullable } from './object-literal-signal-seed-nullable'
import { fixture as logicalOrJsx } from './logical-or-jsx'
import { fixture as branchSelfClosing } from './branch-self-closing'
import { fixture as branchMap } from './branch-map'
import { fixture as branchLocalFilterJoin } from './branch-local-filter-join'
import { fixture as returnLogicalAnd } from './return-logical-and'
import { fixture as returnLogicalOr } from './return-logical-or'
import { fixture as returnNullishCoalescing } from './return-nullish-coalescing'
import { fixture as returnMap } from './return-map'
// Priority 7: Multi-file composition
import { fixture as childComponent } from './child-component'
import { fixture as componentPropOrUndefined } from './component-prop-or-undefined'
import { fixture as multiComponentModule } from './multi-component-module'
import { fixture as restSpreadChildAttrs } from './rest-spread-child-attrs'
import { fixture as componentWithJsxChildren } from './component-with-jsx-children'
// #2158: Counter + a children-forwarding Button child — the render-stage
// contract's anchor fixture (see `../src/render.contract.ts`), rendered
// through every adapter's real backend and also joining this HTML
// conformance corpus like any other multi-file fixture.
import { fixture as counterButtons } from './counter-buttons'
import { fixture as nativeSelectSpreadChildren } from './native-select-spread-children'
import { fixture as multipleInstances } from './multiple-instances'
import { fixture as staticArrayChildren } from './static-array-children'
import { fixture as staticArrayOfObjectsElementBody } from './static-array-of-objects-element-body'
import { fixture as staticArrayFromProps } from './static-array-from-props'
import { fixture as staticArrayFromPropsClient } from './static-array-from-props-client'
import { fixture as staticArrayFromPropsPrecomputed } from './static-array-from-props-precomputed'
import { fixture as staticArrayFromPropsWithComponent } from './static-array-from-props-with-component'
import { fixture as staticArrayFromPropsWithComponentClient } from './static-array-from-props-with-component-client'
import { fixture as staticArrayFromPropsWithComponentPrecomputed } from './static-array-from-props-with-component-precomputed'
// #3044 pullfrog review (PR #3048): the destructured-object-prop twin of
// staticArrayFromPropsWithComponentPrecomputed above, one destructure hop
// deeper — the shape #3048 newly classifies isPropDerivedArray, combined
// with a child-component loop body (the part that actually drives Go SSR
// codegen for isPropDerived).
import { fixture as nestedPropObjectArrayWithComponent } from './nested-prop-object-array-with-component'
// Priority 8: CSR conformance
import { fixture as booleanDynamicAttr } from './boolean-dynamic-attr'
import { fixture as childComponentInit } from './child-component-init'
import { fixture as reservedWordChildSignal } from './reserved-word-child-signal'
import { fixture as aliasedImportChildComponent } from './aliased-import-child-component'
import { fixture as aliasedImportChildComponentLoop } from './aliased-import-child-component-loop'
import { fixture as childComponentRefProp } from './child-component-ref-prop'
import { fixture as componentRowLoopPreambleHandler } from './component-row-loop-preamble-handler'
import { fixture as childComponentRootScopePrefix } from './child-component-root-scope-prefix'
import { fixture as reactivePropBinding } from './reactive-prop-binding'
import { fixture as localRecordUnionIndex } from './local-record-union-index'
import { fixture as recordIndexLookup } from './record-index-lookup'
import { fixture as recordIndexLookupViaChildProp } from './record-index-lookup-via-child-prop'
// Priority 9: Provider / Async (IR-kind coverage, #1252 Phase 0)
import { fixture as contextProvider } from './context-provider'
// #2087: Provider value member falling back to an empty object literal via
// `?? {}` — the exact chart `ChartConfigContext.Provider` shape.
import { fixture as contextProviderNullishObjectFallback } from './context-provider-nullish-object-fallback'
// A consumer passed as `children` to a component that provides the context.
import { fixture as contextProviderComponentChildren } from './context-provider-component-children'
import { fixture as asyncBoundary } from './async-boundary'
import { fixture as regionBoundary } from './region-boundary'
import { fixture as regionAsChild } from './region-as-child'
import { fixture as searchParamsFixture } from './search-params'
import { fixture as searchParamsDerivedMemo } from './search-params-derived-memo'
import { fixture as searchParamsDerivedMemoBare } from './search-params-derived-memo-bare'
import { fixture as searchParamsDerivedFilter } from './search-params-derived-filter'
// Priority 10: Compiler stress catalog (#1244)
import { fixture as style3Signals } from './style-3-signals'
import { fixture as jsxSpreadReactive } from './jsx-spread-reactive'
import { fixture as jsxSpreadMultiple } from './jsx-spread-multiple'
import { fixture as jsxSpreadStaticAndSpread } from './jsx-spread-static-and-spread'
import { fixture as jsxSpreadRestProp } from './jsx-spread-rest-prop'
import { fixture as spreadOpenBagAttrNames } from './spread-open-bag-attr-names'
import { fixture as spreadOpenBagHonoRenamedKeys } from './spread-open-bag-hono-renamed-keys'
import { fixture as spreadClosedRestAttrNames } from './spread-closed-rest-attr-names'
import { fixture as spreadClosedRestAttrNamesOverlap } from './spread-closed-rest-attr-names-overlap'
import { fixture as spreadOpenBagLiteralAliasBefore } from './spread-open-bag-literal-alias-before'
import { fixture as spreadClosedRestLiteralAliasAfter } from './spread-closed-rest-literal-alias-after'
import { fixture as spreadOpenBagLiteralAliasAfter } from './spread-open-bag-literal-alias-after'
import { fixture as spreadOpenBagLiteralOtherSpellingAfter } from './spread-open-bag-literal-other-spelling-after'
import { fixture as spreadOpenPropsObjectLiteralAliasAfter } from './spread-open-props-object-literal-alias-after'
import { fixture as spreadOpenBagBooleanValues } from './spread-open-bag-boolean-values'
import { fixture as spreadClosedRestBooleanValues } from './spread-closed-rest-boolean-values'
import { fixture as spreadOpenBagLiteralRenamedElsewhere } from './spread-open-bag-literal-renamed-elsewhere'
import { fixture as spreadOpenBagLiteralCaseAlias } from './spread-open-bag-literal-case-alias'
import { fixture as spreadClosedRestLiteralCaseAlias } from './spread-closed-rest-literal-case-alias'
import { fixture as spreadClosedRestNonAsciiKey } from './spread-closed-rest-non-ascii-key'
import { fixture as spreadClosedRestSvgCaseKeys } from './spread-closed-rest-svg-case-keys'
import { fixture as spreadClosedRestBooleanCaseKeys } from './spread-closed-rest-boolean-case-keys'
import { fixture as spreadClosedRestObjectMemberKeys } from './spread-closed-rest-object-member-keys'
import { fixture as spreadClosedRestBothCasesLaterWrite } from './spread-closed-rest-both-cases-later-write'
import { fixture as spreadClosedRestClientLiteralAfter } from './spread-closed-rest-client-literal-after'
import { fixture as spreadClosedRestRepeated } from './spread-closed-rest-repeated'
import { fixture as spreadClosedRestRepeatedOmitted } from './spread-closed-rest-repeated-omitted'
import { fixture as spreadClosedRestRepeatedPresent } from './spread-closed-rest-repeated-present'
import { fixture as spreadRecordPropBag } from './spread-record-prop-bag'
import { fixture as spreadBagUnsafeAttrNames } from './spread-bag-unsafe-attr-names'
import { fixture as spreadRecordPropBagBooleanValue } from './spread-record-prop-bag-boolean-value'
import { fixture as spreadOpenObjectPropBag } from './spread-open-object-prop-bag'
import { fixture as spreadBodyRestRepeatedOmitted } from './spread-body-rest-repeated-omitted'
import { fixture as spreadClosedRestRepeatedAfterBag } from './spread-closed-rest-repeated-after-bag'
import { fixture as spreadClosedRestRepeatedLast } from './spread-closed-rest-repeated-last'
import { fixture as spreadClosedRestRepeatedBoth } from './spread-closed-rest-repeated-both'
import { fixture as spreadClosedRestThenBagRenamedKey } from './spread-closed-rest-then-bag-renamed-key'
import { fixture as spreadClosedRestRepeatedAttrSpelledBagKey } from './spread-closed-rest-repeated-attr-spelled-bag-key'
import { fixture as spreadClosedRestRepeatedAroundBag } from './spread-closed-rest-repeated-around-bag'
import { fixture as spreadOptionalBagLiteralBefore } from './spread-optional-bag-literal-before'
import { fixture as restSpreadRootHydrationProps } from './rest-spread-root-hydration-props'
import { fixture as propsObjectSpreadChildHydrationProps } from './props-object-spread-child-hydration-props'
import { fixture as restSpreadChildOverrideHydrationProps } from './rest-spread-child-override-hydration-props'
import { fixture as objectSpreadBranchChild } from './object-spread-branch-child'
import { fixture as objectSpreadLoopRowChild } from './object-spread-loop-row-child'
import { fixture as objectSpreadPropChild } from './object-spread-prop-child'
import { fixture as restAliasSpreadChild } from './rest-alias-spread-child'
import { fixture as openRestSpreadChildOmitsKeys } from './open-rest-spread-child-omits-keys'
import { fixture as openBodyRestSpreadChildOmitsKeys } from './open-body-rest-spread-child-omits-keys'
import { fixture as openRestSpreadChild } from './open-rest-spread-child'
import { fixture as openBodyRestSpreadElement } from './open-body-rest-spread-element'
import { fixture as elementSpreadPropsLoopRowLive } from './element-spread-props-loop-row-live'
import { fixture as openRestSpreadChildChildren } from './open-rest-spread-child-children'
import { fixture as propsObjectSpreadChildChildren } from './props-object-spread-child-children'
import { fixture as arrayTextChild } from './array-text-child'
import { fixture as arrayTextChildShapes } from './array-text-child-shapes'
import { fixture as arrayTextChildConst } from './array-text-child-const'
import { fixture as arrayTextChildLoopRow } from './array-text-child-loop-row'
import { fixture as arrayTextChildState } from './array-text-child-state'
import { fixture as arrayTextChildComponent } from './array-text-child-component'
import { fixture as arrayTextChildMarkupItem } from './array-text-child-markup-item'
import { fixture as arrayTextChildInherited } from './array-text-child-inherited'
import { fixture as arrayTextChildUnresolvedType } from './array-text-child-unresolved-type'
import { fixture as arrayTextChildAssertedType } from './array-text-child-asserted-type'
import { fixture as arrayTextChildChildrenItem } from './array-text-child-children-item'
import { fixture as stringTypedChildrenProp } from './string-typed-children-prop'
import { fixture as arrayConstCallbackItem } from './array-const-callback-item'
import { fixture as arrayConstPropMethodItem } from './array-const-prop-method-item'
import { fixture as stringLiteralPhpTag } from './string-literal-php-tag'
import { fixture as arrayTextChildTemplateLiteralItem } from './array-text-child-template-literal-item'
import { fixture as rawTextArrayMarkupItem } from './raw-text-array-markup-item'
import { fixture as arrayTextChildMappedElement } from './array-text-child-mapped-element'
import { fixture as arrayTextChildObjectItem } from './array-text-child-object-item'
import { fixture as componentConstFilterRead } from './component-const-filter-read'
import { fixture as componentConstFilterReadClient } from './component-const-filter-read-client'
import { fixture as arrayTextChildUntyped } from './array-text-child-untyped'
import { fixture as arrayTypedChildrenProp } from './array-typed-children-prop'
import { fixture as rawTextArrayChild } from './raw-text-array-child'
import { fixture as childrenElementReadIntoState } from './children-element-read-into-state'
import { fixture as childrenAbsentReadIntoState } from './children-absent-read-into-state'
import { fixture as childrenMarkupNullishSeed } from './children-markup-nullish-seed'
import { fixture as childrenMarkupNullishMemo } from './children-markup-nullish-memo'
import { fixture as childrenMarkupNullishSeedBindings } from './children-markup-nullish-seed-bindings'
import { fixture as childrenParamDefaultNullishSeed } from './children-param-default-nullish-seed'
import { fixture as childrenBodyDefaultNullishSeed } from './children-body-default-nullish-seed'
import { fixture as childrenAbsentForwarded } from './children-absent-forwarded'
import { fixture as childrenAttributeText } from './children-attribute-text'
import { fixture as nullishSeedOverUnknownProp } from './nullish-seed-over-unknown-prop'
import { fixture as childrenDynamicReadIntoState } from './children-dynamic-read-into-state'
import { fixture as childrenTextReadIntoState } from './children-text-read-into-state'
import { fixture as receivedMarkupInAttribute } from './received-markup-in-attribute'
import { fixture as receivedMarkupInAttributeShapes } from './received-markup-in-attribute-shapes'
import { fixture as receivedMarkupInAttributeSpread } from './received-markup-in-attribute-spread'
import { fixture as childrenTextInAttribute } from './children-text-in-attribute'
import { fixture as childrenTextInAttributeTemplateLiteral } from './children-text-in-attribute-template-literal'
import { fixture as childrenForwardedIntoChildPropSeed } from './children-forwarded-into-child-prop-seed'
import { fixture as childrenForwardedIntoChildPropSeedForms } from './children-forwarded-into-child-prop-seed-forms'
import { fixture as childrenForwardedIntoChildPropDelivered } from './children-forwarded-into-child-prop-delivered'
import { fixture as childrenForwardedIntoChildPropPlain } from './children-forwarded-into-child-prop-plain'
import { fixture as loopRowRootComponent } from './loop-row-root-component'
import { fixture as loopRowRootComponentBranches } from './loop-row-root-component-branches'
import { fixture as loopRowTransparentRoot } from './loop-row-transparent-root'
import { fixture as loopRowRootEmptyLead } from './loop-row-root-empty-lead'
import { fixture as loopRowConstantProps } from './loop-row-constant-props'
import { fixture as childrenReadIntoStateForms } from './children-read-into-state-forms'
import { fixture as childrenReadIntoStateDelivered } from './children-read-into-state-delivered'
import { fixture as childrenReadIntoStateShadowTransform } from './children-read-into-state-shadow-transform'
import { fixture as jsxPropLoopRowElementDynamic } from './jsx-prop-loop-row-element-dynamic'
import { fixture as jsxPropLoopRowComponentDynamic } from './jsx-prop-loop-row-component-dynamic'
import { fixture as jsxPropLoopRowSpreadRequired } from './jsx-prop-loop-row-spread-required'
import { fixture as jsxPropLoopRowElementSpreadOptional } from './jsx-prop-loop-row-element-spread-optional'
import { fixture as jsxPropLoopRowComponentSpreadOptional } from './jsx-prop-loop-row-component-spread-optional'
import { fixture as filterPredicateOnPrefixedProp } from './filter-predicate-on-prefixed-prop'
import { fixture as filterPredicateRenamedDestructuredProp } from './filter-predicate-renamed-destructured-prop'
import { fixture as filterPredicateBlockShadowedProp } from './filter-predicate-block-shadowed-prop'
import { fixture as jsxSpreadPropsObject } from './jsx-spread-props-object'
import { fixture as taggedTemplateClassname } from './tagged-template-classname'
import { fixture as memberExpressionTag } from './member-expression-tag'
import { fixture as arrowComponent } from './arrow-component'
import { fixture as derivedStringConstSiblingComponent } from './derived-string-const-sibling-component'
import { fixture as derivedStringConstChildFiles } from './derived-string-const-child-files'
import { fixture as csrConstLiteralMethodCall } from './csr-const-literal-method-call'
import { fixture as csrConstLiteralMethodCallShadow } from './csr-const-literal-method-call-shadow'
import { fixture as searchParamsDerivedConst } from './search-params-derived-const'
import { fixture as childrenListForwarded } from './children-list-forwarded'
import { fixture as childrenJsxExpression } from './children-jsx-expression'
import { fixture as fragmentWrappedChildrenJsxExpression } from './fragment-wrapped-children-jsx-expression'
import { fixture as restDestructureObjectInMap } from './rest-destructure-object-in-map'
import { fixture as restDestructureObjectSpreadInMap } from './rest-destructure-object-spread-in-map'
import { fixture as restDestructureArrayInMap } from './rest-destructure-array-in-map'
import { fixture as restDestructureNestedInMap } from './rest-destructure-nested-in-map'
// #2087: fixed-binding (no-rest) destructure shapes admitted by
// `isLowerableLoopDestructure`'s `segments`-based gate — array-index
// (tuple) and nested-object-path destructure. All seven template adapters
// (Go/Mojo/Xslate/Twig/Jinja/ERB/Rust) lower these via their
// `segments`-based accessor emitters; Hono/CSR lowered them all along.
import { fixture as destructureArrayIndexInMap } from './destructure-array-index-in-map'
import { fixture as destructureLengthInMap } from './destructure-length-in-map'
import { fixture as destructureLengthBindingShapes } from './destructure-length-binding-shapes'
import { fixture as destructureLengthUntypedPrimitiveRow } from './destructure-length-untyped-primitive-row'
import { fixture as destructureLengthUntypedRow } from './destructure-length-untyped-row'
import { fixture as destructureLengthStringCharacter } from './destructure-length-string-character'
import { fixture as objectValuesDestructuredRow } from './object-values-destructured-row'
import { fixture as objectValuesNamedRow } from './object-values-named-row'
import { fixture as objectKeysSecondParam } from './object-keys-second-param'
import { fixture as destructureLengthComponentRow } from './destructure-length-component-row'
import { fixture as destructureLengthObjectRow } from './destructure-length-object-row'
import { fixture as destructureLengthRowSources } from './destructure-length-row-sources'
import { fixture as destructureNestedObjectInMap } from './destructure-nested-object-in-map'
// Priority 11: JS Array / String method lowering (#1448 Tier A).
// One fixture per method — every adapter starts pinned with BF101 in
// its own `expectedDiagnostics`, and each method PR removes its row
// once the lowering lands. Hono / CSR pass these out of the box
// (they evaluate JS at runtime), so the pinning only applies to the
// template-language adapters (Mojo, Go).
import { fixture as arrayIncludes } from './methods/array-includes'
import { fixture as arrayIndexOf } from './methods/array-indexOf'
import { fixture as arrayLastIndexOf } from './methods/array-lastIndexOf'
import { fixture as arrayAt } from './methods/array-at'
import { fixture as arrayConcat } from './methods/array-concat'
import { fixture as arraySlice } from './methods/array-slice'
// #1448 full-arity — zero-arg default forms.
import { fixture as arraySliceCopy } from './methods/array-slice-copy'
import { fixture as arrayJoinDefault } from './methods/array-join-default'
import { fixture as arrayAtDefault } from './methods/array-at-default'
import { fixture as arrayConcatCopy } from './methods/array-concat-copy'
import { fixture as arrayReverse } from './methods/array-reverse'
import { fixture as arrayToReversed } from './methods/array-toReversed'
// #1448 Tier C — .flat(depth?).
import { fixture as arrayFlat } from './methods/array-flat'
import { fixture as arrayFlatDepth } from './methods/array-flat-depth'
import { fixture as arrayFlatInfinity } from './methods/array-flat-infinity'
import { fixture as arrayFlatMapField } from './methods/array-flatmap-field'
import { fixture as arrayMapValueTemplate } from './methods/array-map-value-template'
import { fixture as arrayMapValueField } from './methods/array-map-value-field'
import { fixture as arrayMapFunctionReference } from './methods/array-map-function-reference'
import { fixture as arrayFlatMapSelf } from './methods/array-flatmap-self'
import { fixture as arrayFlatMapTuple } from './methods/array-flatmap-tuple'
// #2094 — dynamic `.flat(depth)` + evaluator nested-callback widening
// (`.map`/`.filter`/`.join` inside a flatMap projection or filter
// predicate) + the 2-arg `flatMap(fn, thisArg)` pin. All six runtime
// evaluators implement the widened surface (Go is the reference; parity
// is pinned by the `flat_dynamic` helper vectors and the #2094 eval
// vectors), so these run on every adapter.
import { fixture as arrayFlatDynamicDepth } from './methods/array-flat-dynamic-depth'
import { fixture as arrayFlatMapNestedMap } from './methods/array-flatmap-nested-map'
import { fixture as arrayFlatMapNestedFilterJoin } from './methods/array-flatmap-nested-filter-join'
import { fixture as arrayFlatMapThisArg } from './methods/array-flatmap-thisarg'
import { fixture as stringToLowerCase } from './methods/string-toLowerCase'
import { fixture as stringToUpperCase } from './methods/string-toUpperCase'
import { fixture as stringTrim } from './methods/string-trim'
import { fixture as stringIncludes } from './methods/string-includes'
// #1448 Tier B — String methods.
import { fixture as stringSplit } from './methods/string-split'
import { fixture as stringSplitLimit } from './methods/string-split-limit'
import { fixture as stringStartsWith } from './methods/string-startsWith'
import { fixture as stringStartsWithPosition } from './methods/string-startsWith-position'
import { fixture as stringEndsWith } from './methods/string-endsWith'
import { fixture as stringEndsWithPosition } from './methods/string-endsWith-position'
import { fixture as stringReplace } from './methods/string-replace'
import { fixture as stringRepeat } from './methods/string-repeat'
import { fixture as stringPadStart } from './methods/string-padStart'
import { fixture as stringPadEnd } from './methods/string-padEnd'
// #1448 catalog parity: array methods rendered positively by
// Hono / CSR (runtime JS) and at least one SSR adapter — pinning
// the canonical surface so a regression surfaces here instead of
// through whichever downstream fixture happens to compose the
// same call. Per-adapter pins live in each adapter's test file
// (Mojo's `expectedDiagnostics` set, Go's `skipJsx` list):
//   - `.every` / `.some`              — positive across all adapters
//   - `.join`                         — positive across all adapters
//                                       (Mojo `array-method` IR
//                                       emits `join(sep, @{arr})`;
//                                       Go's `bf_join` helper)
//   - `.find` / `.findIndex`          — positive on Hono / CSR / Go;
//                                       Mojo has no lowering yet
//                                       (`array-method` extension /
//                                       BF101 pin in mojo-adapter.test)
import { fixture as arrayJoin } from './methods/array-join'
import { fixture as arrayFind } from './methods/array-find'
import { fixture as arrayEvery } from './methods/array-every'
import { fixture as arraySome } from './methods/array-some'
import { fixture as arrayFindIndex } from './methods/array-findIndex'
import { fixture as arrayFindLast } from './methods/array-findLast'
import { fixture as arrayFindLastIndex } from './methods/array-findLastIndex'
// #1448 Tier B — `.sort` / `.toSorted` lowering. The Tier A
// fixtures above gated the standalone-method surface; Tier B
// adds the comparator-bearing variants (field-based numeric,
// primitive numeric, primitive string via `.localeCompare`) plus
// the non-mutating `.toSorted` alias.
import { fixture as arraySortFieldAsc } from './methods/array-sort-field-asc'
import { fixture as arraySortSelf } from './methods/array-sort-self'
import { fixture as arraySortDefault } from './methods/array-sort-default'
import { fixture as arraySortFieldDesc } from './methods/array-sort-field-desc'
import { fixture as arraySortPrimitive } from './methods/array-sort-primitive'
import { fixture as arraySortLocale } from './methods/array-sort-locale'
import { fixture as arraySortMultiKey } from './methods/array-sort-multikey'
import { fixture as arraySortTernary } from './methods/array-sort-ternary'
import { fixture as arrayToSorted } from './methods/array-toSorted'
import { fixture as arraySortFnRef } from './methods/array-sort-fnref'
// #1448 Tier C — `.reduce(fn, init)` arithmetic-fold catalogue. Numeric
// sum / product over a field or primitive `self`, plus string concat.
// Lowers via the `array-method` + `ReduceOp` IR and the `bf_reduce`
// (Go) / `bf->reduce` (Mojo) runtime helpers.
import { fixture as reduceSumField } from './methods/reduce-sum-field'
import { fixture as reduceSumSelf } from './methods/reduce-sum-self'
import { fixture as reduceConcat } from './methods/reduce-concat'
import { fixture as reduceProduct } from './methods/reduce-product'
import { fixture as reduceRightConcat } from './methods/reduce-right-concat'
// #1448 Tier B — `.entries()` / `.keys()` / `.values()` iteration shapes.
// The compiler strips the iterator method from the chain and synthesises
// proper loop bindings so adapters emit native index+value iteration.
import { fixture as arrayEntries } from './methods/array-entries'
import { fixture as arrayKeys } from './methods/array-keys'
import { fixture as arrayValues } from './methods/array-values'
// Priority 12: Edge-case sweep (adapter-coverage 炙り出し). Broad probes
// for JSX semantics the corpus didn't yet pin — falsy children, JSX
// comments/whitespace/entities, unicode, expression operators, attribute
// name/typing rules, SVG/custom elements, loop/conditional nestings,
// composition depth, and string-method gaps. Shapes an adapter can't
// lower are pinned per-adapter (skipJsx / conformance-pins), never here.
import { fixture as falsyTextValues } from './falsy-text-values'
import { fixture as jsxCommentChild } from './jsx-comment-child'
import { fixture as jsxTextWhitespace } from './jsx-text-whitespace'
import { fixture as unicodeText } from './unicode-text'
import { fixture as htmlEntityText } from './html-entity-text'
import { fixture as arithmeticText } from './arithmetic-text'
import { fixture as comparisonTernaryText } from './comparison-ternary-text'
import { fixture as unaryNotBinding } from './unary-not-binding'
import { fixture as stringConcatPlus } from './string-concat-plus'
import { fixture as stringConcatPlusIdentifiers } from './string-concat-plus-identifiers'
import { fixture as stringConcatPlusRenamedProp } from './string-concat-plus-renamed-prop'
import { fixture as strictEqualityUntypedOperands } from './strict-equality-untyped-operands'
import { fixture as strictEqualityUntypedOperandsPropsObject } from './strict-equality-untyped-operands-props-object'
import { fixture as strictEqualitySameReference } from './strict-equality-same-reference'
import { fixture as strictEqualityDistinctReference } from './strict-equality-distinct-reference'
import { fixture as strictEqualityPositions } from './strict-equality-positions'
import { fixture as strictEqualityReferenceRewrite } from './strict-equality-reference-rewrite'
import { fixture as strictEqualityBoxedNumberTypedSignalChild } from './strict-equality-boxed-number-typed-signal-child'
import { fixture as strictEqualityPreambleReference } from './strict-equality-preamble-reference'
import { fixture as strictEqualityDestructureDefaultDistinct } from './strict-equality-destructure-default-distinct'
import { fixture as strictEqualityDestructureDefaultClient } from './strict-equality-destructure-default-client'
import { fixture as strictEqualityOptionalArrayElement } from './strict-equality-optional-array-element'
import { fixture as strictEqualityNullableArrayElement } from './strict-equality-nullable-array-element'
import { fixture as strictEqualityReferenceClient } from './strict-equality-reference-client'
import { fixture as escapedTernaryBranch } from './escaped-ternary-branch'
import { fixture as templateLiteralMultiInterp } from './template-literal-multi-interp'
import { fixture as optionalChainingProp } from './optional-chaining-prop'
import { fixture as numberToFixed } from './number-tofixed'
import { fixture as mathMethods } from './math-methods'
import { fixture as mathRoundHalf } from './math-round-half'
import { fixture as mathNumberOutput } from './math-number-output'
import { fixture as stringLengthText } from './string-length-text'
import { fixture as stringIndexMethods } from './string-index-methods'
import { fixture as undefinedMethodResultAttr } from './undefined-method-result-attr'
import { fixture as stringAtLoneSurrogate } from './string-at-lone-surrogate'
import { fixture as stringIndexNonFinite } from './string-index-non-finite'
import { fixture as booleanAttrLiterals } from './boolean-attr-literals'
import { fixture as camelcaseAttributes } from './camelcase-attributes'
import { fixture as staticAttrEscape } from './static-attr-escape'
import { fixture as svgAttributeNames } from './svg-attribute-names'
import { fixture as svgIcon } from './svg-icon'
import { fixture as customElementTag } from './custom-element-tag'
import { fixture as customElementChildLoopRow } from './custom-element-child-loop-row'
import { fixture as fragmentRootConditionalLoopRow } from './fragment-root-conditional-loop-row'
import { fixture as dataAriaValues } from './data-aria-values'
import { fixture as attrTernaryTitle } from './attr-ternary-title'
import { fixture as logicalAndChain } from './logical-and-chain'
import { fixture as emptyListBranch } from './empty-list-branch'
import { fixture as adjacentConditionals } from './adjacent-conditionals'
import { fixture as conditionalWrappingLoop } from './conditional-wrapping-loop'
import { fixture as loopItemTernaryBareBranch } from './loop-item-ternary-bare-branch'
import { fixture as elseIfChain } from './else-if-chain'
import { fixture as inlineArrayMap } from './inline-array-map'
import { fixture as objectKeysStringType } from './object-keys-string-type'
import { fixture as loopIteratorPosition } from './loop-iterator-position'
import { fixture as loopIteratorPositionClient } from './loop-iterator-position-client'
import { fixture as loopIteratorUnusedPosition } from './loop-iterator-unused-position'
import { fixture as loopIteratorPositionRecord } from './loop-iterator-position-record'
import { fixture as loopIteratorPositionRecordClient } from './loop-iterator-position-record-client'
import { fixture as loopIteratorUnusedPositionRecord } from './loop-iterator-unused-position-record'
import { fixture as objectEntriesMap } from './object-entries-map'
import { fixture as objectEntriesPair } from './object-entries-pair'
import { fixture as objectEntriesHole } from './object-entries-hole'
import { fixture as arrayEntriesPair } from './array-entries-pair'
import { fixture as arrayFilterEntriesKey } from './array-filter-entries-key'
import { fixture as arrayFilterKeysKey } from './array-filter-keys-key'
import { fixture as arrayKeysMap } from './array-keys-map'
import { fixture as callbackLiteralIndex } from './callback-literal-index'
import { fixture as findFieldOperand } from './find-field-operand'
import { fixture as arrayFilterIndexKey } from './array-filter-index-key'
import { fixture as arrayEntriesSecondParam } from './array-entries-second-param'
import { fixture as mapKeyIndex } from './map-key-index'
import { fixture as mapIndexHandler } from './map-index-handler'
import { fixture as nestedMapIndexKey } from './nested-map-index-key'
import { fixture as nestedLoopOuterBinding } from './nested-loop-outer-binding'
import { fixture as nestedLoopTripleDepth } from './nested-loop-triple-depth'
import { fixture as nestedLoopRefConst } from './nested-loop-ref-const'
import { fixture as staticNestedLoopRef } from './static-nested-loop-ref'
import { fixture as staticNestedLoopRefClient } from './static-nested-loop-ref-client'
import { fixture as staticNestedLoopRefPrecomputed } from './static-nested-loop-ref-precomputed'
import { fixture as staticNestedLoopPlain } from './static-nested-loop-plain'
import { fixture as staticNestedLoopDepth2 } from './static-nested-loop-depth2'
import { fixture as staticNestedLoopShadowedParam } from './static-nested-loop-shadowed-param'
import { fixture as staticLoopConditional } from './static-loop-conditional'
import { fixture as staticLoopConditionalPrecomputed } from './static-loop-conditional-precomputed'
import { fixture as staticLoopConditionalClient } from './static-loop-conditional-client'
import { fixture as staticLoopConditionalFunctionHelper } from './static-loop-conditional-function-helper'
import { fixture as staticLoopConditionalRowIndependentHelper } from './static-loop-conditional-row-independent-helper'
import { fixture as staticLoopRowConditionalBranchSignal } from './static-loop-row-conditional-branch-signal'
import { fixture as staticLoopRowChildSignalProp } from './static-loop-row-child-signal-prop'
import { fixture as staticLoopRowChildSignalPropClient } from './static-loop-row-child-signal-prop-client'
import { fixture as staticLoopRowChildSignalPropPrecomputed } from './static-loop-row-child-signal-prop-precomputed'
import { fixture as staticLoopRowClientConditional } from './static-loop-row-client-conditional'
import { fixture as clientConditionalElementArms } from './client-conditional-element-arms'
import { fixture as staticLoopItemConditional } from './static-loop-item-conditional'
import { fixture as staticLoopItemConditionalPrecomputed } from './static-loop-item-conditional-precomputed'
import { fixture as staticLoopItemConditionalClient } from './static-loop-item-conditional-client'
import { fixture as staticLoopItemBooleanAttr } from './static-loop-item-boolean-attr'
import { fixture as staticLoopItemBooleanAttrPrecomputed } from './static-loop-item-boolean-attr-precomputed'
import { fixture as staticLoopItemBooleanAttrClient } from './static-loop-item-boolean-attr-client'
import { fixture as staticNestedLoopConditional } from './static-nested-loop-conditional'
import { fixture as staticNestedLoopConditionalPrecomputed } from './static-nested-loop-conditional-precomputed'
import { fixture as staticNestedLoopConditionalClient } from './static-nested-loop-conditional-client'
import { fixture as nestedLoopIndependentSignal } from './nested-loop-independent-signal'
import { fixture as keyedLoopPureIndexReorder } from './keyed-loop-pure-index-reorder'
import { fixture as ternaryTemplateLiteralBranch } from './ternary-template-literal-branch'
import { fixture as nestedLoopOuterIndexReorder } from './nested-loop-outer-index-reorder'
import { fixture as svgInnerLoop } from './svg-inner-loop'
import { fixture as siblingLoopsKeyIsolation } from './sibling-loops-key-isolation'
import { fixture as conditionalReturnNull } from './conditional-return-null'
import { fixture as returnNullGuard } from './return-null-guard'
import { fixture as returnNullGuardLoop } from './return-null-guard-loop'
import { fixture as returnNullGuardScalar } from './return-null-guard-scalar'
import { fixture as returnNullGuardObject } from './return-null-guard-object'
import { fixture as conditionalReturnChain } from './conditional-return-chain'
import { fixture as jsxElementProp } from './jsx-element-prop'
import { fixture as jsxPropSpaceBetweenElements } from './jsx-prop-space-between-elements'
import { fixture as jsxElementPropTernary } from './jsx-element-prop-ternary'
import { fixture as jsxElementPropArray } from './jsx-element-prop-array'
import { fixture as jsxElementPropChildrenEscape } from './jsx-element-prop-children-escape'
import { fixture as jsxElementPropExplicitChildren } from './jsx-element-prop-explicit-children'
import { fixture as jsxElementPropNoChildren } from './jsx-element-prop-no-children'
// #2775: an unguarded `{props.children}` with no children passed at all —
// the bare `${_p.children}` client-template splice must not stringify
// `undefined` on CSR mount.
import { fixture as childrenPassthroughNoChildren } from './children-passthrough-no-children'
// #2786: the same passthrough spelled through a renamed destructure
// (`const { children: kids } = props`), which the source-text recognizer
// alone does not match.
import { fixture as childrenPassthroughRenamed } from './children-passthrough-renamed'
// #2765: browser observation of the loop-row builder's raw interpolation
// of a controlled textarea's lowered value.
import { fixture as textareaRowBreakout } from './textarea-row-breakout'
// Composite-row twin: same defect, `irToPlaceholderTemplate` instead of
// `irToHtmlTemplate` (found by review on #2792, PR fix in the same file).
import { fixture as textareaRowBreakoutComposite } from './textarea-row-breakout-composite'
import { fixture as jsxElementPropFragmentConditional } from './jsx-element-prop-fragment-conditional'
import { fixture as jsxElementPropRenamedDestructure } from './jsx-element-prop-renamed-destructure'
import { fixture as jsxElementPropRestBagDynamic } from './jsx-element-prop-rest-bag-dynamic'
import { fixture as jsxElementPropRestBagStatic } from './jsx-element-prop-rest-bag-static'
import { fixture as grandchildComposition } from './grandchild-composition'
import { fixture as compositeRowChildComponent } from './composite-row-child-component'
import { fixture as compositeRowChildDerivedProp } from './composite-row-child-derived-prop'
import { fixture as compositeRowChildAliasedProp } from './composite-row-child-aliased-prop'
import { fixture as loopPreambleAttrValue } from './loop-preamble-attr-value'
import { fixture as loopPreambleTemplateLiteral } from './loop-preamble-template-literal'
import { fixture as loopPreambleChainedFilter } from './loop-preamble-chained-filter'
import { fixture as loopPreambleConditionalReactive } from './loop-preamble-conditional-reactive'
import { fixture as loopRowStaticConditional } from './loop-row-static-conditional'
import { fixture as childPrimitiveProps } from './child-primitive-props'
import { fixture as childStringPropLiteralLookalike } from './child-string-prop-literal-lookalike'
import { fixture as childStringPropLiteralLookalikePositions } from './child-string-prop-literal-lookalike-positions'
import { fixture as childStringPropLiteralLookalikeRestBag } from './child-string-prop-literal-lookalike-rest-bag'
import { fixture as childUndeclaredPropDropped } from './child-undeclared-prop-dropped'
import { fixture as childRestBagGeneratedFieldName } from './child-rest-bag-generated-field-name'
import { fixture as nestedArrowDestructuredCapture } from './nested-arrow-destructured-capture'
import { fixture as nestedArrowDestructuredCaptureClient } from './nested-arrow-destructured-capture-client'
import { fixture as memoReduceMapPropSeed } from './memo-reduce-map-prop-seed'
import { fixture as memoReduceMapPropSeedShapes } from './memo-reduce-map-prop-seed-shapes'
import { fixture as memoReduceParamShadowsNullableProp } from './memo-reduce-param-shadows-nullable-prop'
import { fixture as restMemberTernary } from './rest-member-ternary'
import { fixture as restMemberTernaryShapes } from './rest-member-ternary-shapes'
import { fixture as componentRestSpreadExplicitOverride } from './component-rest-spread-explicit-override'
import { fixture as componentClosedRestKeyOverride } from './component-closed-rest-key-override'
import { fixture as componentOpenRestKeyOverride } from './component-open-rest-key-override'
import { fixture as restSpreadExplicitBeforeClosedRest } from './rest-spread-explicit-before-closed-rest'
import { fixture as restBindingShadowedByLoopRow } from './rest-binding-shadowed-by-loop-row'
import { fixture as bodyRestMemberRead } from './body-rest-member-read'
import { fixture as bodyDestructureRestNonPropsSource } from './body-destructure-rest-non-props-source'
import { fixture as bodyDestructureNonLiteralDefault } from './body-destructure-non-literal-default'
import { fixture as destructureDefaultLocalConst } from './destructure-default-local-const'
import { fixture as destructureDefaultLocalConstReaders } from './destructure-default-local-const-readers'
import { fixture as destructureDefaultLocalConstSignalSeed } from './destructure-default-local-const-signal-seed'
import { fixture as destructureDefaultCapitalizedChildren } from './destructure-default-capitalized-children'
import { fixture as destructureDefaultLocalConstPropHop } from './destructure-default-local-const-prop-hop'
import { fixture as destructureDefaultParamModuleScope } from './destructure-default-param-module-scope'
import { fixture as destructureDefaultParamBodyConstSameName } from './destructure-default-param-body-const-same-name'
import { fixture as destructureDefaultReadsSignal } from './destructure-default-reads-signal'
import { fixture as destructureDefaultReadsSignalClient } from './destructure-default-reads-signal-client'
import { fixture as componentSpreadPropsInNestedLoopRow } from './component-spread-props-in-nested-loop-row'
import { fixture as nestedLoopChildComponentRestOwnChildClient } from './nested-loop-child-component-rest-own-child-client'
import { fixture as nestedLoopChildComponentKeyShapes } from './nested-loop-child-component-key-shapes'
import { fixture as nestedLoopChildComponentLiteralArray } from './nested-loop-child-component-literal-array'
import { fixture as loopRowChildChildrenOuterSignal } from './loop-row-child-children-outer-signal'
import { fixture as nestedLoopChildComponentSignalRows } from './nested-loop-child-component-signal-rows'
import { fixture as nestedLoopChildComponentRowArray } from './nested-loop-child-component-row-array'
import { fixture as nestedLoopChildComponentForwardedChildren } from './nested-loop-child-component-forwarded-children'
import { fixture as nestedLoopChildComponentRecordCell } from './nested-loop-child-component-record-cell'
import { fixture as nestedLoopChildComponentOwnChild } from './nested-loop-child-component-own-child'
import { fixture as nestedLoopChildComponentRowChildren } from './nested-loop-child-component-row-children'
import { fixture as nestedLoopChildComponentDerivedIndex } from './nested-loop-child-component-derived-index'
import { fixture as nestedLoopChildComponentThreeLevels } from './nested-loop-child-component-three-levels'
import { fixture as nestedLoopChildComponentChildrenFilter } from './nested-loop-child-component-children-filter'
import { fixture as nestedLoopChildComponentChildrenBothRows } from './nested-loop-child-component-children-both-rows'
import { fixture as nestedLoopChildComponentRestOwnChild } from './nested-loop-child-component-rest-own-child'
import { fixture as loopRowChildChildrenOuterProp } from './loop-row-child-children-outer-prop'
import { fixture as loopRowChildChildrenOuterPropModuleConst } from './loop-row-child-children-outer-prop-module-const'
import { fixture as loopRowChildChildrenOuterPropPositions } from './loop-row-child-children-outer-prop-positions'
import { fixture as loopElementRowChildChildrenOuterScope } from './loop-element-row-child-children-outer-scope'
import { fixture as loopElementRowChildChildrenDestructuredRow } from './loop-element-row-child-children-destructured-row'
import { fixture as loopElementRowChildChildrenNestedComponent } from './loop-element-row-child-children-nested-component'
import { fixture as loopRowChildOmittedPropRowField } from './loop-row-child-omitted-prop-row-field'
import { fixture as loopRowChildOmittedPropRowFieldModuleConst } from './loop-row-child-omitted-prop-row-field-module-const'
import { fixture as loopRowChildOmittedPropRowFieldShapes } from './loop-row-child-omitted-prop-row-field-shapes'
import { fixture as childSignalArrayTypedProp } from './child-signal-array-typed-prop'
import { fixture as childSignalArrayTypedPropShapes } from './child-signal-array-typed-prop-shapes'
import { fixture as bodyDestructureNonIdentifierSource } from './body-destructure-non-identifier-source'
import { fixture as propsNestedDestructureParam } from './props-nested-destructure-param'
import { fixture as propsNestedDestructureBody } from './props-nested-destructure-body'
import { fixture as bodyRestTakenKeyRead } from './body-rest-taken-key-read'
import { fixture as bodyRestPropsNameShadowed } from './body-rest-props-name-shadowed'
import { fixture as childUndeclaredPropWholePropsSpread } from './child-undeclared-prop-whole-props-spread'
import { fixture as childInlineStringArrayProp } from './child-inline-string-array-prop'
import { fixture as preWhitespace } from './pre-whitespace'
import { fixture as tableDynamicRows } from './table-dynamic-rows'
import { fixture as adjacentDynamicText } from './adjacent-dynamic-text'
import { fixture as atSignBeforeDynamicText } from './at-sign-before-dynamic-text'
import { fixture as atSignBeforeDynamicTextPropsObject } from './at-sign-before-dynamic-text-props-object'
import { fixture as atSignBesideBrace } from './at-sign-beside-brace'
import { fixture as templateDelimiterStaticText } from './template-delimiter-static-text'
import { fixture as templateDelimiterContextualEscape } from './template-delimiter-contextual-escape'
import { fixture as templateDelimiterContextualEscapePositions } from './template-delimiter-contextual-escape-positions'
import { fixture as templateDelimiterContextualEscapeBranch } from './template-delimiter-contextual-escape-branch'
import { fixture as urlAttrBranchBeforeValue } from './url-attr-branch-before-value'
import { fixture as urlAttrBranchNumberValue } from './url-attr-branch-number-value'
import { fixture as urlAttrBranchAbsentValue } from './url-attr-branch-absent-value'
import { fixture as attrBranchValueText } from './attr-branch-value-text'
import { fixture as attrBranchRenderedChildren } from './attr-branch-rendered-children'
import { fixture as handlerLiteralNumberArgument } from './handler-literal-number-argument'
import { fixture as handlerLiteralNumberInName } from './handler-literal-number-in-name'
import { fixture as attrOmittedLiteralChoiceOfText } from './attr-omitted-literal-choice-of-text'
import { fixture as attrOmittedLiteralChoiceOfTextClient } from './attr-omitted-literal-choice-of-text-client'
import { fixture as urlAttrManyBranchesBeforeValue } from './url-attr-many-branches-before-value'
import { fixture as urlAttrManyBranchesBeforeValueClient } from './url-attr-many-branches-before-value-client'
import { fixture as attrTemplateLiteralOmittedByTernary } from './attr-template-literal-omitted-by-ternary'
import { fixture as rawTextLiteralComment } from './raw-text-literal-comment'
import { fixture as rawTextLiteralCommentDropped } from './raw-text-literal-comment-dropped'
import { fixture as bareAttributeValue } from './bare-attribute-value'
import { fixture as bareScriptType } from './bare-script-type'
import { fixture as styleUrlBranchBeforeValue } from './style-url-branch-before-value'
import { fixture as dangerousInnerHtmlLiteralComment } from './dangerous-inner-html-literal-comment'
import { fixture as attrNestedTernaryOmitted } from './attr-nested-ternary-omitted'
import { fixture as attrOmittingTernaryAbsentProp } from './attr-omitting-ternary-absent-prop'
import { fixture as attrNullFirstTernaryArm } from './attr-null-first-ternary-arm'
import { fixture as templateDelimiterContextualEscapeUrlStart } from './template-delimiter-contextual-escape-url-start'
import { fixture as templateDelimiterContextualEscapeHandler } from './template-delimiter-contextual-escape-handler'
import { fixture as templateDelimiterContextualEscapeUrlNames } from './template-delimiter-contextual-escape-url-names'
import { fixture as templateDelimiterContextualEscapeStyle } from './template-delimiter-contextual-escape-style'
import { fixture as templateDelimiterContextualEscapeNested } from './template-delimiter-contextual-escape-nested'
import { fixture as contextualEscapeDynamicValue } from './contextual-escape-dynamic-value'
import { fixture as contextualEscapeFilteredValue } from './contextual-escape-filtered-value'
import { fixture as styleScriptTextDynamic } from './style-script-text-dynamic'
import { fixture as rawTextHostDynamic } from './raw-text-host-dynamic'
import { fixture as rawTextHostStyleScript } from './raw-text-host-style-script'
import { fixture as rawTextHostSvgStyle } from './raw-text-host-svg-style'
import { fixture as foreignTitleSlot } from './foreign-title-slot'
import { fixture as foreignTitleBareText } from './foreign-title-bare-text'
import { fixture as foreignTitleMarkupChild } from './foreign-title-markup-child'
import { fixture as rawTextHostReactive } from './raw-text-host-reactive'
import { fixture as rawTextBackslashEscape } from './raw-text-backslash-escape'
import { fixture as rawTextBackslashEscapeStatic } from './raw-text-backslash-escape-static'
import { fixture as rawTextBackslashReactive } from './raw-text-backslash-reactive'
import { fixture as rawTextForeignContent } from './raw-text-foreign-content'
import { fixture as rawTextForeignContentReactive } from './raw-text-foreign-content-reactive'
import { fixture as rawTextSplitBoundary } from './raw-text-split-boundary'
import { fixture as rawTextSplitBoundaryReactive } from './raw-text-split-boundary-reactive'
import { fixture as rawTextSplitBoundaryStatic } from './raw-text-split-boundary-static'
import { fixture as rawTextStyleEscapeReactive } from './raw-text-style-escape-reactive'
import { fixture as rawTextStyleScriptEscape } from './raw-text-style-script-escape'
import { fixture as rawTextStyleScriptStatic } from './raw-text-style-script-static'
import { fixture as rawTextBraceDelimiterScript } from './raw-text-brace-delimiter-script'
import { fixture as rawTextBraceDelimiterStyle } from './raw-text-brace-delimiter-style'
import { fixture as rawTextBraceDelimiterScriptType } from './raw-text-brace-delimiter-script-type'
import { fixture as rawTextBraceDelimiterScriptTypeExpression } from './raw-text-brace-delimiter-script-type-expression'
import { fixture as rawTextBraceDelimiterScriptTypeNonAscii } from './raw-text-brace-delimiter-script-type-non-ascii'
import { fixture as rawTextBraceDelimiterScriptSpread } from './raw-text-brace-delimiter-script-spread'
import { fixture as scriptTypeOptional } from './script-type-optional'
import { fixture as scriptTypeConditional } from './script-type-conditional'
import { fixture as scriptTypeSpread } from './script-type-spread'
import { fixture as scriptTypeProps } from './script-type-props'
import { fixture as scriptTypeRest } from './script-type-rest'
import { fixture as scriptTypeLoop } from './script-type-loop'
import { fixture as rawTextHostAnnotationXml } from './raw-text-host-annotation-xml'
import { fixture as rawTextHostAnnotationXmlSvg } from './raw-text-host-annotation-xml-svg'
import { fixture as rawTextHostAnnotationXmlEncodings } from './raw-text-host-annotation-xml-encodings'
import { fixture as rawTextHostTextareaLeadingNewline } from './raw-text-host-textarea-leading-newline'
import { fixture as templateDelimiterStaticTextPropsObject } from './template-delimiter-static-text-props-object'
import { fixture as percentDelimiterStringLiteral } from './percent-delimiter-string-literal'
import { fixture as percentDelimiterStringLiteralPropsObject } from './percent-delimiter-string-literal-props-object'
import { fixture as memoChain } from './memo-chain'
import { fixture as memoMultiStatementBlock } from './memo-multi-statement-block'
import { fixture as childPropFromPropsObject } from './child-prop-from-props-object'
import { fixture as memoTernaryComparisonTest } from './memo-ternary-comparison-test'
import { fixture as memoFunctionExpression } from './memo-function-expression'
import { fixture as undefinedAlternateTernaryAttrTestQuestionMark } from './undefined-alternate-ternary-attr-test-question-mark'
import { fixture as signalObjectField } from './signal-object-field'
import { fixture as nestedFragments } from './nested-fragments'
import { fixture as deepNesting } from './deep-nesting'
import { fixture as signalAttrAndText } from './signal-attr-and-text'
import { fixture as selectOptionSelected } from './select-option-selected'
import { fixture as dangerousInnerHtml } from './dangerous-inner-html'
import { fixture as dangerousInnerHtmlDynamic } from './dangerous-inner-html-dynamic'
import { fixture as dangerousInnerHtmlRawTextDynamic } from './dangerous-inner-html-raw-text-dynamic'
import { fixture as dangerousInnerHtmlScriptTypeExpression } from './dangerous-inner-html-script-type-expression'
import { fixture as rawTextScriptComputedTypeDataBody } from './raw-text-script-computed-type-data-body'
import { fixture as rawTextScriptRuntimeTypeDataBody } from './raw-text-script-runtime-type-data-body'
import { fixture as rawTextScriptSpreadTypeDataBody } from './raw-text-script-spread-type-data-body'
import { fixture as rawTextScriptOverridableTypeDataBody } from './raw-text-script-overridable-type-data-body'
import { fixture as dangerousInnerHtmlScriptTypeNonAscii } from './dangerous-inner-html-script-type-non-ascii'
import { fixture as dangerousInnerHtmlScriptTypeNonAsciiClient } from './dangerous-inner-html-script-type-non-ascii-client'
import { fixture as multilineAttrValue } from './multiline-attr-value'
import { fixture as stringSlice } from './methods/string-slice'
import { fixture as stringReplaceAll } from './methods/string-replaceall'
import { fixture as stringReplacePatterns } from './methods/string-replace-patterns'
import { fixture as stringTrimSided } from './methods/string-trim-sided'
// #2212/#2221/#2222: cross-adapter conformance for a `.map()` callback
// param shadowing an outer destructured prop, with the loop's array
// source itself a destructured prop — couldn't be added until both the
// CSR `setArray` fallback fix (#2222 bug 1) and the scope-accurate
// prop/const shadowing fixes (#2221, #2222 bug 2) landed.
import { fixture as loopParamShadowsOuterName } from './loop-param-shadows-outer-name'
import { fixture as loopParamShadowsConstKey } from './loop-param-shadows-const-key'
// #2228 (PR #2240): filter-predicate wrapper-Props datum-field
// qualification, made reachable by a non-'all' default filter (a
// same-file child component avoids the BF103 sibling-import refusal).
import { fixture as filterWrapperPropsReachable } from './filter-wrapper-props-reachable'
// #2245: the un-routed-around twin of `filterWrapperPropsReachable` above —
// same shape, but keeps the filter/map callbacks' ORIGINALLY differently-
// named params (`t` / `todo`) instead of renaming to dodge the ERB-only
// `ErbFilterEmitter` ID-matching bug that naming previously routed around.
import { fixture as filterParamNameDiffers } from './filter-param-name-differs'
import { fixture as fragmentRootKeyedLoopRow } from './fragment-root-keyed-loop-row'
import { fixture as fragmentRootNestedKeyedLoopRow } from './fragment-root-nested-keyed-loop-row'
import { fixture as fragmentBodyKeyedLoopRow } from './fragment-body-keyed-loop-row'
// #2237 (PR #2241): a `.map()` callback param shadows a module-scope
// object const; every Twig-family adapter used to bake the const's
// literal into each iteration instead of reading the loop's own item.
import { fixture as loopParamShadowsRecordConst } from './loop-param-shadows-record-const'
// #2482 audit follow-ups: two compiler-side loop/callback scope holes
// found by probing the unguarded name-resolution sites. The first pins
// the scope-aware `rewriteBarePropRefs` (a nested callback param sharing
// a prop name used to emit invalid `.map((_p.x) => …)` client JS); the
// second pins the `${IDENT[KEY]}` template-span fold's loop-param guard.
import { fixture as callbackParamShadowsProp } from './callback-param-shadows-prop'
// #2696 Step 1: the non-constant sibling of `callbackParamShadowsProp`'s
// `first` signal — a `.map()` callback body returning an object literal,
// with a NON-EMPTY free set forcing a genuine in-template recompute on
// every template-stash adapter (see the fixture file header).
import { fixture as mapDestructuredObjectBody } from './map-destructured-object-body'
import { fixture as mapObjectLiteralBody } from './map-object-literal-body'
// #2696 Step 2: a signal initializer spreading a prop-derived object
// directly, in value position (not nested in a `.map()` body) — see the
// fixture file header.
import { fixture as signalObjectSpreadInit } from './signal-object-spread-init'
import { fixture as signalObjectSpreadInitClient } from './signal-object-spread-init-client'
// #2862: a signal seeded from a bare identifier naming a module-level const
// whose value is an array-of-objects / object literal (same family as
// #2794/#2815, string/numeric/boolean module consts, fixed by PR #2816).
import { fixture as moduleConstArraySeed } from './module-const-array-seed'
// pullfrog review, PR #2881: the no-explicit-generic sibling, exercising
// resolveModuleConstAsGo's c.type fallback (target.bakeType.kind === 'unknown').
import { fixture as moduleConstArraySeedNoGeneric } from './module-const-array-seed-no-generic'
// #2946: a module-scope const array `.map()`'d directly with no signal
// wrapper — the shape `resolveStaticLoopSource` used to refuse outright.
import { fixture as moduleConstLoopSource } from './module-const-loop-source'
import { fixture as moduleConstLoopSourceCopy } from './module-const-loop-source-copy'
import { fixture as moduleConstMultilineTemplateLiteral } from './module-const-multiline-template-literal'
import { fixture as moduleConstMultilineTemplateLiteralPropsObject } from './module-const-multiline-template-literal-props-object'
import { fixture as moduleConstLoopSourceChildComponent } from './module-const-loop-source-child-component'
import { fixture as moduleConstLoopSourceComputed } from './module-const-loop-source-computed'
import { fixture as moduleConstLoopSourceComputedClient } from './module-const-loop-source-computed-client'
import { fixture as moduleConstLoopSourceComputedPrecomputed } from './module-const-loop-source-computed-precomputed'
import { fixture as loopParamShadowsRecordTemplateSpan } from './loop-param-shadows-record-template-span'
// #2482 audit follow-ups, adapter-side (pinned known limitations):
// Go condition-position destructured bindings, Go nested-loop `inLoop`
// state clobber, Twig-family boolean-prop-set misrouting, and the
// emitSpread local-const shadow hole.
import { fixture as loopDestructuredParamCondition } from './loop-destructured-param-condition'
import { fixture as nestedLoopTailContent } from './nested-loop-tail-content'
import { fixture as loopParamShadowsBoolProp } from './loop-param-shadows-bool-prop'
import { fixture as loopParamShadowsSpreadConst } from './loop-param-shadows-spread-const'
import { fixture as loopParamShadowsArrayConst } from './loop-param-shadows-array-const'
import { fixture as arrayElementIndex } from './array-element-index'
import { fixture as unloweredMethodCall } from './unlowered-method-call'
import { fixture as unloweredMethodCallPrecomputed } from './unlowered-method-call-precomputed'
import { fixture as unloweredMethodCallClient } from './unlowered-method-call-client'
import { fixture as unloweredGlobalCall } from './unlowered-global-call'
import { fixture as unloweredGlobalCallPrecomputed } from './unlowered-global-call-precomputed'
import { fixture as unloweredGlobalCallClient } from './unlowered-global-call-client'
import { fixture as computedConstRead } from './computed-const-read'
import { fixture as computedConstShadowsProp } from './computed-const-shadows-prop'
import { fixture as computedConstShadowsPropPositions } from './computed-const-shadows-prop-positions'
import { fixture as computedLetShadowsPropReassigned } from './computed-let-shadows-prop-reassigned'
import { fixture as computedConstNullishMemoArithmetic } from './computed-const-nullish-memo-arithmetic'
import { fixture as computedConstReadUnlowerable } from './computed-const-read-unlowerable'
import { fixture as computedConstReadUnlowerablePrecomputed } from './computed-const-read-unlowerable-precomputed'
import { fixture as computedConstReadUnlowerableClient } from './computed-const-read-unlowerable-client'
import { fixture as computedConstLoopSourceParenthesized } from './computed-const-loop-source-parenthesized'
import { fixture as computedConstLoopSourceParenthesizedPrecomputed } from './computed-const-loop-source-parenthesized-precomputed'
import { fixture as computedConstLoopSourceParenthesizedClient } from './computed-const-loop-source-parenthesized-client'
import { fixture as dateMethodUncatalogued } from './date-method-uncatalogued'
import { fixture as dateClientRevival } from './date-client-revival'
import { fixture as numberTolocaleString } from './number-tolocale-string'
import { fixture as numberTolocaleStringClient } from './number-tolocale-string-client'
import { fixture as dateLoopRowMember } from './date-loop-row-member'
import { fixture as dateLoopRowMemberPrecomputed } from './date-loop-row-member-precomputed'
import { fixture as dateLoopRowMemberClient } from './date-loop-row-member-client'
import { fixture as dateIntersectionNestedNarrowing } from './date-intersection-nested-narrowing'
import { fixture as dateInheritedPropParenthesized } from './date-inherited-prop-parenthesized'
import { fixture as dateIntersectionRefineBaseFirst } from './date-intersection-refine-base-first'
import { fixture as dateIntersectionRefineBaseLast } from './date-intersection-refine-base-last'
import { fixture as dateClientCatalogued } from './date-client-catalogued'
import { fixture as dateClientAttrCatalogued } from './date-client-attr-catalogued'
import { fixture as dateCataloguedAttr } from './date-catalogued-attr'
import { fixture as dateCatalogued } from './date-catalogued'
import { fixture as dateInheritedProp } from './date-inherited-prop'
import { fixture as dateInheritedPropIntersection } from './date-inherited-prop-intersection'
import { fixture as dateInheritedPropInlineIntersection } from './date-inherited-prop-inline-intersection'
import { fixture as dateInheritedPropInlineIntersectionBaseLast } from './date-inherited-prop-inline-intersection-base-last'
import { fixture as dateInheritedPropInlineIntersectionLiteral } from './date-inherited-prop-inline-intersection-literal'
import { fixture as dateInheritedPropInlineIntersectionDestructured } from './date-inherited-prop-inline-intersection-destructured'
import { fixture as dateInheritedPropInlineIntersectionNested } from './date-inherited-prop-inline-intersection-nested'
import { fixture as dateInheritedPropInlineIntersectionExtends } from './date-inherited-prop-inline-intersection-extends'
import { fixture as dateIntersectionMember } from './date-intersection-member'
import { fixture as dateIntersectionMemberInterface } from './date-intersection-member-interface'
import { fixture as dateIntersectionMemberDestructured } from './date-intersection-member-destructured'
import { fixture as dateIntersectionMemberLiteralArm } from './date-intersection-member-literal-arm'
import { fixture as intersectionMemberChildForward } from './intersection-member-child-forward'
import { fixture as intersectionMemberIndexSignature } from './intersection-member-index-signature'
import { fixture as inlineObjectPropIndexSignatureDestructured } from './inline-object-prop-index-signature-destructured'
import { fixture as intersectionMemberIndexSignatureDestructured } from './intersection-member-index-signature-destructured'
import { fixture as inlineObjectPropIndexSignatureNamedOwner } from './inline-object-prop-index-signature-named-owner'
import { fixture as intersectionMemberIndexSignatureNamedOwner } from './intersection-member-index-signature-named-owner'
import { fixture as intersectionMemberIndexSignatureArray } from './intersection-member-index-signature-array'
import { fixture as intersectionMemberMappedArm } from './intersection-member-mapped-arm'
import { fixture as intersectionMemberRecordArm } from './intersection-member-record-arm'
import { fixture as intersectionMemberGenericArm } from './intersection-member-generic-arm'
import { fixture as inlineObjectPropIndexSignature } from './inline-object-prop-index-signature'
import { fixture as intersectionMemberScalars } from './intersection-member-scalars'
import { fixture as intersectionMemberOptional } from './intersection-member-optional'
import { fixture as intersectionMemberArray } from './intersection-member-array'
import { fixture as intersectionMemberNamedOwner } from './intersection-member-named-owner'
import { fixture as inlineObjectPropNullableMember } from './inline-object-prop-nullable-member'
import { fixture as inlineObjectPropChildForward } from './inline-object-prop-child-forward'
import { fixture as dateParenthesizedMember } from './date-parenthesized-member'
import { fixture as dateParenthesizedMemberNested } from './date-parenthesized-member-nested'
import { fixture as dateParenthesizedMemberDestructured } from './date-parenthesized-member-destructured'
import { fixture as parenthesizedMemberArray } from './parenthesized-member-array'
import { fixture as parenthesizedMemberGenericArray } from './parenthesized-member-generic-array'
import { fixture as dateParenthesizedMemberNullable } from './date-parenthesized-member-nullable'
import { fixture as dateParenthesizedAliasBody } from './date-parenthesized-alias-body'
import { fixture as dateParenthesizedPropsType } from './date-parenthesized-props-type'
import { fixture as dateParenthesizedPropsAlias } from './date-parenthesized-props-alias'
import { fixture as dateTolocaleUnionGrouped } from './date-tolocale-union-grouped'
import { fixture as richPropClientRead } from './rich-prop-client-read'
import { fixture as richPropPrecompute } from './rich-prop-precompute'
import { fixture as formatDate } from './format-date'
import { fixture as formatDateClient } from './format-date-client'
import { fixture as createQueryInitial } from './create-query-initial'
import { fixture as createQueryOptionalInitial } from './create-query-optional-initial'
import { fixture as createQueryRequestClientOnly } from './create-query-request-client-only'
import { fixture as createQueryDerivedMemo } from './create-query-derived-memo'
import { fixture as createQueryActionRead } from './create-query-action-read'
import { fixture as createQueryActionReadClient } from './create-query-action-read-client'
import { fixture as createMutationForm } from './create-mutation-form'
import { fixture as createMutationRequestClientOnly } from './create-mutation-request-client-only'
import { fixture as memoLengthPropSeededSignal } from './memo-length-prop-seeded-signal'
import { fixture as memoOverArrayConstLength } from './memo-over-array-const-length'
import { fixture as destructureDefaultSpreadConstLength } from './destructure-default-spread-const-length'
import { fixture as memoOverArrayConstShapes } from './memo-over-array-const-shapes'
import { fixture as memoOverArrayConstIndex } from './memo-over-array-const-index'
import { fixture as computedArrayConstRead } from './computed-array-const-read'
import { fixture as destructureDefaultSpreadConstLengthClient } from './destructure-default-spread-const-length-client'
import { fixture as destructureDefaultSpreadConstMemo } from './destructure-default-spread-const-memo'
import { fixture as destructureDefaultSpreadConstMemoClient } from './destructure-default-spread-const-memo-client'
import { fixture as destructureDefaultSpreadMemoBody } from './destructure-default-spread-memo-body'
import { fixture as destructureDefaultSpreadMemoBodyClient } from './destructure-default-spread-memo-body-client'
import { fixture as memoTypeofProp } from './memo-typeof-prop'
import { fixture as memoTypeofPropClient } from './memo-typeof-prop-client'
import { fixture as signalSeedTypeofProp } from './signal-seed-typeof-prop'
import { fixture as signalSeedTypeofPropClient } from './signal-seed-typeof-prop-client'
import { fixture as memoTypeofThroughMemo } from './memo-typeof-through-memo'
import { fixture as memoTypeofThroughMemoClient } from './memo-typeof-through-memo-client'
import { fixture as memoTypeofFilterCallback } from './memo-typeof-filter-callback'
import { fixture as memoTypeofFilterCallbackClient } from './memo-typeof-filter-callback-client'
import { fixture as memoExponentOperator } from './memo-exponent-operator'
import { fixture as memoExponentOperatorClient } from './memo-exponent-operator-client'
import { fixture as constTypeofProp } from './const-typeof-prop'
import { fixture as constTypeofPropClient } from './const-typeof-prop-client'
import { fixture as memoTypeofChildProp } from './memo-typeof-child-prop'
import { fixture as childPropTypeof } from './child-prop-typeof'
import { fixture as childPropTypeofClient } from './child-prop-typeof-client'
import { fixture as memoVoidNullishFallback } from './memo-void-nullish-fallback'
import { fixture as memoBlockBranchLocalScope } from './memo-block-branch-local-scope'
import { fixture as memoBlockVarRedeclare } from './memo-block-var-redeclare'
import { fixture as memoBlockShadowingLocalReadsTypeofConst } from './memo-block-shadowing-local-reads-typeof-const'
import { fixture as memoBlockShadowingLocalReadsTypeofConstClient } from './memo-block-shadowing-local-reads-typeof-const-client'
import { fixture as memoBlockLocalChainReadsTypeofConst } from './memo-block-local-chain-reads-typeof-const'
import { fixture as memoBlockLocalChainReadsTypeofConstClient } from './memo-block-local-chain-reads-typeof-const-client'
import { fixture as memoBlockUncalledFunctionReadsTypeofConst } from './memo-block-uncalled-function-reads-typeof-const'
import { fixture as memoBlockCalledFunctionReadsTypeofConst } from './memo-block-called-function-reads-typeof-const'
import { fixture as memoBlockCalledFunctionReadsTypeofConstClient } from './memo-block-called-function-reads-typeof-const-client'
import { fixture as memoObjectBodyReadsTypeofConst } from './memo-object-body-reads-typeof-const'
import { fixture as memoObjectBodyReadsTypeofConstClient } from './memo-object-body-reads-typeof-const-client'
import { fixture as memoBlockReturnReadsTypeofConst } from './memo-block-return-reads-typeof-const'
import { fixture as memoBlockReturnReadsTypeofConstClient } from './memo-block-return-reads-typeof-const-client'
import { fixture as signalSeedReadsTypeofConst } from './signal-seed-reads-typeof-const'
import { fixture as signalSeedReadsTypeofConstClient } from './signal-seed-reads-typeof-const-client'
import { fixture as memoTypeofBlockReturn } from './memo-typeof-block-return'
import { fixture as memoTypeofBlockReturnClient } from './memo-typeof-block-return-client'
import { fixture as memoTypeofObjectMember } from './memo-typeof-object-member'
import { fixture as memoTypeofObjectMemberClient } from './memo-typeof-object-member-client'
import { fixture as constTypeofUnreadMember } from './const-typeof-unread-member'
import { fixture as memoTypeofBlockStatements } from './memo-typeof-block-statements'
import { fixture as memoTypeofBlockStatementsClient } from './memo-typeof-block-statements-client'
import { fixture as destructureDefaultSpreadConstSignalSeed } from './destructure-default-spread-const-signal-seed'
import { fixture as destructureDefaultSpreadConstSignalSeedClient } from './destructure-default-spread-const-signal-seed-client'
import { fixture as destructureDefaultSpreadConstChildProp } from './destructure-default-spread-const-child-prop'
import { fixture as destructureDefaultSpreadConstChildPropClient } from './destructure-default-spread-const-child-prop-client'
import { fixture as destructureDefaultSpreadMethodMemo } from './destructure-default-spread-method-memo'
import { fixture as destructureDefaultSpreadMethodMemoClient } from './destructure-default-spread-method-memo-client'
import { fixture as destructureDefaultSpreadStoredMethod } from './destructure-default-spread-stored-method'
import { fixture as destructureDefaultSpreadMethodText } from './destructure-default-spread-method-text'
import { fixture as destructureDefaultSpreadMethodTextClient } from './destructure-default-spread-method-text-client'
import { fixture as destructureDefaultSpreadInlineChildProp } from './destructure-default-spread-inline-child-prop'
import { fixture as destructureDefaultSpreadInlineChildPropClient } from './destructure-default-spread-inline-child-prop-client'
import { fixture as memoLengthPropSeededSignalShapes } from './memo-length-prop-seeded-signal-shapes'
import { fixture as emptyArrayCondition } from './empty-array-condition'
import { fixture as emptyArrayConditionShapes } from './empty-array-condition-shapes'
import { fixture as negatedEmptyArrayCondition } from './negated-empty-array-condition'
import { fixture as negatedEmptyArrayConditionShapes } from './negated-empty-array-condition-shapes'
import { fixture as negatedCompoundCondition } from './negated-compound-condition'
import { fixture as queryHref } from './query-href'
import { fixture as queryHrefSrc } from './query-href-src'
import { fixture as queryHrefTernary } from './query-href-ternary'
import { fixture as queryHrefTernaryUndefined } from './query-href-ternary-undefined'
import { fixture as queryHrefShorthandProp } from './query-href-shorthand-prop'
import { fixture as dateToLocaleLiteral } from './date-tolocale-literal'
import { fixture as dateToLocaleUnion } from './date-tolocale-union'
import { fixture as dateToLocaleDateStyle } from './date-tolocale-datestyle'
import { fixture as dateToLocaleNamedTz } from './date-tolocale-named-tz'
// #2277: the union- and object-typed catalogue extensions to the
// type-derived adversarial catalogue (`adversarial-catalog.ts`), mirroring
// the landed Date catalogue work above.
import { fixture as unionCatalogued } from './union-catalogued'
import { fixture as objectCatalogued } from './object-catalogued'
// Onboarding TSX-fidelity gaps (PR #2461): correct-output pins for
// #2460/#2463/#2464/#2465 plus one documented React divergence.
import { fixture as aliasedDestructuredProp } from './aliased-destructured-prop'
// Aliased prop's caller-facing key colliding with a same-named signal
// getter (#2525 — see the fixture's docstring).
import { fixture as aliasedPropSignalTagCollision } from './aliased-prop-signal-tag-collision'
import { fixture as selectValueSsr } from './select-value-ssr'
// #2466: the loop half of #2464's controlled-select SSR projection —
// `.map()`-rendered options get `selected` distributed against their own
// (per-row) value expression, feeding the same per-row reactive-attribute
// machinery `applyItem`/`applyOuter` already use.
import { fixture as selectLoopSelected } from './select-loop-selected'
// #2758: a value matching no option gets an explicit SSR "nothing
// selected" via a hidden placeholder option, instead of the browser's
// implicit first-option default that then disagreed with hydration.
import { fixture as selectValueNoMatchSsr } from './select-value-no-match-ssr'
import { fixture as selectValueMarkupLiteral } from './select-value-markup-literal'
import { fixture as spreadClosedRestMarkupFallback } from './spread-closed-rest-markup-fallback'
import { fixture as loopDestructureMarkupKey } from './loop-destructure-markup-key'
// Companion to the above: a `multiple` select already has no implicit
// default to disagree with, so the placeholder must NOT be injected there.
import { fixture as selectMultipleValueNoMatchSsr } from './select-multiple-value-no-match-ssr'
// Review follow-up: a value-less <option> (implicit textContent-as-value)
// mixed with literal/expression options must bail the placeholder, not
// silently drop out of the "no match" OR.
import { fixture as selectValueOmittedOptionSsr } from './select-value-omitted-option-ssr'
import { fixture as textareaValueSsr } from './textarea-value-ssr'
// #2756: the keyed-loop-row form of the same controlled-textarea SSR
// projection — the shape whose CLIENT row builder used to bake back the
// `value` attribute the shared IR marks `clientOnly`.
import { fixture as loopRowControlledTextarea } from './loop-row-controlled-textarea'
import { fixture as loopRowControlledInput } from './loop-row-controlled-input'
// #2754: a stateless `{...props}` forwarder — no reactive attribute on the
// host element, so the rest spread alone has to earn the slot id
// `applyRestAttrs` addresses.
import { fixture as statelessRestSpreadForward } from './stateless-rest-spread-forward'
import { fixture as signalEarlyReturn } from './signal-early-return'
// #2477: Record[key] class lookup keyed by a prop forwarded from a parent
// signal, on an if/else early-return branch's own root element — the
// ui/badge asChild shape. Pins the one-hop-const lookup lowering (SSR on
// every adapter) and the live-prop class update (CSR interactions).
import { fixture as branchRootPropAttr } from './branch-root-prop-attr'
// #3055 (`child-prop-mirror-attr-ssr`): the child-root prop mirror must
// write an attribute onto a child component's root only where the
// child's own render actually puts it there — a prop the child forwards
// via `{...rest}` keeps updating reactively; a prop it only consumes
// internally must never appear as an attribute, on SSR or after any
// number of reactive updates.
import { fixture as childPropRestForward } from './child-prop-rest-forward'
// #3057: sibling of the above — the forwarded prop starts `undefined` (SSR
// never renders the attribute at all), rather than cycling through
// `undefined` after already having rendered once.
import { fixture as childPropRestForwardUndefinedStart } from './child-prop-rest-forward-undefined-start'
import { fixture as zeroArgSignal } from './zero-arg-signal'
import { fixture as nullishSignalAttr } from './nullish-signal-attr'
import { fixture as nullishMemoAttr } from './nullish-memo-attr'
import { fixture as nullishOptionalMemberAttr } from './nullish-optional-member-attr'
import { fixture as nullishOptionalMemberMissingFieldAttr } from './nullish-optional-member-missing-field-attr'
import { fixture as nullishOptionalMemberFieldMatrix } from './nullish-optional-member-field-matrix'
import { fixture as nullishTernaryAttr } from './nullish-ternary-attr'
import { fixture as nullishTernaryFalseBranchAttr } from './nullish-ternary-false-branch-attr'
import { fixture as nullishSignalArithmeticMemo } from './nullish-signal-arithmetic-memo'
import { fixture as propSeededNullableSignalAttr } from './prop-seeded-nullable-signal-attr'
import { fixture as memberSeededNullableSignalAttr } from './member-seeded-nullable-signal-attr'
import { fixture as memberSeededNullableSignalAttrInline } from './member-seeded-nullable-signal-attr-inline'
import { fixture as memberSeededNullableSignalSharedType } from './member-seeded-nullable-signal-shared-type'
import { fixture as memberSeededNullableSignalSharedTypeNumber } from './member-seeded-nullable-signal-shared-type-number'
import { fixture as optionalChainReceiverForwardedChild } from './optional-chain-receiver-forwarded-child'
import { fixture as optionalChainReceiverPositions } from './optional-chain-receiver-positions'
import { fixture as propSeededNullableSignalChildProp } from './prop-seeded-nullable-signal-child-prop'
// Registry limitation `fragment-wrapped-conditional-return-branch-scope`:
// a conditional return whose default branch is fragment-wrapped — the
// `fragment-wrap` mutant shape as real source, with its own oracle rows.
import { fixture as conditionalReturnFragmentBranch } from './conditional-return-fragment-branch'
import { fixture as logicalAndZero } from './logical-and-zero'
// HTML element/attribute semantics checklist (state-carrying attributes)
import { fixture as controlledCheckboxChecked } from './controlled-checkbox-checked'
import { fixture as controlledRadioChecked } from './controlled-radio-checked'
import { fixture as detailsOpen } from './details-open'
import { fixture as dialogOpen } from './dialog-open'
import { fixture as progressMeterValue } from './progress-meter-value'
// #2677: the analyzer's destructured-parameter member-type gate widened to
// admit structural (array/object) shapes, not just primitives — a
// plain-object (non-array-wrapped) destructured prop with a nested array
// and a nested object property.
import { fixture as destructuredObjectPropNested } from './destructured-object-prop-nested'
// #2778: a .map() loop source that is a local const alias of a signal
// getter (`const items__alias = items`) rather than the getter called
// directly — the CSR template builder resolved the alias to the literal
// `undefined` instead of following it.
import { fixture as aliasedLoopSource } from './aliased-loop-source'
// #2859: a keyed .map() row whose badge text and class both derive from
// the row's own index — a same-key reorder must update both to the row's
// CURRENT position, not the position it was created at.
import { fixture as keyedLoopIndexReorder } from './keyed-loop-index-reorder'
// #2758 residue: an out-of-range controlled select's live selection differs
// across hydration (placeholder selected → nothing selected); browser-oracle
// twin of `select-value-no-match-ssr`.
import { fixture as selectOutOfRangeHydration } from './select-out-of-range-hydration'
import { fixture as signalOptionalInit } from './signal-optional-init'
// Minimal, component-agnostic repro of the `ref-effect-attr-state-ssr`
// registry entry: a `ref` mount callback writing an attribute the JSX
// never renders refuses with BF063. Its two escape twins: the attribute
// also rendered in JSX (`rewrite`), and a `/* @client */` ref
// (`client-directive`).
import { fixture as refMountAttr } from './ref-mount-attr'
import { fixture as refMountAttrRendered } from './ref-mount-attr-rendered'
import { fixture as refMountAttrClient } from './ref-mount-attr-client'
import { fixture as nestedPropSignalChildProp } from './nested-prop-signal-child-prop'
import { fixture as nestedPropMemberSignalSeed } from './nested-prop-member-signal-seed'
import { fixture as namedTypePropMemberSignalSeed } from './named-type-prop-member-signal-seed'
import { fixture as optionalObjectPropMemberSignalSeed } from './optional-object-prop-member-signal-seed'
import { fixture as propMemberLengthSignalSeed } from './prop-member-length-signal-seed'
import { fixture as embeddedPropMemberSignalSeed } from './embedded-prop-member-signal-seed'
import { fixture as componentRootClientScope } from './component-root-client-scope'
// #2859 follow-on: the same index-reorder shape, but with no per-row
// imperative content — stays on the lazy row graph instead of forcing eager.
import { fixture as lazyRowIndexReorder } from './lazy-row-index-reorder'
// #2868: a reactive conditional branch's own root tag collides with the
// enclosing loop's item param name — must not corrupt the tag on re-render.
import { fixture as condArmTagCollision } from './cond-arm-tag-collision'
import { fixture as condForwardedChildAttr } from './cond-forwarded-child-attr'
// #2760: a signal getter passed DIRECTLY (unwrapped) to a component prop —
// BF044 used to refuse this while the structurally identical object-literal
// wrapped form (`context-provider-nullish-object-fallback.ts`) passed silently.
import { fixture as componentPropBareGetter } from './component-prop-bare-getter'
// #2924 companion: the object-literal-wrapped form of the same
// bare-getter-as-component-prop shape.
import { fixture as componentPropGetterInObjectLiteral } from './component-prop-getter-in-object-literal'
// #2924 setter-symmetric case: a bare signal SETTER passed to a
// non-event-shaped component prop hits the identical template-scope gap.
import { fixture as componentPropBareSetter } from './component-prop-bare-setter'
// #2986: a module-top-level async `const` helper referenced from a
// component — the analyzer's module-level walk used to descend into the
// helper's own body and hoist its `await`-containing statement into a
// non-async scope, breaking the esbuild parse.
import { fixture as moduleHelperAsync } from './module-helper-async'
import { fixture as moduleConstArrowHelper } from './module-const-arrow-helper'
// #3000: the function-declaration analog of moduleConstArrowHelper above —
// a module-level `function` helper calling ANOTHER module-level `function`
// helper (not itself unsafe) must resolve through the same forward-
// reachability fixpoint, not the independent, over-conservative
// `functionReferencesDeclaredName` check that flagged any reference to a
// declared name (even a safe one) as unsafe.
import { fixture as moduleFunctionHelperChain } from './module-function-helper-chain'
import { fixture as moduleConstDestructureDefault } from './module-const-destructure-default'
import { fixture as moduleConstDefaultHydrate } from './module-const-default-hydrate'
import { fixture as moduleConstMemberKeyHydrate } from './module-const-member-key-hydrate'
import { fixture as moduleConstMemberReadHydrate } from './module-const-member-read-hydrate'
import { fixture as propsAliasHandlerHydrate } from './props-alias-handler-hydrate'
// #3012: the boolean-test-position companion of moduleConstArrowHelper /
// moduleFunctionHelperChain above — a module-scope helper called from
// inside a ternary's `test` (not `isValidElement`), pinning that the
// BF101 refusal is scoped by callee identity, not by structural position.
import { fixture as moduleHelperBoolcontextCall } from './module-helper-boolcontext-call'
// Opaque local accessor (`const label = makeLabel()`, `{label()}`): the
// reference runs it at render time, every DSL adapter silently lowers it to a
// bare variable lookup — registry entry `opaque-local-accessor-call`, with its
// `/* @client */` escape twin.
import { fixture as opaqueLocalAccessorCall } from './opaque-local-accessor-call'
import { fixture as opaqueLocalAccessorCallClient } from './opaque-local-accessor-call-client'
// Registry limitation `client-only-loop-in-static-loop`: a /* @client */
// nested .map() inside a static outer loop row, plus its whole-loop
// /* @client */ escape twin.
import { fixture as staticLoopClientOnlyNested } from './static-loop-client-only-nested'
import { fixture as staticLoopClientOnlyNestedClient } from './static-loop-client-only-nested-client'
import { fixture as staticLoopClientOnlyNestedPrecomputed } from './static-loop-client-only-nested-precomputed'
// The rest-bag-routed sibling of compositeRowChildComponent: a per-row value
// delivered through a prop the child captures only via `...rest`.
import { fixture as compositeRowChildRestBagProp } from './composite-row-child-rest-bag-prop'
import { fixture as compositeRowChildRestBagPropHoisted } from './composite-row-child-rest-bag-prop-hoisted'
// #3107: a .map() loop row calling a child component with a JSX element
// as `children`, where that element has its own reactive attributes.
// SSR is correct; the attributes never patch after a signal update — no
// diagnostic, silent. Registry limitation
// `loop-row-child-children-attrs-frozen`; quarantined in
// `fixture-hydrate-quarantine.ts` (fixture-only, per CLAUDE.md's
// "reproducible defect lands as a fixture" rule — not fixed here).
import { fixture as loopRowChildChildrenAttrs } from './loop-row-child-children-attrs'
// #3164: the same forwarded-JSX-children shape as `loopRowChildChildrenAttrs`
// above, but the forwarded children reference only the row's own item — no
// outer signal — and the loop's source array is a function-body-local
// const. Regression pin for go-template's array-source-scope fix.
import { fixture as loopRowChildChildrenFnScopeArray } from './loop-row-child-children-fn-scope-array'
// Fragment-rooted variants of `portal` / `loopRowChildChildrenAttrs`: the
// CSR-mount leg must reproduce SSR's scope shape — the SSR-portal owner
// marker (`bf-po`) on a fragment root's portaled element, and a stateless
// fragment-rooted loop-row child's comment scope (no `bf-s`).
import { fixture as portalFragmentRoot } from './portal-fragment-root'
import { fixture as loopRowFragmentRootChild } from './loop-row-fragment-root-child'
import { fixture as loopRowChildChildrenNestedShapes } from './loop-row-child-children-nested-shapes'
import { fixture as loopRowChildChildrenNestedReactiveProp } from './loop-row-child-children-nested-reactive-prop'
// The per-row twin of the fixture above (`<Mark tone={o.tone}>`), and the
// loop-body component's own row-independent reactive prop (`<Chip
// on={highlight()}>`) — both built once per loop by backends that construct
// a loop row's child components ahead of the rows.
import { fixture as loopRowChildChildrenNestedRowProp } from './loop-row-child-children-nested-row-prop'
import { fixture as loopRowChildChildrenOwnChildRowProp } from './loop-row-child-children-own-child-row-prop'
import { fixture as loopElementRowChildOwnChildRowPropShapes } from './loop-element-row-child-own-child-row-prop-shapes'
import { fixture as loopRowChildRestOwnChildRowProp } from './loop-row-child-rest-own-child-row-prop'
import { fixture as loopRowChildRestOwnChildRowPropClient } from './loop-row-child-rest-own-child-row-prop-client'
import { fixture as loopRowChildOwnChildRowPropPortal } from './loop-row-child-own-child-row-prop-portal'
import { fixture as loopRowChildOwnChildRowPropPositions } from './loop-row-child-own-child-row-prop-positions'
import { fixture as loopRowChildDependentDefaultRowProp } from './loop-row-child-dependent-default-row-prop'
import { fixture as jsxPropReadByDependentDefault } from './jsx-prop-read-by-dependent-default'
import { fixture as jsxPropDependentDefaultOverridden } from './jsx-prop-dependent-default-overridden'
import { fixture as loopRowChildChildrenOwnReactiveProp } from './loop-row-child-children-own-reactive-prop'
import { fixture as loopRowChildChildrenNestedIndexProp } from './loop-row-child-children-nested-index-prop'
import { fixture as loopRowChildChildrenInnerLoopShadow } from './loop-row-child-children-inner-loop-shadow'
import { fixture as loopRowChildChildrenHandler } from './loop-row-child-children-handler'
import { fixture as loopRowChildChildrenRef } from './loop-row-child-children-ref'
import { fixture as loopRowNestedChildChildrenHandler } from './loop-row-nested-child-children-handler'
import { fixture as loopElementRowNestedChildrenClick } from './loop-element-row-nested-children-click'
import { fixture as loopRowAddedChildren } from './loop-row-added-children'
import { fixture as staticLoopRowChildOwnSlot } from './static-loop-row-child-own-slot'
import { fixture as loopRowFragmentRootStaticHandler } from './loop-row-fragment-root-static-handler'
import { fixture as loopRowChildChildrenInnerLoopHandler } from './loop-row-child-children-inner-loop-handler'
import { fixture as loopRowChildChildrenInnerLoopComponent } from './loop-row-child-children-inner-loop-component'
import { fixture as signalLoopRowChildChildren } from './signal-loop-row-child-children'
import { fixture as signalLoopRowChildChildrenShapes } from './signal-loop-row-child-children-shapes'
import { fixture as signalLoopRowChildChildrenPropsObject } from './signal-loop-row-child-children-props-object'
import { fixture as signalLoopRowChildChildrenMemberSeed } from './signal-loop-row-child-children-member-seed'
import { fixture as signalLoopRowChildChildrenMemberSeedPropsObject } from './signal-loop-row-child-children-member-seed-props-object'
import { fixture as loopRowChildChildrenNestedPreambleProp } from './loop-row-child-children-nested-preamble-prop'
import { fixture as loopRowChildChildrenNestedRowVarShapes } from './loop-row-child-children-nested-row-var-shapes'
import { fixture as loopRowChildChildrenFilterCapturesRow } from './loop-row-child-children-filter-captures-row'
import { fixture as loopRowChildChildrenNestedRowVarLiteral } from './loop-row-child-children-nested-row-var-literal'
// The nested component's signal is seeded from a prop fallback
// (`createSignal(props.hl ?? true)`), and the row binds its fields by
// destructuring (`({ id, tone }) => …`).
import { fixture as loopRowChildChildrenNestedPropFallback } from './loop-row-child-children-nested-prop-fallback'
import { fixture as loopRowChildChildrenNestedDestructuredProp } from './loop-row-child-children-nested-destructured-prop'
// The row-reading component nested two levels deep (inside another
// component's children within the row child's forwarded children).
import { fixture as loopRowChildChildrenNestedDeepRowProp } from './loop-row-child-children-nested-deep-row-prop'
// A component loop row whose callback destructures the row param.
import { fixture as loopComponentRowDestructuredParam } from './loop-component-row-destructured-param'
import { fixture as loopComponentRowDestructuredParamShapes } from './loop-component-row-destructured-param-shapes'
// A `/* @client */` prop on a component nested in a loop-row child's forwarded children.
import { fixture as loopRowChildChildrenNestedClientProp } from './loop-row-child-children-nested-client-prop'
import { fixture as loopRowChildChildrenNestedClientRowProp } from './loop-row-child-children-nested-client-row-prop'
// A `/* @client */` row-reading prop on a component inside an element loop row.
import { fixture as loopElementRowChildClientRowProp } from './loop-element-row-child-client-row-prop'
// The UNTYPED twin of `loop-row-child-children-nested-shapes`: same forwarded-JSX-children shape,
// but the loop's source array is an unannotated object-literal const
// (#3178). Regression pin for go-template's untyped-object-array-const
// element-type synthesis.
import { fixture as loopRowChildChildrenUntypedArray } from './loop-row-child-children-untyped-array'
// Untyped object-literal loop arrays with no single row shape: pinned
// refusals on go-template (`untyped-loop-array-no-row-struct`), each with an
// explicit-element-type rewrite escape.
import { fixture as loopRowChildUntypedArrayNestedField } from './loop-row-child-untyped-array-nested-field'
import { fixture as loopRowChildUntypedArrayNestedFieldTyped } from './loop-row-child-untyped-array-nested-field-typed'
import { fixture as loopRowChildUntypedArrayMismatchedKeys } from './loop-row-child-untyped-array-mismatched-keys'
import { fixture as loopRowChildUntypedArrayMismatchedKeysTyped } from './loop-row-child-untyped-array-mismatched-keys-typed'
// A child inside a reactive conditional branch that is active at
// hydration must be initialized once, by its branch (it used to be
// initialized twice: its onMount listener double-counted and one instance
// survived the branch's removal). Found by the explore sweep's
// `child-listener-cleanup` scenario.
import { fixture as conditionalChildListenerCleanup } from './conditional-child-listener-cleanup'
import { fixture as fragmentChildInConditional } from './fragment-child-in-conditional'
// Fragment-root component: reactive attributes inside conditional branches
// that are direct children of the fragment (and a child given boolean props
// there) keep updating after a CSR mount and after hydration.
import { fixture as fragmentRootConditionalReactiveAttrs } from './fragment-root-conditional-reactive-attrs'
import { fixture as fragmentRootConditionalChildBoolProps } from './fragment-root-conditional-child-bool-props'
// The same lookup from a loop row that is itself a conditional.
import { fixture as loopItemConditionalReactiveAttrs } from './loop-item-conditional-reactive-attrs'
import { fixture as nestedChildNegatedProp } from './nested-child-negated-prop'
// Diamond propagation: one signal read through two memos by one effect.
// Regression test for glitch-free propagation — the effect runs once per
// write and never observes a half-updated memo pair (its `interactions`
// count the runs and the inconsistent ones in the DOM).
import { fixture as diamondPropagation } from './diamond-propagation'
// A child-component prop named like a handler but not one (`once`: `on` +
// lowercase) is reactive data at top level and in loop rows.
import { fixture as onPrefixedDataProp } from './on-prefixed-data-prop'
import { fixture as deferredChildPhrasingParent } from './deferred-child-phrasing-parent'
import { fixture as deferredChildTableSvgParent } from './deferred-child-table-svg-parent'
import { fixture as compositeRowChildRestrictedParent } from './composite-row-child-restricted-parent'
// A `ref`-callback `createPortal` on a keyed loop-row element (#3318): the
// row adopts the portaled element. Top-level, removal, static-array,
// branch-scoped and composite loop paths.
import { fixture as rowPortalRef } from './row-portal-ref'
import { fixture as rowPortalRefRemove } from './row-portal-ref-remove'
import { fixture as rowPortalRefStatic } from './row-portal-ref-static'
import { fixture as rowPortalRefBranch } from './row-portal-ref-branch'
import { fixture as rowPortalRefComposite } from './row-portal-ref-composite'
import { fixture as rowPortalRefScope } from './row-portal-ref-scope'
import { fixture as rowPortalRefContents } from './row-portal-ref-contents'
import { fixture as falsyRowClicks } from './falsy-row-clicks'
import { fixture as booleanStringifyPositions } from './boolean-stringify-positions'
import { fixture as booleanLogicalStringify } from './boolean-logical-stringify'
import { fixture as booleanLogicalStringifyDefaultAlias } from './boolean-logical-stringify-default-alias'
import { fixture as booleanLogicalStringifyDependentDefault } from './boolean-logical-stringify-dependent-default'
import { fixture as destructureDefaultChain } from './destructure-default-chain'
import { fixture as destructureDefaultExpression } from './destructure-default-expression'
import { fixture as destructureDefaultBody } from './destructure-default-body'
import { fixture as destructureDefaultReaders } from './destructure-default-readers'
import { fixture as destructureDefaultBodyChainOrder } from './destructure-default-body-chain-order'
import { fixture as destructureDefaultParamChainOrder } from './destructure-default-param-chain-order'
import { fixture as destructureDefaultArrayChild } from './destructure-default-array-child'
import { fixture as destructureDefaultArrayMemo } from './destructure-default-array-memo'
import { fixture as destructureDefaultBodyRenamed } from './destructure-default-body-renamed'
import { fixture as destructureDefaultParamRenamed } from './destructure-default-param-renamed'
import { fixture as destructureDefaultExplicitFalsy } from './destructure-default-explicit-falsy'
import { fixture as destructureDefaultLiteralSpelling } from './destructure-default-literal-spelling'
import { fixture as destructureDefaultLargeNumber } from './destructure-default-large-number'
import { fixture as destructureDefaultBodyRenamedComputedArray } from './destructure-default-body-renamed-computed-array'
import { fixture as destructureDefaultParamComputedArray } from './destructure-default-param-computed-array'
import { fixture as destructureDefaultParamInlinedArrayConst } from './destructure-default-param-inlined-array-const'
import { fixture as destructureDefaultParamInlinedConstPositions } from './destructure-default-param-inlined-const-positions'
import { fixture as destructureDefaultParamInlinedConstReactive } from './destructure-default-param-inlined-const-reactive'
import { fixture as destructureDefaultBodyInlinedConst } from './destructure-default-body-inlined-const'
import { fixture as destructureDefaultParamInlinedConstDefaultText } from './destructure-default-param-inlined-const-default-text'
import { fixture as destructureDefaultParamInlinedConstScope } from './destructure-default-param-inlined-const-scope'
import { fixture as destructureDefaultParamInlinedConstIdentity } from './destructure-default-param-inlined-const-identity'
import { fixture as destructureDefaultParamInlinedConstIdentityReads } from './destructure-default-param-inlined-const-identity-reads'
import { fixture as destructureDefaultParamInlinedConstMember } from './destructure-default-param-inlined-const-member'
import { fixture as destructureDefaultParamInlinedConstShapes } from './destructure-default-param-inlined-const-shapes'
import { fixture as destructureDefaultParamInlinedConstCall } from './destructure-default-param-inlined-const-call'
import { fixture as destructureDefaultParamMethodCall } from './destructure-default-param-method-call'
import { fixture as destructureDefaultParamArraySignalSeed } from './destructure-default-param-array-signal-seed'
import { fixture as destructureDefaultParamSharedModuleConst } from './destructure-default-param-shared-module-const'
import { fixture as loopRowKeyRelayParamDefault } from './loop-row-key-relay-param-default'
import { fixture as loopRowArrayLiteralChildProp } from './loop-row-array-literal-child-prop'
import { fixture as destructureDefaultParamInlinedConstScopeLate } from './destructure-default-param-inlined-const-scope-late'
import { fixture as destructureDefaultParamInlinedConstScopeSupplied } from './destructure-default-param-inlined-const-scope-supplied'
import { fixture as destructureDefaultParamInlinedConstScopeLateSupplied } from './destructure-default-param-inlined-const-scope-late-supplied'
import { fixture as destructureDefaultParamInlinedConstModuleDefault } from './destructure-default-param-inlined-const-module-default'
import { fixture as destructureDefaultArrayLiteral } from './destructure-default-array-literal'
import { fixture as destructureDefaultArrayLiteralBody } from './destructure-default-array-literal-body'
import { fixture as destructureDefaultNumberArrayLiteral } from './destructure-default-number-array-literal'
import { fixture as destructureDefaultBodyRenamedCallback } from './destructure-default-body-renamed-callback'
import { fixture as destructureDefaultBodyRenamedCallbackPositions } from './destructure-default-body-renamed-callback-positions'
import { fixture as destructureDefaultBodyRenamedCallbackChild } from './destructure-default-body-renamed-callback-child'
import { fixture as destructureDefaultBodyRenamedCallbackShadow } from './destructure-default-body-renamed-callback-shadow'
import { fixture as destructureDefaultBodyRenamedCallbackEarlier } from './destructure-default-body-renamed-callback-earlier'
import { fixture as destructureDefaultBodyRenamedCallbackMemo } from './destructure-default-body-renamed-callback-memo'
import { fixture as propsDestructureStraightLineReassign } from './props-destructure-straight-line-reassign'
import { fixture as propsDestructureStraightLineReassignDefault } from './props-destructure-straight-line-reassign-default'
import { fixture as destructureDefaultBodyMutatedMemo } from './destructure-default-body-mutated-memo'
import { fixture as bodyStatementWriteDirectRead } from './body-statement-write-direct-read'
import { fixture as bodyStatementWriteDirectReadClient } from './body-statement-write-direct-read-client'
import { fixture as bodyStatementWriteRewrite } from './body-statement-write-rewrite'
import { fixture as bodyStatementWriteChildProp } from './body-statement-write-child-prop'
import { fixture as bodyStatementWriteChildPropSpread } from './body-statement-write-child-prop-spread'
import { fixture as bodyStatementWriteChildPropSpreadClient } from './body-statement-write-child-prop-spread-client'
import { fixture as bodyStatementWriteChildPropClient } from './body-statement-write-child-prop-client'
import { fixture as bodyStatementWriteChildPropAlias } from './body-statement-write-child-prop-alias'
import { fixture as bodyStatementWriteChildPropMemo } from './body-statement-write-child-prop-memo'
import { fixture as bodyStatementWriteChildPropMemoChain } from './body-statement-write-child-prop-memo-chain'
import { fixture as bodyStatementWriteChildPropHandler } from './body-statement-write-child-prop-handler'
import { fixture as bodyStatementWriteChildPropEvent } from './body-statement-write-child-prop-event'
import { fixture as bodyStatementWriteChildPropEffect } from './body-statement-write-child-prop-effect'
import { fixture as bodyStatementWriteChildPropPrimitive } from './body-statement-write-child-prop-primitive'
import { fixture as bodyStatementWriteSiblingGetterSpread } from './body-statement-write-sibling-getter-spread'
import { fixture as bodyStatementWriteThroughHolder } from './body-statement-write-through-holder'
import { fixture as bodyStatementWriteReassignedPropAlias } from './body-statement-write-reassigned-prop-alias'
import { fixture as bodyStatementWriteCopiedClosureHolder } from './body-statement-write-copied-closure-holder'
import { fixture as bodyStatementReassignCompound } from './body-statement-reassign-compound'
import { fixture as bodyStatementReassignSeedOrder } from './body-statement-reassign-seed-order'
import { fixture as bodyStatementWriteAliasedClosureReassigned } from './body-statement-write-aliased-closure-reassigned'
import { fixture as bodyStatementWriteCopyReadLater } from './body-statement-write-copy-read-later'
import { fixture as bodyStatementWriteComputedMethodName } from './body-statement-write-computed-method-name'
import { fixture as bodyStatementWriteBlockShadowedCallback } from './body-statement-write-block-shadowed-callback'
import { fixture as bodyStatementWriteEarlierMemo } from './body-statement-write-earlier-memo'
import { fixture as bodyStatementWriteOtherPropsMember } from './body-statement-write-other-props-member'
import { fixture as destructureDefaultBodyRenamedCallbackMemoChain } from './destructure-default-body-renamed-callback-memo-chain'
import { fixture as destructureDefaultBodyRenamedCallbackSignal } from './destructure-default-body-renamed-callback-signal'
import { fixture as destructureDefaultBodyCallbackMemo } from './destructure-default-body-callback-memo'
import { fixture as memoLocalFunctionNamedLikeProp } from './memo-local-function-named-like-prop'
import { fixture as signalSeedLocalFunctionNamedLikeProp } from './signal-seed-local-function-named-like-prop'
import { fixture as memoModuleBindingNamedLikeProp } from './memo-module-binding-named-like-prop'
import { fixture as memoConstDeclaredAfterNamedLikeProp } from './memo-const-declared-after-named-like-prop'
import { fixture as localBindingsNamedLikeProps } from './local-bindings-named-like-props'
import { fixture as markupUninlinableLocalFunctionNamedLikeProp } from './markup-uninlinable-local-function-named-like-prop'
import { fixture as markupUninlinableLocalFunctionNamedLikePropClient } from './markup-uninlinable-local-function-named-like-prop-client'
import { fixture as memoUninlinableLocalFunctionNamedLikeProp } from './memo-uninlinable-local-function-named-like-prop'
import { fixture as memoUninlinableLocalFunctionNamedLikePropClient } from './memo-uninlinable-local-function-named-like-prop-client'
import { fixture as signalSeedUninlinableLocalFunctionNamedLikeProp } from './signal-seed-uninlinable-local-function-named-like-prop'
import { fixture as signalSeedUninlinableLocalFunctionNamedLikePropClient } from './signal-seed-uninlinable-local-function-named-like-prop-client'
import { fixture as markupLocalFunctionReadNamedLikeProp } from './markup-local-function-read-named-like-prop'
import { fixture as markupLocalFunctionReadBranchScope } from './markup-local-function-read-branch-scope'
import { fixture as markupLocalFunctionNamedLikeProp } from './markup-local-function-named-like-prop'
import { fixture as localFunctionHidesModuleFunction } from './local-function-hides-module-function'
import { fixture as signalSeedUninlinableLocalFunctionHidesModuleFunction } from './signal-seed-uninlinable-local-function-hides-module-function'
import { fixture as signalSeedUninlinableLocalFunctionHidesModuleFunctionClient } from './signal-seed-uninlinable-local-function-hides-module-function-client'
import { fixture as moduleFunctionReadsModuleBinding } from './module-function-reads-module-binding'
import { fixture as signalSeedConstFromUninlinableLocalFunction } from './signal-seed-const-from-uninlinable-local-function'
import { fixture as signalSeedConstFromUninlinableLocalFunctionClient } from './signal-seed-const-from-uninlinable-local-function-client'
import { fixture as signalSeedWrappedUninlinableLocalFunction } from './signal-seed-wrapped-uninlinable-local-function'
import { fixture as signalSeedWrappedUninlinableLocalFunctionClient } from './signal-seed-wrapped-uninlinable-local-function-client'
import { fixture as localFunctionCallThroughConstAndWrapper } from './local-function-call-through-const-and-wrapper'
import { fixture as loopRowNamedLikeUninlinableMemo } from './loop-row-named-like-uninlinable-memo'
import { fixture as destructureDefaultParamRenamedCallbackMemo } from './destructure-default-param-renamed-callback-memo'
import { fixture as destructureDefaultBodyCallback } from './destructure-default-body-callback'
import { fixture as destructureDefaultBodyCallbackShadow } from './destructure-default-body-callback-shadow'
import { fixture as destructureDefaultComputedScalar } from './destructure-default-computed-scalar'
import { fixture as destructureDefaultParamRenamedCallback } from './destructure-default-param-renamed-callback'
import { fixture as capturedMarkupEscaping } from './captured-markup-escaping'
import { fixture as optionalChainMethodCall } from './optional-chain-method-call'
import { fixture as optionalChainMethodLength } from './optional-chain-method-length'
import { fixture as objectSignalFieldLength } from './object-signal-field-length'
import { fixture as objectSignalFieldMemo } from './object-signal-field-memo'
import { fixture as objectSignalFieldChildProp } from './object-signal-field-child-prop'
import { fixture as objectSignalFractionalFieldSeed } from './object-signal-fractional-field-seed'
import { fixture as childNumberPropFraction } from './child-number-prop-fraction'
import { fixture as objectLengthPropertyFilter } from './object-length-property-filter'
// Static text directly adjacent to a conditional: no whitespace of the
// template's own between them (#3321).
import { fixture as textThenConditional } from './text-then-conditional'
import { fixture as textThenConditionalStatic } from './text-then-conditional-static'
import { fixture as conditionalThenText } from './conditional-then-text'
import { fixture as conditionalTextAdjacencyShapes } from './conditional-text-adjacency-shapes'
// A child component inside a row of a loop over a static literal array
// (registry: `static-literal-loop-component-row`), plus its escape twins.
import { fixture as staticLiteralLoopComponentInRow } from './static-literal-loop-component-in-row'
import { fixture as staticLiteralLoopComponentInRowClient } from './static-literal-loop-component-in-row-client'
import { fixture as staticLiteralLoopComponentInRowPrecomputed } from './static-literal-loop-component-in-row-precomputed'
// Component loop rows over an array prop keyed by the source row, not a
// child prop: a key field the child takes no prop for, a same-named child
// prop passed a different field, the row value of a string array, and their
// sibling shapes (same name and value, nested / numeric / destructured key,
// empty array).
import { fixture as loopRowChildKeyNotAProp } from './loop-row-child-key-not-a-prop'
import { fixture as loopRowChildKeyShadowedByProp } from './loop-row-child-key-shadowed-by-prop'
import { fixture as loopRowChildScalarRowKey } from './loop-row-child-scalar-row-key'
import { fixture as loopRowChildNumberRowProp } from './loop-row-child-number-row-prop'
import { fixture as loopRowChildScalarRowWrapper } from './loop-row-child-scalar-row-wrapper'
import { fixture as loopRowChildScalarRowWrapperNestedComponent } from './loop-row-child-scalar-row-wrapper-nested-component'
import { fixture as loopRowChildSharedWrapper } from './loop-row-child-shared-wrapper'
import { fixture as loopRowChildSharedWrapperNestedComponent } from './loop-row-child-shared-wrapper-nested-component'
import { fixture as loopRowChildPropNamedRowPlural } from './loop-row-child-prop-named-row-plural'
import { fixture as loopRowChildBodylessPropNamedRowPlural } from './loop-row-child-bodyless-prop-named-row-plural'
import { fixture as loopRowScalarMemberLength } from './loop-row-scalar-member-length'
import { fixture as loopUndefinedElement } from './loop-undefined-element'
import { fixture as absentOptionalPropClassAttr } from './absent-optional-prop-class-attr'
import { fixture as optionalChainSignalSeed } from './optional-chain-signal-seed'
import { fixture as optionalChainSignalSeedIndexAttr } from './optional-chain-signal-seed-index-attr'
import { fixture as optionalChainSignalSeedIndex } from './optional-chain-signal-seed-index'
import { fixture as memberReadOnLowPrecedenceConst } from './member-read-on-low-precedence-const'
import { fixture as signalSeedArrowParameterDefault } from './signal-seed-arrow-parameter-default'
import { fixture as signalSeedLocalCallMemberOnConditional } from './signal-seed-local-call-member-on-conditional'
import { fixture as loopRowChildAbsentOptionalFieldAttr } from './loop-row-child-absent-optional-field-attr'
import { fixture as loopRowAbsentOptionalMemberAttr } from './loop-row-absent-optional-member-attr'
import { fixture as loopRowAbsentOptionalMemberAttrSources } from './loop-row-absent-optional-member-attr-sources'
import { fixture as loopRowAbsentOptionalMemberAttrModuleConst } from './loop-row-absent-optional-member-attr-module-const'
import { fixture as loopRowAbsentOptionalMemberAttrModuleConstPrecomputed } from './loop-row-absent-optional-member-attr-module-const-precomputed'
import { fixture as loopRowAbsentOptionalMemberAttrModuleConstClient } from './loop-row-absent-optional-member-attr-module-const-client'
import { fixture as loopRowBooleanMemberAttr } from './loop-row-boolean-member-attr'
import { fixture as undefinedIdentifierNullish } from './undefined-identifier-nullish'
import { fixture as stringLengthUtf16Positions } from './string-length-utf16-positions'
import { fixture as loopRowChildKeyShapes } from './loop-row-child-key-shapes'
import { fixture as loopRowChildPropDestinations } from './loop-row-child-prop-destinations'
// Component loop rows over array props keyed by the index or by an
// expression of the row (and outer state), with and without forwarded
// children, and a boolean row key.
import { fixture as loopRowChildIndexKey } from './loop-row-child-index-key'
import { fixture as loopRowChildComputedKey } from './loop-row-child-computed-key'
import { fixture as loopRowChildConcatIndexKey } from './loop-row-child-concat-index-key'
import { fixture as stringNumberPlusConcatPositions } from './string-number-plus-concat-positions'
import { fixture as stringTypedBindingPlusConcat } from './string-typed-binding-plus-concat'
import { fixture as omittedOptionalRowFieldPlus } from './omitted-optional-row-field-plus'
import { fixture as loopRowChildChildrenIndexKey } from './loop-row-child-children-index-key'
import { fixture as loopRowChildChildrenComputedKey } from './loop-row-child-children-computed-key'
import { fixture as loopRowChildBooleanKey } from './loop-row-child-boolean-key'
import { fixture as loopRowChildOuterStateKey } from './loop-row-child-outer-state-key'
import { fixture as loopRowChildOuterStateKeyClient } from './loop-row-child-outer-state-key-client'
import { fixture as loopRowChildCallerRowsOuterStateKey } from './loop-row-child-caller-rows-outer-state-key'
import { fixture as loopRowChildCallerRowsOuterStateKeyClient } from './loop-row-child-caller-rows-outer-state-key-client'
import { fixture as loopRowChildLiteralItemKey } from './loop-row-child-literal-item-key'
// A component loop row with forwarded children over an array prop, and its
// sibling shapes (destructured prop, nested row field, row prop, empty /
// absent array, a sibling loop whose plural is the prop's name).
import { fixture as loopRowChildChildrenPropArray } from './loop-row-child-children-prop-array'
import { fixture as loopRowChildChildrenPropArrayShapes } from './loop-row-child-children-prop-array-shapes'
import { fixture as loopRowChildChildrenPropArraySiblingPlural } from './loop-row-child-children-prop-array-sibling-plural'
import { fixture as loopRowChildChildrenPropArraySiblingPluralShapes } from './loop-row-child-children-prop-array-sibling-plural-shapes'
import { fixture as loopRowChildRenamedRowsSiblingPlural } from './loop-row-child-renamed-rows-sibling-plural'
// A literal-initialized `const` read as a conditional's test (#3312).
import { fixture as constBooleanConditionalTest } from './const-boolean-conditional-test'
import { fixture as moduleConstBooleanConditionalTest } from './module-const-boolean-conditional-test'
import { fixture as constStringConditionalTest } from './const-string-conditional-test'
import { fixture as literalConstConditionalShapes } from './literal-const-conditional-shapes'
import { fixture as moduleConstLiteralArrayLoop } from './module-const-literal-array-loop'
import { fixture as functionConstLiteralArrayLoopParamNames } from './function-const-literal-array-loop-param-names'
import { fixture as moduleConstLiteralArrayLoopInRow } from './module-const-literal-array-loop-in-row'
import { fixture as moduleConstLiteralArrayLoopSignal } from './module-const-literal-array-loop-signal'
import { fixture as moduleConstLiteralArrayLoopShapes } from './module-const-literal-array-loop-shapes'
import { fixture as stringConstQuoteNewline } from './string-const-quote-newline'
import { fixture as stringConstCarriageReturn } from './string-const-carriage-return'
import { fixture as moduleConstArrayLiteralIndex } from './module-const-array-literal-index'
import { fixture as moduleConstArrayChildProp } from './module-const-array-child-prop'
import { fixture as moduleConstRecordChildProp } from './module-const-record-child-prop'
import { fixture as moduleConstObjectArrayChildProp } from './module-const-object-array-child-prop'
import { fixture as moduleConstEmptyArrayChildProp } from './module-const-empty-array-child-prop'
import { fixture as moduleConstArrayChildPropForwarded } from './module-const-array-child-prop-forwarded'
import { fixture as moduleConstArrayNegativeZero } from './module-const-array-negative-zero'
import { fixture as moduleConstMissingKey } from './module-const-missing-key'
import { fixture as moduleConstInheritedKey } from './module-const-inherited-key'
import { fixture as moduleConstInheritedKeyClient } from './module-const-inherited-key-client'
import { fixture as moduleConstInheritedKeyMemo } from './module-const-inherited-key-memo'
import { fixture as moduleConstInheritedKeyMemoChain } from './module-const-inherited-key-memo-chain'
import { fixture as moduleConstInheritedKeyMemoMixed } from './module-const-inherited-key-memo-mixed'
import { fixture as moduleConstInheritedKeyMemoClient } from './module-const-inherited-key-memo-client'
import { fixture as moduleConstInheritedKeyFunction } from './module-const-inherited-key-function'
import { fixture as moduleConstInheritedKeyFunctionDirect } from './module-const-inherited-key-function-direct'
import { fixture as moduleConstInheritedKeyFunctionNested } from './module-const-inherited-key-function-nested'
import { fixture as moduleConstInheritedKeyObjectMethod } from './module-const-inherited-key-object-method'
import { fixture as moduleConstInheritedKeyIife } from './module-const-inherited-key-iife'
import { fixture as moduleConstInheritedKeyFunctionClient } from './module-const-inherited-key-function-client'
import { fixture as moduleConstInheritedKeyRowShadow } from './module-const-inherited-key-row-shadow'
import { fixture as moduleConstInheritedKeyValueClient } from './module-const-inherited-key-value-client'
import { fixture as moduleConstInheritedKeyChildProp } from './module-const-inherited-key-child-prop'
import { fixture as moduleConstInheritedKeyChildPropClient } from './module-const-inherited-key-child-prop-client'
import { fixture as moduleConstInheritedKeyMemoMethod } from './module-const-inherited-key-memo-method'
import { fixture as moduleConstInheritedKeyMemoConst } from './module-const-inherited-key-memo-const'
import { fixture as moduleConstInheritedKeyMemoBlock } from './module-const-inherited-key-memo-block'
import { fixture as moduleConstInheritedKeySignalSeed } from './module-const-inherited-key-signal-seed'
import { fixture as moduleConstInheritedKeyObjectSafe } from './module-const-inherited-key-object-safe'
import { fixture as memoObjectConstArrowSiblingKey } from './memo-object-const-arrow-sibling-key'
import { fixture as memoModuleObjectConstArrowSiblingKey } from './memo-module-object-const-arrow-sibling-key'
import { fixture as moduleConstObjectSpreadLiteral } from './module-const-object-spread-literal'
import { fixture as moduleConstArraySpreadMemo } from './module-const-array-spread-memo'
import { fixture as moduleConstArraySpreadInPlace } from './module-const-array-spread-in-place'
import { fixture as moduleConstArraySpreadSignalSeed } from './module-const-array-spread-signal-seed'
import { fixture as moduleConstArraySpreadLoop } from './module-const-array-spread-loop'
import { fixture as moduleConstArraySpreadChildProp } from './module-const-array-spread-child-prop'
import { fixture as moduleConstArraySpreadObjectRows } from './module-const-array-spread-object-rows'
import { fixture as moduleConstArraySpreadUnresolved } from './module-const-array-spread-unresolved'
import { fixture as moduleConstArraySpreadUnresolvedClient } from './module-const-array-spread-unresolved-client'
import { fixture as moduleConstArraySpreadWholeSeed } from './module-const-array-spread-whole-seed'
import { fixture as moduleConstArraySpreadChildArrayProp } from './module-const-array-spread-child-array-prop'
import { fixture as moduleConstArrayMemberSignalSeed } from './module-const-array-member-signal-seed'
import { fixture as moduleConstObjectSpreadChainOverride } from './module-const-object-spread-chain-override'
import { fixture as moduleConstObjectSpreadUnresolvedCall } from './module-const-object-spread-unresolved-call'
import { fixture as moduleConstObjectSpreadUnresolvedMember } from './module-const-object-spread-unresolved-member'
import { fixture as moduleConstObjectSpreadUnresolvedLet } from './module-const-object-spread-unresolved-let'
import { fixture as moduleConstObjectSpreadUnresolvedArray } from './module-const-object-spread-unresolved-array'
import { fixture as moduleConstObjectSpreadUnresolvedLocal } from './module-const-object-spread-unresolved-local'
import { fixture as moduleConstObjectSpreadUnresolvedClient } from './module-const-object-spread-unresolved-client'
import { fixture as moduleConstObjectSpreadMember } from './module-const-object-spread-member'
import { fixture as moduleConstObjectSpreadOverrideAfter } from './module-const-object-spread-override-after'
import { fixture as moduleConstHelperCallInlined } from './module-const-helper-call-inlined'
import { fixture as moduleConstHelperCallSpreadInlined } from './module-const-helper-call-spread-inlined'
import { fixture as moduleConstHelperCallClient } from './module-const-helper-call-client'
import { fixture as moduleConstHelperCallChild } from './module-const-helper-call-child'
import { fixture as moduleConstHelperCallRuntimeAlias } from './module-const-helper-call-runtime-alias'
import { fixture as moduleHelperReadsModuleConst } from './module-helper-reads-module-const'
import { fixture as moduleHelperReadsModuleConstChain } from './module-helper-reads-module-const-chain'
import { fixture as moduleHelperReadsModuleConstValues } from './module-helper-reads-module-const-values'
import { fixture as moduleHelperReadsModuleConstBranchLoop } from './module-helper-reads-module-const-branch-loop'
import { fixture as moduleHelperReadsModuleConstInit } from './module-helper-reads-module-const-init'
import { fixture as moduleHelperReadsModuleConstShadowed } from './module-helper-reads-module-const-shadowed'
import { fixture as moduleHelperReadsModuleConstPropHidden } from './module-helper-reads-module-const-prop-hidden'
import { fixture as moduleHelperParamReadsModuleConst } from './module-helper-param-reads-module-const'
import { fixture as moduleFunctionReadsModuleConst } from './module-function-reads-module-const'
import { fixture as moduleConstIifeReadsModuleConst } from './module-const-iife-reads-module-const'
import { fixture as moduleConstIifeValues } from './module-const-iife-values'
import { fixture as moduleConstIifeLoopChildSeed } from './module-const-iife-loop-child-seed'
import { fixture as componentConstIife } from './component-const-iife'
import { fixture as componentConstIifeReadsWrittenProp } from './component-const-iife-reads-written-prop'
import { fixture as componentConstIifeReadsWrittenPropClient } from './component-const-iife-reads-written-prop-client'
import { fixture as componentConstIifeReadsConstNamedLikeLet } from './component-const-iife-reads-const-named-like-let'
import { fixture as componentConstIifeBlockBody } from './component-const-iife-block-body'
import { fixture as componentConstIifeBlockBodyClient } from './component-const-iife-block-body-client'
import { fixture as moduleConstIifeBlockBody } from './module-const-iife-block-body'
import { fixture as moduleConstIifeBlockBodyClient } from './module-const-iife-block-body-client'
import { fixture as moduleConstIifeWithArgument } from './module-const-iife-with-argument'
import { fixture as moduleConstIifeWithArgumentClient } from './module-const-iife-with-argument-client'
import { fixture as moduleConstIifeSamplingBody } from './module-const-iife-sampling-body'
import { fixture as moduleConstIifeReadNameWrittenInSwitch } from './module-const-iife-read-name-written-in-switch'
import { fixture as moduleConstIifeReadNameWrittenInSwitchClient } from './module-const-iife-read-name-written-in-switch-client'
import { fixture as componentConstIifeReturnsFunction } from './component-const-iife-returns-function'
import { fixture as componentConstIifeReturnsFunctionClient } from './component-const-iife-returns-function-client'
import { fixture as moduleLetNeverWrittenConstRead } from './module-let-never-written-const-read'
import { fixture as moduleLetReassignedConstReadText } from './module-let-reassigned-const-read-text'
import { fixture as moduleLetReassignedConstReadAttribute } from './module-let-reassigned-const-read-attribute'
import { fixture as moduleLetReassignedConstReadCondition } from './module-let-reassigned-const-read-condition'
import { fixture as moduleLetReassignedConstReadChain } from './module-let-reassigned-const-read-chain'
import { fixture as moduleLetReassignedConstReadObject } from './module-let-reassigned-const-read-object'
import { fixture as moduleLetReassignedConstReadControl } from './module-let-reassigned-const-read-control'
import { fixture as moduleLetReassignedConstReadComponentLet } from './module-let-reassigned-const-read-component-let'
import { fixture as moduleLetReassignedConstReadHandler } from './module-let-reassigned-const-read-handler'
import { fixture as moduleLetReassignedConstReadDelete } from './module-let-reassigned-const-read-delete'
import { fixture as moduleConstScalarMemberArgument } from './module-const-scalar-member-argument'
import { fixture as moduleLetReassignedConstReadDestructuringWrite } from './module-let-reassigned-const-read-destructuring-write'
import { fixture as moduleLetReassignedConstReadValuesAlias } from './module-let-reassigned-const-read-values-alias'
import { fixture as moduleConstSortedValues } from './module-const-sorted-values'
import { fixture as moduleLetReassignedConstReadReassignedAlias } from './module-let-reassigned-const-read-reassigned-alias'
import { fixture as moduleLetReassignedConstReadValuesCallback } from './module-let-reassigned-const-read-values-callback'
import { fixture as moduleLetReassignedConstReadPopulatedSlot } from './module-let-reassigned-const-read-populated-slot'
import { fixture as moduleLetReassignedConstReadAssignedDestination } from './module-let-reassigned-const-read-assigned-destination'
import { fixture as moduleLetReassignedConstReadExportedClass } from './module-let-reassigned-const-read-exported-class'
import { fixture as moduleLetReassignedConstReadMapKey } from './module-let-reassigned-const-read-map-key'
import { fixture as moduleLetReassignedConstReadAlias } from './module-let-reassigned-const-read-alias'
import { fixture as moduleLetReassignedConstReadEscape } from './module-let-reassigned-const-read-escape'
import { fixture as moduleLetReassignedConstReadChild } from './module-let-reassigned-const-read-child'
import { fixture as moduleConstPureReaders } from './module-const-pure-readers'
import { fixture as moduleLetUnwrittenArrayLoop } from './module-let-unwritten-array-loop'
import { fixture as moduleLetPushedArrayLoop } from './module-let-pushed-array-loop'
import { fixture as moduleLetReassignedArrayLoop } from './module-let-reassigned-array-loop'
import { fixture as moduleLetReassignedConstReadDestructuredAlias } from './module-let-reassigned-const-read-destructured-alias'
import { fixture as moduleLetUnwrittenNestedArrayLoop } from './module-let-unwritten-nested-array-loop'
import { fixture as moduleConstIifeWriteBody } from './module-const-iife-write-body'
import { fixture as moduleConstIifeWriteBodyClient } from './module-const-iife-write-body-client'
import { fixture as moduleConstIifeNestedCall } from './module-const-iife-nested-call'
import { fixture as moduleConstIifeNestedCallClient } from './module-const-iife-nested-call-client'
import { fixture as moduleConstIifeSamplingBodyClient } from './module-const-iife-sampling-body-client'
import { fixture as moduleConstObjectMemberSignalSeed } from './module-const-object-member-signal-seed'
import { fixture as componentHelperSignalChildProp } from './component-helper-signal-child-prop'
import { fixture as moduleHelperConstIdentity } from './module-helper-const-identity'
import { fixture as moduleConstLiteralIdentity } from './module-const-literal-identity'
import { fixture as constLiteralIdentityPositions } from './const-literal-identity-positions'
import { fixture as componentConstPropObjectIdentity } from './component-const-prop-object-identity'
import { fixture as moduleConstAliasIdentity } from './module-const-alias-identity'
import { fixture as moduleConstMemberAliasIdentity } from './module-const-member-alias-identity'
import { fixture as moduleConstObjectSpreadUnresolvedComputedProps } from './module-const-object-spread-unresolved-computed-props'
import { fixture as moduleConstObjectSpreadUnresolvedComputedLocal } from './module-const-object-spread-unresolved-computed-local'
import { fixture as moduleConstObjectSpreadUnresolvedComputedOptional } from './module-const-object-spread-unresolved-computed-optional'
import { fixture as moduleConstObjectSpreadUnresolvedComputedLoop } from './module-const-object-spread-unresolved-computed-loop'
import { fixture as moduleConstObjectSpreadUnresolvedComputedSignal } from './module-const-object-spread-unresolved-computed-signal'
import { fixture as moduleConstObjectSpreadUnresolvedComputedClient } from './module-const-object-spread-unresolved-computed-client'
import { fixture as undefinedLiteralElementPositions } from './undefined-literal-element-positions'
import { fixture as moduleConstArrayMethodCall } from './module-const-array-method-call'
import { fixture as localConstLiteralIndex } from './local-const-literal-index'
// Static text starting with `:` / `%` right after a ternary, or as a
// ternary branch — a template line the engine must not read as a line
// statement (#3311).
import { fixture as conditionalThenColonText } from './conditional-then-colon-text'
import { fixture as conditionalThenPercentText } from './conditional-then-percent-text'
import { fixture as conditionalBranchSigilText } from './conditional-branch-sigil-text'
import { fixture as styleObjectShorthand } from './style-object-shorthand'
import { fixture as clientHandlerKeywordProp } from './client-handler-keyword-prop'
import { fixture as childrenNamedLocalEscaped } from './children-named-local-escaped'
import { fixture as childrenNamedLoopRowEscaped } from './children-named-loop-row-escaped'
import { fixture as childrenChainedNullishFallbackEscaped } from './children-chained-nullish-fallback-escaped'
// A children read with a markup-looking text fallback (`??`, `||`, ternary)
// in each binding of the children prop (#3554).
import { fixture as childrenNullishTextFallback } from './children-nullish-text-fallback'
import { fixture as childrenNullishTextFallbackShapes } from './children-nullish-text-fallback-shapes'
import { fixture as childrenOrTextFallback } from './children-or-text-fallback'
import { fixture as childrenTernaryTextFallback } from './children-ternary-text-fallback'
import { fixture as childrenRenamedParam } from './children-renamed-param'
// The children prop renamed in a destructure under the other fallbacks and
// as a ternary's condition, a local named children bound to another prop,
// and const alias hops of the children prop (#3572).
import { fixture as childrenRenamedParamFallbackShapes } from './children-renamed-param-fallback-shapes'
import { fixture as childrenRenamedParamConditional } from './children-renamed-param-conditional'
import { fixture as childrenLocalBindsOtherProp } from './children-local-binds-other-prop'
import { fixture as childrenFallbackValueShapes } from './children-fallback-value-shapes'
import { fixture as childrenFallbackReactiveRead } from './children-fallback-reactive-read'
import { fixture as childrenFallbackConstRowShadow } from './children-fallback-const-row-shadow'
import { fixture as childrenBodyConstFallbackRead } from './children-body-const-fallback-read'
import { fixture as serverComponentProps } from './server-component-props'
import { fixture as serverComponentClientChild } from './server-component-client-child'
import { fixture as serverComponentAsyncClientChild } from './server-component-async-client-child'
import { fixture as serverComponentClientChildJsxChildren } from './server-component-client-child-jsx-children'
import { fixture as serverComponentToggledChildrenOpen } from './server-component-toggled-children-open'
import { fixture as serverComponentToggledChildrenClosed } from './server-component-toggled-children-closed'
import { fixture as serverComponentFragmentClientChild } from './server-component-fragment-client-child'
import { fixture as serverComponentFragmentRoot } from './server-component-fragment-root'
import { fixture as clientParentServerChild } from './client-parent-server-child'
import { fixture as unitRegionChildIndependentRoot } from './unit-region-child-independent-root'
import { fixture as unitPermanentChildIndependentRoot } from './unit-permanent-child-independent-root'
import { fixture as unitSameUnitChildKeepsHostLink } from './unit-same-unit-child-keeps-host-link'
import { fixture as scopeIdSlotChildren } from './scope-id-slot-children'
import { fixture as scopeIdKeyedLoop } from './scope-id-keyed-loop'
import { fixture as scopeIdIndexKeyLoop } from './scope-id-index-key-loop'
import { fixture as scopeIdUnkeyedLoop } from './scope-id-unkeyed-loop'
import { fixture as scopeIdNestedLoops } from './scope-id-nested-loops'
import { fixture as scopeIdDuplicateKeys } from './scope-id-duplicate-keys'
import { fixture as scopeIdRowKeyShapes } from './scope-id-row-key-shapes'
import { fixture as scopeIdEmptyRowKey } from './scope-id-empty-row-key'
import { fixture as scopeIdLoopThroughServerComponent } from './scope-id-loop-through-server-component'
import { fixture as scopeIdPermanentInRegion } from './scope-id-permanent-in-region'
import { fixture as scopeIdChildrenThroughRegionLayout } from './scope-id-children-through-region-layout'
import { fixture as scopeIdTwoRoots } from './scope-id-two-roots'
import { fixture as clientParentServerFragmentChild } from './client-parent-server-fragment-child'
import { fixture as clientParentServerGrandchild } from './client-parent-server-grandchild'
import { fixture as clientParentServerFragmentGrandchild } from './client-parent-server-fragment-grandchild'
import { fixture as childrenAliasHop } from './children-alias-hop'
import { fixture as childrenAliasHopFragmentRoot } from './children-alias-hop-fragment-root'
import { fixture as childrenRenamedBesideChildrenLocal } from './children-renamed-beside-children-local'
import { fixture as childrenAliasLoopShadow } from './children-alias-loop-shadow'
import { fixture as childrenAliasHopShadowedIntermediate } from './children-alias-hop-shadowed-intermediate'
import { fixture as constAliasHopLoopShadow } from './const-alias-hop-loop-shadow'
import { fixture as constAliasLoopShadowHydrate } from './const-alias-loop-shadow-hydrate'
import { fixture as constObjectChildPropIdentity } from './const-object-child-prop-identity'
import { fixture as constObjectPropIdentityHydrate } from './const-object-prop-identity-hydrate'
import { fixture as importedChildUnusedConstProp } from './imported-child-unused-const-prop'
import { fixture as signalConstObjectChildProp } from './signal-const-object-child-prop'
import { fixture as signalConstObjectChildPropArrayLoop } from './signal-const-object-child-prop-array-loop'
import { fixture as signalConstObjectChildPropNested } from './signal-const-object-child-prop-nested'
import { fixture as signalConstObjectChildPropShadow } from './signal-const-object-child-prop-shadow'
import { fixture as signalConstObjectChildPropShadowClient } from './signal-const-object-child-prop-shadow-client'
import { fixture as signalConstObjectChildPropShadowPrecomputed } from './signal-const-object-child-prop-shadow-precomputed'
import { fixture as signalConstObjectChildPropSpread } from './signal-const-object-child-prop-spread'
import { fixture as constAliasDefaultPropLoopShadow } from './const-alias-default-prop-loop-shadow'
import { fixture as constGetterReadLoopShadowed } from './const-getter-read-loop-shadowed'
import { fixture as moduleConstHopLoopShadow } from './module-const-hop-loop-shadow'
import { fixture as moduleConstShadowedByComponentConst } from './module-const-shadowed-by-component-const'
import { fixture as moduleConstShadowedByProp } from './module-const-shadowed-by-prop'
import { fixture as moduleConstMutatedObjectRead } from './module-const-mutated-object-read'
import { fixture as moduleConstMutatedObjectHiddenRead } from './module-const-mutated-object-hidden-read'
import { fixture as moduleLetHiddenRead } from './module-let-hidden-read'
import { fixture as moduleLetHandlerWriteHiddenRead } from './module-let-handler-write-hidden-read'
import { fixture as moduleLetBareHiddenRead } from './module-let-bare-hidden-read'
import { fixture as moduleLetInitializerHiddenRead } from './module-let-initializer-hidden-read'
import { fixture as moduleLetNameHiddenRead } from './module-let-name-hidden-read'
import { fixture as moduleLetSharedChainHiddenRead } from './module-let-shared-chain-hidden-read'
import { fixture as moduleLetConstReadsSharedHiddenRead } from './module-let-const-reads-shared-hidden-read'
import { fixture as moduleLetFunctionWriteHiddenRead } from './module-let-function-write-hidden-read'
import { fixture as moduleLetLogicalInitializerHiddenRead } from './module-let-logical-initializer-hidden-read'
import { fixture as moduleLetArrowInitializerHiddenRead } from './module-let-arrow-initializer-hidden-read'
import { fixture as moduleLetInitializerReadsModuleConst } from './module-let-initializer-reads-module-const'
import { fixture as moduleLetInitializerReadsModuleChain } from './module-let-initializer-reads-module-chain'
import { fixture as moduleLetInitializerReadsComponentConst } from './module-let-initializer-reads-component-const'
import { fixture as moduleLetHandlerWriteInitializerReadsModuleConst } from './module-let-handler-write-initializer-reads-module-const'
import { fixture as moduleLetConstReaderCallsModuleFunction } from './module-let-const-reader-calls-module-function'
import { fixture as moduleLetConstReaderReadsContextThroughFunction } from './module-let-const-reader-reads-context-through-function'
import { fixture as moduleConstShadowedBySignal } from './module-const-shadowed-by-signal'
import { fixture as moduleConstDeclaredAfterComponent } from './module-const-declared-after-component'
import { fixture as moduleConstDestructureDefaultComponentConst } from './module-const-destructure-default-component-const'
import { fixture as moduleConstShadowSiblingComponent } from './module-const-shadow-sibling-component'
import { fixture as moduleConstReadsGlobalNamedLikeProp } from './module-const-reads-global-named-like-prop'
import { fixture as moduleConstNamedLikeObjectProp } from './module-const-named-like-object-prop'
import { fixture as childrenNamedLoopRowKey } from './children-named-loop-row-key'
import { fixture as childrenLocalNullableAttr } from './children-local-nullable-attr'
import { fixture as childrenPreambleLocalEscaped } from './children-preamble-local-escaped'
import { fixture as filterPredicateShapeLoop } from './filter-predicate-shape-loop'
import { fixture as filterPredicateShapeLoopClient } from './filter-predicate-shape-loop-client'
import { fixture as stringLiteralUnionAliasShapes } from './string-literal-union-alias-shapes'
import { fixture as stringLiteralUnionAliasSignalSeeds } from './string-literal-union-alias-signal-seeds'
import { fixture as filterParamSigilInString } from './filter-param-sigil-in-string'
import { fixture as filterNestedCallbackReadsOuterParam } from './filter-nested-callback-reads-outer-param'
import { fixture as filterNestedCallbackReadsOuterParamClient } from './filter-nested-callback-reads-outer-param-client'
// A binding the component writes is never substituted at the write: a
// destructured prop written by handlers is an init local, and a `let`
// written only by handlers keeps its declared value in the template.
import { fixture as reassignedPropCounter } from './reassigned-prop-counter'
import { fixture as handlerWrittenLocals } from './handler-written-locals'
import { fixture as reassignedPropStateless } from './reassigned-prop-stateless'
// Callback parameters named `props` keep their own binding beside outer
// destructured-prop reads in the same scope.
import { fixture as loopParamNamedProps } from './loop-param-named-props'
import { fixture as loopParamNamedPropsMember } from './loop-param-named-props-member'
import { fixture as loopParamNamedPropsMemberPositions } from './loop-param-named-props-member-positions'
import { fixture as loopParamNamedPropsMemberPropsObject } from './loop-param-named-props-member-props-object'
import { fixture as loopParamNamedPropsSpreadCustomName } from './loop-param-named-props-spread-custom-name'
import { fixture as loopParamNamedPropsSpreadChild } from './loop-param-named-props-spread-child'
import { fixture as loopParamNamedPropsSpreadElement } from './loop-param-named-props-spread-element'
import { fixture as elementSpreadPropsInSignalLoopRow } from './element-spread-props-in-signal-loop-row'
import { fixture as elementSpreadRestInLoopRowShapes } from './element-spread-rest-in-loop-row-shapes'
import { fixture as loopKeyToString } from './loop-key-to-string'
import { fixture as loopKeyToStringNumberComponentRow } from './loop-key-to-string-number-component-row'
import { fixture as loopKeyToStringNumberComponentRowClient } from './loop-key-to-string-number-component-row-client'
import { fixture as signalArraySeedRowStruct } from './signal-array-seed-row-struct'
import { fixture as signalArrayPropFallbackSeed } from './signal-array-prop-fallback-seed'
import { fixture as signalArrayPropFallbackSeedDestructured } from './signal-array-prop-fallback-seed-destructured'
import { fixture as signalArrayPropFallbackSeedDefault } from './signal-array-prop-fallback-seed-default'
import { fixture as optionalMemberSignalSeedJsValue } from './optional-member-signal-seed-js-value'
import { fixture as explicitRowFieldPropStaysPresent } from './explicit-row-field-prop-stays-present'
import { fixture as defaultedArrayPropNullCoercion } from './defaulted-array-prop-null-coercion'

import type { JSXFixture } from '../src/types'

import { fixture as comboboxFormDemo } from './combobox-form-demo'
import { fixture as selectFormDemo } from './select-form-demo'
import { fixture as dataTableFilteringDemo } from './data-table-filtering-demo'
import { fixture as dataTableFilteringDemoClient } from './data-table-filtering-demo-client'
import { fixture as dataTableSelectionDemo } from './data-table-selection-demo'
import { fixture as staticNumberMemo } from './server-value-extra/server-value-extra-static-number-memo'
import { fixture as staticNumberSignal } from './server-value-extra/server-value-extra-static-number-signal'
import { fixture as staticSignalDependentMemo } from './server-value-extra/server-value-extra-static-signal-dependent-memo'
import { fixture as staticModuleMemberDependentMemo } from './server-value-extra/server-value-extra-static-module-member-dependent-memo'
import { fixture as staticChainedArithmetic } from './server-value-extra/server-value-extra-static-chained-arithmetic'
import { fixture as staticObjectSpread } from './server-value-extra/server-value-extra-static-object-spread'
import { fixture as staticObjectSpreadStyle } from './server-value-extra/server-value-extra-static-object-spread-style'
import { fixture as staticObjectMemoMember } from './server-value-extra/server-value-extra-static-object-memo-member'
import { fixture as staticObjectIdentityMemo } from './server-value-extra/server-value-extra-static-object-identity-memo'
import { fixture as staticObjectChildProp } from './server-value-extra/server-value-extra-static-object-child-prop'
import { fixture as staticModuleMemberChildProp } from './server-value-extra/server-value-extra-static-module-member-child-prop'
import { fixture as staticMatrixNamed } from './server-value-extra/server-value-extra-static-object-matrix-named'
import { fixture as staticMatrixInline } from './server-value-extra/server-value-extra-static-object-matrix-inline'
import { fixture as staticMatrixUntyped } from './server-value-extra/server-value-extra-static-object-matrix-untyped'
import { fixture as staticMatrixArray } from './server-value-extra/server-value-extra-static-object-matrix-array'
import { fixture as staticMatrixNullishMembers } from './server-value-extra/server-value-extra-static-object-matrix-nullish-members'
import { fixture as staticMatrixNestedObjects } from './server-value-extra/server-value-extra-static-object-matrix-nested-objects'
import { fixture as staticMatrixObjectWithArrayOfObjects } from './server-value-extra/server-value-extra-static-object-matrix-object-with-array-of-objects'
import { fixture as staticMatrixArrayOfArrays } from './server-value-extra/server-value-extra-static-object-matrix-array-of-arrays'
import { fixture as staticMatrixInferredArray } from './server-value-extra/server-value-extra-static-object-matrix-inferred-array'
import { fixture as staticMatrixEmptyEdges } from './server-value-extra/server-value-extra-static-object-matrix-empty-edges'
import { fixture as staticMatrixBooleansInRows } from './server-value-extra/server-value-extra-static-object-matrix-booleans-in-rows'
import { fixture as staticMatrixNullRows } from './server-value-extra/server-value-extra-static-object-matrix-null-rows'
import { fixture as staticMatrixCaseKeys } from './server-value-extra/server-value-extra-static-object-matrix-case-keys'
import { fixture as staticMatrixCaseKeysSpread } from './server-value-extra/server-value-extra-static-object-matrix-case-keys-spread'
import { fixture as staticMatrixCaseKeysForward } from './server-value-extra/server-value-extra-static-object-matrix-case-keys-forward'
import { fixture as staticInlineObjectChildProp } from './server-value-extra/server-value-extra-static-inline-object-child-prop'
import { fixture as earlierMemoSignal } from './server-value-extra/server-value-extra-earlier-memo-signal'
import { fixture as moduleObjectIdentity } from './server-value-extra/server-value-extra-module-object-identity'
import { fixture as moduleObjectIdentityClient } from './server-value-extra/server-value-extra-module-object-identity-client'
import { fixture as moduleObjectGetterAlias } from './server-value-extra/server-value-extra-module-object-getter-alias'
import { fixture as moduleObjectGetterAliasClient } from './server-value-extra/server-value-extra-module-object-getter-alias-client'
import { fixture as moduleLooseArrayEquality } from './server-value-extra/server-value-extra-module-loose-array-equality'
import { fixture as moduleLooseArrayEqualityClient } from './server-value-extra/server-value-extra-module-loose-array-equality-client'
import { fixture as moduleRecordIndexCompare } from './server-value-extra/server-value-extra-module-record-index-compare'
import { fixture as moduleRecordTruthiness } from './server-value-extra/server-value-extra-module-record-truthiness'
import { fixture as providerContext } from './server-value-extra/server-value-extra-provider-context'
import { fixture as providerContextClient } from './server-value-extra/server-value-extra-provider-context-client'
import { fixture as providerEmptyFilter } from './server-value-extra/server-value-extra-provider-empty-filter'
import { fixture as providerFieldRefusal } from './server-value-extra/server-value-extra-provider-field-refusal'
import { fixture as providerFieldSeed } from './server-value-extra/server-value-extra-provider-field-seed'
import { fixture as providerGetterRefusal } from './server-value-extra/server-value-extra-provider-getter-refusal'
import { fixture as providerGetterSeed } from './server-value-extra/server-value-extra-provider-getter-seed'
import { serverValueFixtures } from './server-value'
import { fixture as serverFilterAsync } from './server-value-component-const-filter-async'
import { fixture as serverFilterAsyncClient } from './server-value-component-const-filter-async-client'
import { fixture as serverFilterCapture } from './server-value-component-const-filter-capture'
import { fixture as destructuredPropCallbackCapture } from './destructured-prop-callback-capture'
import { fixture as serverFilterBuiltin } from './server-value-component-const-filter-builtin'
import { fixture as componentConstRenderAliasWrite } from './component-const-render-alias-write'
import { fixture as componentConstRenderAliasWriteClient } from './component-const-render-alias-write-client'
import { fixture as componentConstRenderDirectIdentity } from './component-const-render-direct-identity'
import { fixture as componentConstRenderDirectIdentityClient } from './component-const-render-direct-identity-client'
import { fixture as componentConstRenderHandlerIdentity } from './component-const-render-handler-identity'
import { fixture as componentConstRenderReferenceIdentity } from './component-const-render-reference-identity'
import { fixture as componentConstRenderReferenceIdentityClient } from './component-const-render-reference-identity-client'
import { fixture as componentConstRenderUndefined } from './component-const-render-undefined'
import { fixture as filterPredicateMemo } from './server-value-filter-predicate-memo'
import { fixture as filterPredicateMemoClient } from './server-value-filter-predicate-memo-client'

import { fixture as goRuleSignal } from './server-value-extra/server-value-extra-go-rule-signal'
import { fixture as goRuleMemo } from './server-value-extra/server-value-extra-go-rule-memo'
import { fixture as goRuleChildProp } from './server-value-extra/server-value-extra-go-rule-child-prop'
import { fixture as goRuleSignalRefusal } from './server-value-extra/server-value-extra-go-rule-signal-refusal'
import { fixture as goRuleMemoRefusal } from './server-value-extra/server-value-extra-go-rule-memo-refusal'
import { fixture as goRuleChildPropRefusal } from './server-value-extra/server-value-extra-go-rule-child-prop-refusal'
import { fixture as goRuleSignalRefusalClient } from './server-value-extra/server-value-extra-go-rule-signal-refusal-client'
import { fixture as goRuleMemoRefusalClient } from './server-value-extra/server-value-extra-go-rule-memo-refusal-client'
import { fixture as goRuleChildPropRefusalClient } from './server-value-extra/server-value-extra-go-rule-child-prop-refusal-client'
import { fixture as goRuleChildReadPropsObject } from './server-value-extra/server-value-extra-go-rule-child-read-props-object'
import { fixture as goRuleChildReadPropsObjectClient } from './server-value-extra/server-value-extra-go-rule-child-read-props-object-client'
import { fixture as goRuleChildReadBracket } from './server-value-extra/server-value-extra-go-rule-child-read-bracket'
import { fixture as goRuleChildReadBracketClient } from './server-value-extra/server-value-extra-go-rule-child-read-bracket-client'
import { fixture as goRuleChildReadRest } from './server-value-extra/server-value-extra-go-rule-child-read-rest'
import { fixture as goRuleChildReadRestClient } from './server-value-extra/server-value-extra-go-rule-child-read-rest-client'
import { fixture as goRuleChildReadDefault } from './server-value-extra/server-value-extra-go-rule-child-read-default'
import { fixture as goRuleChildReadDefaultClient } from './server-value-extra/server-value-extra-go-rule-child-read-default-client'
import { fixture as goRuleChildReadPassThrough } from './server-value-extra/server-value-extra-go-rule-child-read-pass-through'
import { fixture as goRuleChildReadPassThroughClient } from './server-value-extra/server-value-extra-go-rule-child-read-pass-through-client'
import { fixture as goRuleChildReadRename } from './server-value-extra/server-value-extra-go-rule-child-read-rename'
import { fixture as goRuleChildReadRenameClient } from './server-value-extra/server-value-extra-go-rule-child-read-rename-client'
import { fixture as goRuleChildReadLoop } from './server-value-extra/server-value-extra-go-rule-child-read-loop'
import { fixture as goRuleChildReadLoopClient } from './server-value-extra/server-value-extra-go-rule-child-read-loop-client'
import { fixture as goRuleEventLikeKey } from './server-value-extra/server-value-extra-go-rule-event-like-key'
import { fixture as callSiteForwardedOptional } from './server-value-extra/server-value-extra-go-rule-call-site-forwarded-optional'
import { fixture as callSiteForwardedOptionalClient } from './server-value-extra/server-value-extra-go-rule-call-site-forwarded-optional-client'
import { fixture as callSiteExplicitUndefined } from './server-value-extra/server-value-extra-go-rule-call-site-explicit-undefined'
import { fixture as callSiteExplicitUndefinedClient } from './server-value-extra/server-value-extra-go-rule-call-site-explicit-undefined-client'
import { fixture as callSiteMaybeMember } from './server-value-extra/server-value-extra-go-rule-call-site-maybe-member'
import { fixture as callSiteMaybeMemberClient } from './server-value-extra/server-value-extra-go-rule-call-site-maybe-member-client'
import { fixture as callSiteSpreadBeforeOverride } from './server-value-extra/server-value-extra-go-rule-call-site-spread-before-override'
import { fixture as callSiteBareAttribute } from './server-value-extra/server-value-extra-go-rule-call-site-bare-attribute'
import { fixture as callSiteSeedDefaultBypassed } from './server-value-extra/server-value-extra-go-rule-call-site-seed-default-bypassed'
import { fixture as callSiteEventCallback } from './server-value-extra/server-value-extra-go-rule-call-site-event-callback'
import { fixture as callSiteEventNamedFallback } from './server-value-extra/server-value-extra-go-rule-call-site-event-named-fallback'
import { fixture as callSiteEventNamedConditional } from './server-value-extra/server-value-extra-go-rule-call-site-event-named-conditional'
import { fixture as callSiteEventNamedBound } from './server-value-extra/server-value-extra-go-rule-call-site-event-named-bound'
import { fixture as callSiteEventNamedGetterFunction } from './server-value-extra/server-value-extra-go-rule-call-site-event-named-getter-function'
import { fixture as callSiteDefaultBypassValueFirst } from './server-value-extra/server-value-extra-go-rule-call-site-default-bypass-value-first'
import { fixture as callSiteDefaultBypassLabelFirst } from './server-value-extra/server-value-extra-go-rule-call-site-default-bypass-label-first'
import { fixture as callSiteDefaultRunsValueFirst } from './server-value-extra/server-value-extra-go-rule-call-site-default-runs-value-first'
import { fixture as callSiteDefaultRunsValueFirstClient } from './server-value-extra/server-value-extra-go-rule-call-site-default-runs-value-first-client'
import { fixture as callSiteDefaultRunsMarkerFirst } from './server-value-extra/server-value-extra-go-rule-call-site-default-runs-marker-first'
import { fixture as callSiteDefaultRunsMarkerFirstClient } from './server-value-extra/server-value-extra-go-rule-call-site-default-runs-marker-first-client'
import { fixture as callSiteDefaultChainBroken } from './server-value-extra/server-value-extra-go-rule-call-site-default-chain-broken'
import { fixture as callSiteDefaultChainRuns } from './server-value-extra/server-value-extra-go-rule-call-site-default-chain-runs'
import { fixture as callSiteDefaultChainRunsClient } from './server-value-extra/server-value-extra-go-rule-call-site-default-chain-runs-client'
import { fixture as callSiteSpread } from './server-value-extra/server-value-extra-go-rule-call-site-spread'
import { fixture as callSiteSpreadClient } from './server-value-extra/server-value-extra-go-rule-call-site-spread-client'
import { fixture as callSiteComputedRest } from './server-value-extra/server-value-extra-go-rule-call-site-computed-rest'
import { fixture as callSiteComputedRestClient } from './server-value-extra/server-value-extra-go-rule-call-site-computed-rest-client'
import { fixture as callSiteLoop } from './server-value-extra/server-value-extra-go-rule-call-site-loop'
import { fixture as callSiteConditional } from './server-value-extra/server-value-extra-go-rule-call-site-conditional'
import { fixture as callSiteConditionalClient } from './server-value-extra/server-value-extra-go-rule-call-site-conditional-client'
import { fixture as memoTypeofMethodCallProp } from './memo-typeof-method-call-prop'
import { fixture as memoMethodCallProp } from './memo-method-call-prop'
import { fixture as memoLiteralConstMethodLength } from './memo-literal-const-method-length'
import { fixture as signalSeedStringLiteralIndex } from './signal-seed-string-literal-index'
import { fixture as signalSeedHelperTofixed } from './signal-seed-helper-tofixed'
import { fixture as signalSeedDefaultedArrayPropLength } from './signal-seed-defaulted-array-prop-length'
import { fixture as signalSeedParamDefaultArrayPropLength } from './signal-seed-param-default-array-prop-length'
import { fixture as signalSeedParamDefaultArrayPropLengthClient } from './signal-seed-param-default-array-prop-length-client'
import { fixture as signalSeedArrayConstOverPropLength } from './signal-seed-array-const-over-prop-length'
import { fixture as memoStringConstLength } from './memo-string-const-length'
import { fixture as memoArrayConstMappedJoinLength } from './memo-array-const-mapped-join-length'
import { fixture as signalSeedModuleHelperConstMember } from './signal-seed-module-helper-const-member'
import { fixture as signalSeedModuleConstNamedLikePropNullish } from './signal-seed-module-const-named-like-prop-nullish'
import { fixture as memoObjectLiteralModuleConstMember } from './memo-object-literal-module-const-member'
import { fixture as memoObjectLiteralSpreadCall } from './memo-object-literal-spread-call'
import { fixture as memoTypeofMethodCallPropClient } from './memo-typeof-method-call-prop-client'
import { fixture as memoMethodCallPropClient } from './memo-method-call-prop-client'
import { fixture as memoLiteralConstMethodLengthClient } from './memo-literal-const-method-length-client'
import { fixture as signalSeedArrayConstOverPropLengthClient } from './signal-seed-array-const-over-prop-length-client'
import { fixture as signalSeedModuleHelperConstMemberClient } from './signal-seed-module-helper-const-member-client'
import { fixture as signalSeedHelperTofixedClient } from './signal-seed-helper-tofixed-client'
import { fixture as memoObjectLiteralSpreadUnresolvedCall } from './memo-object-literal-spread-unresolved-call'
import { fixture as componentConstChildrenFallbackModuleCallServer } from './component-const-children-fallback-module-call-server'
import { fixture as memoObjectLiteralSpreadUnresolvedCallClient } from './memo-object-literal-spread-unresolved-call-client'
import { fixture as memoPropsObjectMemberRead } from './memo-props-object-member-read'
import { fixture as memoPropsObjectMemberReadClient } from './memo-props-object-member-read-client'
import { fixture as memoPropsObjectChildInputRead } from './memo-props-object-child-input-read'
import { fixture as memoPropsObjectMixedMemberRead } from './memo-props-object-mixed-member-read'
import { fixture as childPropLiteralConstMethodCall } from './child-prop-literal-const-method-call'
import { fixture as childPropLiteralConstMethodCallClient } from './child-prop-literal-const-method-call-client'
import { fixture as signalSeedLiteralConstLabelBesideMethod } from './signal-seed-literal-const-label-beside-method'
import { fixture as signalSeedLiteralConstPropLabelBesideMethod } from './signal-seed-literal-const-prop-label-beside-method'
import { fixture as signalSeedLiteralConstPropLabelBesideMethodClient } from './signal-seed-literal-const-prop-label-beside-method-client'
import { fixture as signalSeedArrayLiteralLength } from './signal-seed-array-literal-length'
import { fixture as signalSeedArrayLiteralLengthArithmetic } from './signal-seed-array-literal-length-arithmetic'
import { fixture as signalSeedArrayLiteralLengthArithmeticClient } from './signal-seed-array-literal-length-arithmetic-client'
import { fixture as memoArrayLiteralLengthArithmetic } from './memo-array-literal-length-arithmetic'
import { fixture as literalConstMethodShorthandText } from './literal-const-method-shorthand-text'
import { fixture as literalConstMethodShorthandChildProp } from './literal-const-method-shorthand-child-prop'
import { fixture as literalConstGetterText } from './literal-const-getter-text'
import { fixture as componentConstMappedJoinRead } from './component-const-mapped-join-read'
import { fixture as memoArrayConstNullishMappedJoinLength } from './memo-array-const-nullish-mapped-join-length'
import { fixture as memoArrayConstNullishMappedJoinLengthClient } from './memo-array-const-nullish-mapped-join-length-client'
import { fixture as memoArrayConstOrMappedJoinLength } from './memo-array-const-or-mapped-join-length'
import { fixture as memoArrayConstOrMappedJoinLengthClient } from './memo-array-const-or-mapped-join-length-client'
import { fixture as literalConstMethodShorthandChildPropClient } from './literal-const-method-shorthand-child-prop-client'
import { fixture as memoTypeConcatLength } from './memo-type-concat-length'
import { fixture as memoTruthinessTernary } from './memo-truthiness-ternary'
import { fixture as memoTypeFilterIncludesJoin } from './memo-type-filter-includes-join'
import { fixture as memoTypeFilterSomeJoin } from './memo-type-filter-some-join'
import { fixture as memoTypeFilterSomeJoinClient } from './memo-type-filter-some-join-client'
import { fixture as memoTypeConcatIncludes } from './memo-type-concat-includes'
import { fixture as memoTypeObjectLiteralChain } from './memo-type-object-literal-chain'
import { fixture as memoTypeTernaryLength } from './memo-type-ternary-length'
import { fixture as memoTypeComparisonLength } from './memo-type-comparison-length'
import { fixture as memoTypeFilterRowsInComponents } from './memo-type-filter-rows-in-components'
import { fixture as memoTypeNullishLengthFallback } from './memo-type-nullish-length-fallback'
import { fixture as memoTypeMixedChoiceLength } from './memo-type-mixed-choice-length'
import { fixture as memoTypeNumberOfIncludes } from './memo-type-number-of-includes'
import { fixture as memoTypeBooleanReadsRenderNothing } from './memo-type-boolean-reads-render-nothing'
import { fixture as arrayConcatStringArgument } from './array-concat-string-argument'
import { fixture as memoObjectLiteralLengthMember } from './memo-object-literal-length-member'
import { fixture as memoFilteredModuleArrayRowFields } from './memo-filtered-module-array-row-fields'
import { fixture as signalSeedStringPropNamedSize } from './signal-seed-string-prop-named-size'
import { fixture as memoTypeJoinSeparatorIncludes } from './memo-type-join-separator-includes'
import { fixture as constTypeFilterJoinRead } from './const-type-filter-join-read'
import { fixture as componentConstMappedJoinReadClient } from './component-const-mapped-join-read-client'
import { fixture as constTypeFilterJoinReadClient } from './const-type-filter-join-read-client'
import { fixture as literalConstMethodShorthandTextClient } from './literal-const-method-shorthand-text-client'
import { fixture as literalConstGetterTextClient } from './literal-const-getter-text-client'
import { fixture as componentConstCallbackPositionReads } from './component-const-callback-position-reads'
import { fixture as componentConstCallbackPositionReadsClient } from './component-const-callback-position-reads-client'
import { fixture as componentConstCallbackFindRead } from './component-const-callback-find-read'
import { fixture as componentConstCallbackFindReadClient } from './component-const-callback-find-read-client'
import { fixture as componentConstCallbackChildProp } from './component-const-callback-child-prop'
import { fixture as componentConstCallbackChildPropClient } from './component-const-callback-child-prop-client'
import { fixture as componentConstCallbackProviderValue } from './component-const-callback-provider-value'
import { fixture as memoTypeFilteredBooleansJoin } from './memo-type-filtered-booleans-join'
import { fixture as memoTypeStringOfFilterJoin } from './memo-type-string-of-filter-join'
import { fixture as memoTypeBooleanSpelledThroughMemo } from './memo-type-boolean-spelled-through-memo'
import { fixture as memoTypeJoinedBooleans } from './memo-type-joined-booleans'
import { fixture as memoTypeNegatedLength } from './memo-type-negated-length'
import { fixture as memoTypeOptionalJoin } from './memo-type-optional-join'
import { fixture as memoTypeNullishOverElement } from './memo-type-nullish-over-element'
import { fixture as moduleCallMarkupStringPositions } from './module-call-markup-string-positions'
import { fixture as moduleCallMarkupStringSeed } from './module-call-markup-string-seed'
import { fixture as signalSeedFallbackCallReadByMemo } from './signal-seed-fallback-call-read-by-memo'
import { fixture as signalSeedFallbackCallCapturedByCallback } from './signal-seed-fallback-call-captured-by-callback'
import { fixture as memoObjectLiteralMemberReadOfSeed } from './memo-object-literal-member-read-of-seed'
import { fixture as memoTernaryOverArrayLiteralOfSeed } from './memo-ternary-over-array-literal-of-seed'
import { fixture as styleObjectMarkupSeedValue } from './style-object-markup-seed-value'
import { fixture as objectPropMemberTextChildShapes } from './object-prop-member-text-child-shapes'
import { fixture as booleanTextChildUnresolvedType } from './boolean-text-child-unresolved-type'
import { fixture as memoTypeNullishBooleanFallback } from './memo-type-nullish-boolean-fallback'
import { fixture as memoTypeNullishBooleanMemberConcat } from './memo-type-nullish-boolean-member-concat'
import { fixture as memoTypeNullishBooleanMemberTest } from './memo-type-nullish-boolean-member-test'
import { fixture as memoTypeNullishBooleanMemberLocal } from './memo-type-nullish-boolean-member-local'
import { fixture as objectPropMemberGetterAliasTextChild } from './object-prop-member-getter-alias-text-child'

export const jsxFixtures: JSXFixture[] = [
  comboboxFormDemo,
  selectFormDemo,
  dataTableFilteringDemo,
  dataTableFilteringDemoClient,
  dataTableSelectionDemo,
  staticNumberMemo,
  staticNumberSignal,
  staticSignalDependentMemo,
  staticModuleMemberDependentMemo,
  staticChainedArithmetic,
  staticObjectSpread,
  staticObjectSpreadStyle,
  staticObjectMemoMember,
  staticObjectIdentityMemo,
  staticObjectChildProp,
  staticModuleMemberChildProp,
  staticMatrixNamed,
  staticMatrixInline,
  staticMatrixUntyped,
  staticMatrixArray,
  staticMatrixNullishMembers,
  staticMatrixNestedObjects,
  staticMatrixObjectWithArrayOfObjects,
  staticMatrixArrayOfArrays,
  staticMatrixInferredArray,
  staticMatrixEmptyEdges,
  staticMatrixBooleansInRows,
  staticMatrixNullRows,
  staticMatrixCaseKeys,
  staticMatrixCaseKeysSpread,
  staticMatrixCaseKeysForward,
  staticInlineObjectChildProp,
  goRuleSignal,
  goRuleMemo,
  goRuleChildProp,
  goRuleSignalRefusal,
  goRuleMemoRefusal,
  goRuleChildPropRefusal,
  goRuleSignalRefusalClient,
  goRuleMemoRefusalClient,
  goRuleChildPropRefusalClient,
  goRuleChildReadPropsObject,
  goRuleChildReadPropsObjectClient,
  goRuleChildReadBracket,
  goRuleChildReadBracketClient,
  goRuleChildReadRest,
  goRuleChildReadRestClient,
  goRuleChildReadDefault,
  goRuleChildReadDefaultClient,
  goRuleChildReadPassThrough,
  goRuleChildReadPassThroughClient,
  goRuleChildReadRename,
  goRuleChildReadRenameClient,
  goRuleChildReadLoop,
  goRuleChildReadLoopClient,
  goRuleEventLikeKey,
  callSiteForwardedOptional,
  callSiteForwardedOptionalClient,
  callSiteExplicitUndefined,
  callSiteExplicitUndefinedClient,
  callSiteMaybeMember,
  callSiteMaybeMemberClient,
  callSiteSpreadBeforeOverride,
  callSiteBareAttribute,
  callSiteSeedDefaultBypassed,
  callSiteEventCallback,
  callSiteEventNamedFallback,
  callSiteEventNamedConditional,
  callSiteEventNamedBound,
  callSiteEventNamedGetterFunction,
  callSiteDefaultBypassValueFirst,
  callSiteDefaultBypassLabelFirst,
  callSiteDefaultRunsValueFirst,
  callSiteDefaultRunsValueFirstClient,
  callSiteDefaultRunsMarkerFirst,
  callSiteDefaultRunsMarkerFirstClient,
  callSiteDefaultChainBroken,
  callSiteDefaultChainRuns,
  callSiteDefaultChainRunsClient,
  callSiteSpread,
  callSiteSpreadClient,
  callSiteComputedRest,
  callSiteComputedRestClient,
  callSiteLoop,
  callSiteConditional,
  callSiteConditionalClient,
  earlierMemoSignal,
  moduleObjectIdentity,
  moduleObjectIdentityClient,
  moduleObjectGetterAlias,
  moduleObjectGetterAliasClient,
  moduleLooseArrayEquality,
  moduleLooseArrayEqualityClient,
  moduleRecordIndexCompare,
  moduleRecordTruthiness,
  providerContext,
  providerContextClient,
  providerEmptyFilter,
  providerFieldRefusal,
  providerFieldSeed,
  providerGetterRefusal,
  providerGetterSeed,
  ...serverValueFixtures,
  serverFilterAsync,
  serverFilterAsyncClient,
  serverFilterCapture,
  destructuredPropCallbackCapture,
  serverFilterBuiltin,
  componentConstRenderAliasWrite,
  componentConstRenderAliasWriteClient,
  componentConstRenderDirectIdentity,
  componentConstRenderDirectIdentityClient,
  componentConstRenderHandlerIdentity,
  componentConstRenderReferenceIdentity,
  componentConstRenderReferenceIdentityClient,
  componentConstRenderUndefined,
  filterPredicateMemo,
  filterPredicateMemoClient,
  conditionalSiblingRoots,
  templateLiteralStaticDelimiters,
  templateLiteralAttributeQuotes,
  templateLiteralAttributeEscape,
  templateLiteralTextEscape,
  counter,
  reactiveFactoryObjectReturn,
  counterShared,
  toggleShared,
  conditionalReturnButton,
  conditionalReturnLink,
  reactiveProps,
  propsReactivityComparison,
  destructuredPropsLive,
  bodyDestructuredPropsLive,
  bodyDestructuredPropDefaultRenamed,
  bodyDestructuredPropsObjectAlias,
  bodyDestructuredPropDefaultArrow,
  form,
  portal,
  todoApp,
  tagCloud,
  preambleCells,
  keyedRowBranchCall,
  keyedRowBranchPreamble,
  keyedRowBranchPreambleIndex,
  keyedRowBranchPreambleSignal,
  keyedRowBranchMethodCall,
  todoAppSsr,
  aiChat,
  button,
  // #1467 Phase 2b: basic interactive `site/ui` primitives.
  toggle,
  switchFixture,
  checkbox,
  input,
  textarea,
  label,
  kbd,
  radioGroup,
  accordion,
  tabs,
  dialog,
  popover,
  tooltip,
  select,
  dropdownMenu,
  combobox,
  command,
  pagination,
  dataTable,
  textEscape,
  // Priority 1: Core reactivity
  signalWithFallback,
  signalSeedAbsentOptionalPropAttr,
  signalSeedAbsentOptionalPropChild,
  signalSeedPropNullishPropFallback,
  signalSeedPropNullishPropFallbackDestructured,
  signalSeedRenamedDefaultBesideRawNullish,
  memoPropReadBesideSignalNullishSeed,
  memoPropReadBesideSignalNullishSeedDestructured,
  memoPropArithmeticBesideSignalNullishSeed,
  memoTemplateLiteralNillableProp,
  memoTemplateLiteralNillablePropDestructured,
  signalSeedDependentDefaultNullishLiteral,
  signalSeedDependentDefaultNullishLiteralBody,
  staticSeedUnresolvedLeftOr,
  signalSeedLocalHelperCall,
  signalDefaultFromJsx,
  controlledSignal,
  signalPropSameName,
  signalPropSameNameDerived,
  signalPropSameNameViaConst,
  signalPropSameNameViaConstDerived,
  memo,
  effect,
  multipleSignals,
  // Priority 2: Props and composition
  propsStatic,
  propsReactive,
  nestedElements,
  // Priority 3: Conditionals
  ternary,
  nestedTernary,
  nestedTernaryBareBranch,
  conditionPositionTernary,
  topLevelTernary,
  logicalAnd,
  conditionalClass,
  conditionalClassModulo,
  ifStatement,
  // Priority 4: Loops
  mapBasic,
  mapWithIndex,
  filterSimple,
  filterNestedCallbackPredicate,
  filterNestedCallbackPredicateClient,
  filterTypeofPredicate,
  filterTypeofPredicateClient,
  filterNestedFindPredicate,
  filterNestedFindPredicateClient,
  filterPredicateSignalAlias,
  filterPredicateRenamedProp,
  memoFilterPropCapture,
  memoFilterPropCaptureDestructured,
  callbackPropCaptureMethods,
  filterPredicatePropsMember,
  filterPredicateModulo,
  fillUnsupported,
  fillUnsupportedClient,
  componentSpreadRest,
  bodyDestructureConstObject,
  bodyDestructureRestProps,
  objectConstMemberRead,
  recordConstIndexText,
  recordConstIndexInheritedKey,
  recordConstIndexInheritedKeyClient,
  recordConstIndexEarlyReturn,
  constObjectSpread,
  constObjectSpreadLastWins,
  literalAttrBeforeSpread,
  attrSpreadKeyOverlap,
  literalBooleanAttrBeforeSpread,
  propsObjectBodyRestSpread,
  componentSpreadPropsThenExplicit,
  componentSpreadExplicitThenProps,
  componentSpreadPropsInLoopRow,
  componentRestSpreadInLoopRow,
  componentSpreadPropsInStaticLoopRow,
  componentSpreadPropsInStaticLoopRowScalars,
  componentSpreadPropsSubset,
  componentChildTemplateLiteralModuleLines,
  componentSpreadPropsRestBag,
  componentSpreadExplicitNull,
  componentSpreadExplicitNullPositions,
  componentSpreadExplicitUndefinedProp,
  componentPropUndefinedLiteralSpread,
  componentPropUndefinedLiteralPositions,
  componentSpreadForwardedAbsent,
  componentSpreadForwardedNull,
  componentSpreadForwardedReversedOrder,
  nullishOperandArithmeticMatrix,
  nullishOperandDivisionRemainder,
  omittedOptionalNumberElementAccess,
  childForwardedOmittedOptionalNumber,
  childForwardedOmittedOptionalNumberRelay,
  memoNullishOmittedLiteralUnionProp,
  childForwardedDefaultedOptionalProp,
  omittedOptionalElementAccessOperands,
  omittedOptionalNumberArithmetic,
  omittedOptionalNumberArithmeticDestructured,
  optionalNumberArithmeticMatrix,
  remainderNanOperand,
  remainderNegativeOperands,
  remainderFractionZeroDivisor,
  remainderNegativeZero,
  numberPropFractionSeedMemo,
  numberPropIntegralSeedMemo,
  numberPropFractionRemainder,
  numberPropFractionDefault,
  numberPropIndex,
  numberPropLargeInteger,
  numberPropIntegerArgs,
  numberRowKeyChildLoop,
  numberSynthRowKey,
  numberPreambleAlias,
  numberPropNamedLength,
  remainderNegativeZeroQuotient,
  computedIndexOwnKey,
  literalIndexOwnKey,
  untypedRowsLiteralKeyNestedObject,
  indexKeyCanonicalForm,
  indexKeyCanonicalFormCallback,
  indexReadPositions,
  indexReadMemberChain,
  relationalPositions,
  relationalOmittedNumberMemo,
  plusTostringPositions,
  plusBeyondSafeInteger,
  nilReadingPositions,
  omittedOptionalAttrTernaryRelational,
  nilReadingConcreteZero,
  nilReadingConcreteZeroRowField,
  plusBooleanBranchOperand,
  awaitsUndefinedPlusShapes,
  styleObjectNilProperty,
  undefNullArraySearch,
  undefNullDestructureDefault,
  destructureDefaultNullHydrate,
  destructureDefaultSharedArray,
  destructureDefaultSharedArrayRenamed,
  destructureDefaultSharedArrayClient,
  destructureDefaultSharedArrayRenamedClient,
  destructureDefaultEarlierAssignment,
  destructureDefaultEarlierAssignmentAlias,
  destructureDefaultEarlierAssignmentClient,
  destructureDefaultEarlierAssignmentEvent,
  destructureDefaultEarlierAssignmentHelper,
  destructureDefaultEarlierAssignmentLateHelper,
  destructureDefaultEarlierAssignmentRewrite,
  undefNullJsonStringify,
  undefNullJsonStringifyObjectMember,
  undefArrayElementSignalSeed,
  undefObjectMemberSignalSeed,
  undefSentinelShapedSeedData,
  undefSentinelSeedGetterAlias,
  objectEntriesTypedObjectSignal,
  nullableMemberSignalSeedDestructured,
  undefNullNonDivergingPositions,
  undefNullNumberCoercion,
  undefNullNumberCoercionTyped,
  undefNullOptionalChainResult,
  undefNullOptionalMethodArgs,
  undefNullRelational,
  undefNullRowFieldCoercion,
  undefNullSort,
  undefNullStrictEquality,
  undefNullStringCoercion,
  undefNullStringIncludes,
  indexReadExactKey,
  indexReadCapitalisedKeyOnly,
  remainderNegativeZeroString,
  remainderNegativeZeroConcat,
  remainderNegativeZeroJson,
  remainderNegativeZeroJsonPositions,
  jsonStringifyNumberSpelling,
  truthinessPositions,
  nullishPositions,
  numberLiteralPositions,
  nullishOptionalRowField,
  nullishMixedTypeZeroFallback,
  logicalValueChains,
  nullishValueChains,
  lazyFallbackNameCollision,
  jsonStringifyComparedStringProp,
  numberDivisionZeroDivisor,
  memoDivisionZeroDivisor,
  nonFinitePropHydrationPayload,
  nonFinitePropFragmentScopePayload,
  nonFiniteArrayPropHydrationPayload,
  nonFiniteObjectMemberPropHydrationPayload,
  objectPropMemberNonFiniteText,
  memoNumberOutputPositions,
  memoNumberOutputPositionsDestructured,
  unionPropZeroFallbackSignalSeed,
  unionPropZeroFallbackSignalSeedDestructured,
  storedBooleanValueOutputs,
  storedBooleanValueOutputsDestructured,
  loopRowUnionMemberAttr,
  loopRowUnionMemberAttrDestructured,
  objectPropMemberBooleanTextChild,
  nullishBooleanOutputPositions,
  nullishBooleanOutputPositionsDestructured,
  booleanTextChild,
  booleanTextChildDestructured,
  booleanValuePositions,
  booleanValuePositionsDestructured,
  logicalComparisonOutputPositions,
  logicalComparisonOutputPositionsDestructured,
  logicalMixedLeftOutput,
  logicalMixedLeftOutputDestructured,
  logicalMixedLeftNullish,
  logicalMixedLeftNullishDestructured,
  nullishConcreteFieldPositions,
  nullishConcreteFieldPositionsDestructured,
  logicalAndAbsentOptionalAttr,
  logicalAndAbsentOptionalAttrDestructured,
  jsonStringifyBooleanLiteral,
  jsonStringifyBooleanLiteralDestructured,
  unaryMinusCompoundOperand,
  unaryPlusCompoundOperand,
  omittedOptionalNumberNegation,
  omittedOptionalNullableNumberArithmetic,
  omittedOptionalNullableNumberRelational,
  omittedOptionalNumberRelational,
  omittedOptionalNumberUnaryPlus,
  omittedOptionalNullableNumberUnaryPlus,
  omittedOptionalStringRelational,
  omittedOptionalNullableStringRelational,
  omittedOptionalNullableNumberArithmeticDestructured,
  nullableNumberArithmeticDestructured,
  callbackIndexParam,
  callbackIndexParamClient,
  callbackNestedIndexParam,
  filterIndexParamLoop,
  filterIndexParamLoopClient,
  sortOpaqueComparator,
  sortOpaqueComparatorClient,
  mapOpaqueProjection,
  mapOpaqueProjectionClient,
  reduceNonliteralSeed,
  reduceNonliteralSeedClient,
  filterOpaquePredicate,
  filterOpaquePredicateClient,
  filterNativeNestedIndex,
  filterNativeNestedIndexClient,
  filterArrayMethodPredicate,
  filterArrayMethodPredicateClient,
  findTypeofPredicate,
  findTypeofPredicateClient,
  someTypeofPredicate,
  someTypeofPredicateClient,
  everyTypeofPredicate,
  everyTypeofPredicateClient,
  reduceTypeofBody,
  reduceTypeofBodyClient,
  reduceRightTypeofBody,
  reduceRightTypeofBodyClient,
  flatMapTypeofProjection,
  flatMapTypeofProjectionClient,
  flatMapExpressionBody,
  mapIfChainBody,
  mapSwitchFallthroughBody,
  mapPreambleBranchBody,
  mapArrayBuilderBody,
  mapArrayBuilderComponentChildren,
  mapArrayBuilderBodyClient,
  mapArrayBuilderEscaping,
  sortSimple,
  filterSortChain,
  mapNested,
  mapDynamicClass,
  lazyRowOuterClass,
  lazyRowOuterText,
  lazyRowIneligibleFallback,
  siblingMaps,
  fragmentLoopChildren,
  // Priority 5: Elements and attributes
  voidElements,
  dynamicAttributes,
  dataOnAttrDynamicValue,
  dataOnAttrValueShapes,
  dataUrlAttrDynamicValue,
  dataUrlAttrValueShapes,
  classVsClassname,
  styleAttribute,
  styleObjectStatic,
  styleObjectDynamic,
  styleObjectNumeric,
  styleObjectNumericSpread,
  // Priority 6: Advanced patterns
  fragment,
  fragmentConditional,
  loopItemConditional,
  clientOnly,
  clientOnlyLoop,
  clientOnlyLoopWithSiblingCond,
  eventHandlers,
  eventDelegationContainerHandler,
  defaultProps,
  untypedPropsReads,
  bareTextOptionalScalar,
  signalNamedLikeProp,
  signalNamedLikeRenamedProp,
  signalNamedLikeNumberProp,
  signalNamedLikePropPositions,
  signalNamedLikePropCaseFold,
  signalFromSameNamedPropRawRead,
  signalFromSameNamedPropRawReadKinds,
  signalFromSameNamedPropRawReadPositions,
  signalSeedNumberPropViaConstNullish,
  signalFromSameNamedPropRawReadUntyped,
  signalFromSameNamedPropRawReadElementAccess,
  signalFromSameNamedPropRawReadElementAccessUntyped,
  propsTemplateLiteralKeyRead,
  propsObjectNonPropsName,
  propsObjectNonPropsNameSpread,
  propsObjectNonPropsNameOperandTyping,
  propsObjectNonPropsNameRowBindingProps,
  memoNamedLikeProp,
  namespaceImportPrimitive,
  namespaceImportPrimitiveNamedEscape,
  nullishCoalescingText,
  nullishCoalescingDestructured,
  nullishCoalescingJsx,
  nullishCoalescingConditionOperand,
  optionalChainObjectCondition,
  optionalChainComputedCondition,
  optionalChainPunctuationCondition,
  optionalChainNumericKeyCondition,
  optionalComputedFilterPredicate,
  optionalComputedFilterPresence,
  optionalNestedObjectSignalSeed,
  signalPropSeedLogicalFallback,
  signalComputedPropSeed,
  signalComputedPropSeedAbsent,
  signalComputedCallSeed,
  signalComputedCallSeedDestructured,
  signalComputedSeedForwardedFraction,
  signalComputedSeedSiblingFallbacks,
  signalComputedSeedSiblingFallbacksDestructured,
  signalComputedSeedDefaultedAlias,
  signalComputedPropSeedConsumers,
  signalLiteralPropNameCollision,
  signalLiteralPropScalarCollision,
  signalLiteralPropObjectCollision,
  signalLiteralPropFractionalCollision,
  optionalChainLengthCondition,
  optionalChainLengthText,
  optionalChainLengthBareText,
  optionalChainLengthPresenceMatrix,
  optionalChainLengthStringReceiver,
  optionalChainLengthComposedReceiver,
  nullishCoalesceEmptyArray,
  nullishCoalesceArrayMatrix,
  memoDependencyLoopShadow,
  objectLiteralSignalSeedNullable,
  logicalOrJsx,
  branchSelfClosing,
  branchMap,
  branchLocalFilterJoin,
  returnLogicalAnd,
  returnLogicalOr,
  returnNullishCoalescing,
  returnMap,
  // Priority 7: Multi-file composition
  childComponent,
  componentPropOrUndefined,
  multiComponentModule,
  restSpreadChildAttrs,
  componentWithJsxChildren,
  counterButtons,
  nativeSelectSpreadChildren,
  multipleInstances,
  staticArrayChildren,
  staticArrayOfObjectsElementBody,
  staticArrayFromProps,
  staticArrayFromPropsClient,
  staticArrayFromPropsPrecomputed,
  staticArrayFromPropsWithComponent,
  staticArrayFromPropsWithComponentClient,
  staticArrayFromPropsWithComponentPrecomputed,
  nestedPropObjectArrayWithComponent,
  // Priority 8: CSR conformance
  booleanDynamicAttr,
  aliasedImportChildComponent,
  aliasedImportChildComponentLoop,
  childComponentInit,
  reservedWordChildSignal,
  childComponentRefProp,
  componentRowLoopPreambleHandler,
  childComponentRootScopePrefix,
  reactivePropBinding,
  localRecordUnionIndex,
  recordIndexLookup,
  recordIndexLookupViaChildProp,
  // Priority 9: Provider / Async (IR-kind coverage, #1252 Phase 0)
  contextProvider,
  contextProviderNullishObjectFallback,
  contextProviderComponentChildren,
  asyncBoundary,
  regionBoundary,
  regionAsChild,
  searchParamsFixture,
  searchParamsDerivedMemo,
  searchParamsDerivedMemoBare,
  searchParamsDerivedFilter,
  // Priority 10: Compiler stress catalog (#1244)
  style3Signals,
  jsxSpreadReactive,
  jsxSpreadMultiple,
  jsxSpreadStaticAndSpread,
  jsxSpreadRestProp,
  spreadOpenBagAttrNames,
  spreadOpenBagHonoRenamedKeys,
  spreadClosedRestAttrNames,
  spreadClosedRestAttrNamesOverlap,
  spreadOpenBagLiteralAliasBefore,
  spreadClosedRestLiteralAliasAfter,
  spreadOpenBagLiteralAliasAfter,
  spreadOpenBagLiteralOtherSpellingAfter,
  spreadOpenPropsObjectLiteralAliasAfter,
  spreadOpenBagBooleanValues,
  spreadClosedRestBooleanValues,
  spreadOpenBagLiteralRenamedElsewhere,
  spreadOpenBagLiteralCaseAlias,
  spreadClosedRestLiteralCaseAlias,
  spreadClosedRestNonAsciiKey,
  spreadClosedRestSvgCaseKeys,
  spreadClosedRestBooleanCaseKeys,
  spreadClosedRestObjectMemberKeys,
  spreadClosedRestBothCasesLaterWrite,
  spreadClosedRestClientLiteralAfter,
  spreadClosedRestRepeated,
  spreadClosedRestRepeatedOmitted,
  spreadClosedRestRepeatedPresent,
  spreadRecordPropBag,
  spreadBagUnsafeAttrNames,
  spreadRecordPropBagBooleanValue,
  spreadOpenObjectPropBag,
  spreadBodyRestRepeatedOmitted,
  spreadClosedRestRepeatedAfterBag,
  spreadClosedRestRepeatedLast,
  spreadClosedRestRepeatedBoth,
  spreadClosedRestThenBagRenamedKey,
  spreadClosedRestRepeatedAttrSpelledBagKey,
  spreadClosedRestRepeatedAroundBag,
  spreadOptionalBagLiteralBefore,
  restSpreadRootHydrationProps,
  propsObjectSpreadChildHydrationProps,
  restSpreadChildOverrideHydrationProps,
  objectSpreadBranchChild,
  objectSpreadLoopRowChild,
  objectSpreadPropChild,
  restAliasSpreadChild,
  openRestSpreadChildOmitsKeys,
  openBodyRestSpreadChildOmitsKeys,
  openRestSpreadChild,
  openBodyRestSpreadElement,
  elementSpreadPropsLoopRowLive,
  openRestSpreadChildChildren,
  propsObjectSpreadChildChildren,
  arrayTextChild,
  arrayTextChildShapes,
  arrayTextChildConst,
  arrayTextChildLoopRow,
  arrayTextChildState,
  arrayTextChildComponent,
  arrayTextChildMarkupItem,
  arrayTextChildInherited,
  arrayTextChildUnresolvedType,
  arrayTextChildAssertedType,
  arrayTextChildChildrenItem,
  stringTypedChildrenProp,
  arrayConstCallbackItem,
  arrayConstPropMethodItem,
  stringLiteralPhpTag,
  arrayTextChildTemplateLiteralItem,
  rawTextArrayMarkupItem,
  arrayTextChildMappedElement,
  arrayTextChildObjectItem,
  componentConstFilterRead,
  componentConstFilterReadClient,
  arrayTextChildUntyped,
  arrayTypedChildrenProp,
  rawTextArrayChild,
  childrenElementReadIntoState,
  childrenAbsentReadIntoState,
  childrenMarkupNullishSeed,
  childrenMarkupNullishMemo,
  childrenMarkupNullishSeedBindings,
  childrenParamDefaultNullishSeed,
  childrenBodyDefaultNullishSeed,
  childrenAbsentForwarded,
  childrenAttributeText,
  nullishSeedOverUnknownProp,
  childrenDynamicReadIntoState,
  childrenTextReadIntoState,
  receivedMarkupInAttribute,
  receivedMarkupInAttributeShapes,
  receivedMarkupInAttributeSpread,
  childrenTextInAttribute,
  childrenTextInAttributeTemplateLiteral,
  childrenForwardedIntoChildPropSeed,
  childrenForwardedIntoChildPropSeedForms,
  childrenForwardedIntoChildPropDelivered,
  childrenForwardedIntoChildPropPlain,
  loopRowRootComponent,
  loopRowRootComponentBranches,
  loopRowTransparentRoot,
  loopRowRootEmptyLead,
  loopRowConstantProps,
  childrenReadIntoStateForms,
  childrenReadIntoStateDelivered,
  childrenReadIntoStateShadowTransform,
  jsxPropLoopRowElementDynamic,
  jsxPropLoopRowComponentDynamic,
  jsxPropLoopRowSpreadRequired,
  jsxPropLoopRowElementSpreadOptional,
  jsxPropLoopRowComponentSpreadOptional,
  filterPredicateOnPrefixedProp,
  filterPredicateRenamedDestructuredProp,
  filterPredicateBlockShadowedProp,
  jsxSpreadPropsObject,
  taggedTemplateClassname,
  memberExpressionTag,
  arrowComponent,
  childrenListForwarded,
  childrenJsxExpression,
  fragmentWrappedChildrenJsxExpression,
  // #1310: rest destructure in .map() — Hono/CSR lowers via #1309,
  // Go/Mojo refuse the loop destructure shape with BF104.
  restDestructureObjectInMap,
  // #1244 catalog: rest spread back onto the root element. Same
  // adapter contract as the read-only variant above (Hono/CSR via
  // #1309, Go/Mojo BF104).
  restDestructureObjectSpreadInMap,
  restDestructureArrayInMap,
  restDestructureNestedInMap,
  // #2087 Phase A: fixed-binding (no-rest) destructure — array-index / nested.
  destructureArrayIndexInMap,
  destructureLengthInMap,
  destructureLengthBindingShapes,
  destructureLengthUntypedPrimitiveRow,
  destructureLengthUntypedRow,
  destructureLengthStringCharacter,
  objectValuesDestructuredRow,
  objectValuesNamedRow,
  objectKeysSecondParam,
  destructureLengthComponentRow,
  destructureLengthObjectRow,
  destructureLengthRowSources,
  destructureNestedObjectInMap,
  // #1448 Tier A — Array methods.
  arrayIncludes,
  arrayIndexOf,
  arrayLastIndexOf,
  arrayAt,
  arrayConcat,
  arraySlice,
  arraySliceCopy,
  arrayJoinDefault,
  arrayAtDefault,
  arrayConcatCopy,
  arrayReverse,
  arrayToReversed,
  arrayFlat,
  arrayFlatDepth,
  arrayFlatInfinity,
  arrayFlatMapField,
  arrayMapValueTemplate,
  arrayMapValueField,
  arrayMapFunctionReference,
  arrayFlatMapSelf,
  arrayFlatMapTuple,
  // #2094
  arrayFlatDynamicDepth,
  arrayFlatMapNestedMap,
  arrayFlatMapNestedFilterJoin,
  arrayFlatMapThisArg,
  // #1448 Tier A — String methods.
  stringToLowerCase,
  stringToUpperCase,
  stringTrim,
  stringIncludes,
  // #1448 Tier B — String methods.
  stringSplit,
  stringSplitLimit,
  stringStartsWith,
  stringStartsWithPosition,
  stringEndsWith,
  stringEndsWithPosition,
  stringReplace,
  stringRepeat,
  stringPadStart,
  stringPadEnd,
  // #1448 catalog parity — already-lowered Array methods.
  arrayJoin,
  arrayFind,
  arrayEvery,
  arraySome,
  arrayFindIndex,
  arrayFindLast,
  arrayFindLastIndex,
  // #1448 Tier B — sort / toSorted with structured comparator.
  arraySortFieldAsc,
  arraySortSelf,
  arraySortDefault,
  reduceSumField,
  reduceSumSelf,
  reduceConcat,
  reduceProduct,
  reduceRightConcat,
  arraySortFieldDesc,
  arraySortPrimitive,
  arraySortLocale,
  arraySortMultiKey,
  arraySortTernary,
  arrayToSorted,
  arraySortFnRef,
  arrayEntries,
  arrayKeys,
  arrayValues,
  // Priority 12: Edge-case sweep (adapter-coverage 炙り出し).
  falsyTextValues,
  jsxCommentChild,
  jsxTextWhitespace,
  unicodeText,
  htmlEntityText,
  arithmeticText,
  comparisonTernaryText,
  unaryNotBinding,
  stringConcatPlus,
  stringConcatPlusIdentifiers,
  stringConcatPlusRenamedProp,
  templateLiteralMultiInterp,
  optionalChainingProp,
  numberToFixed,
  mathMethods,
  mathRoundHalf,
  mathNumberOutput,
  stringLengthText,
  stringIndexMethods,
  undefinedMethodResultAttr,
  stringAtLoneSurrogate,
  stringIndexNonFinite,
  booleanAttrLiterals,
  camelcaseAttributes,
  staticAttrEscape,
  clientTemplateStaticDelimiters,
  jsxPropTemplateDelimiters,
  jsxPropNestedComponentPositions,
  jsxPropNestedComponentConditional,
  jsxPropNestedComponentForwarded,
  jsxPropLoopRow,
  staticChildQuotedKeys,
  svgAttributeNames,
  svgIcon,
  customElementTag,
  customElementChildLoopRow,
  fragmentRootConditionalLoopRow,
  dataAriaValues,
  attrTernaryTitle,
  logicalAndChain,
  emptyListBranch,
  adjacentConditionals,
  conditionalWrappingLoop,
  loopItemTernaryBareBranch,
  elseIfChain,
  inlineArrayMap,
  objectKeysStringType,
  loopIteratorPosition,
  loopIteratorPositionClient,
  loopIteratorUnusedPosition,
  loopIteratorPositionRecord,
  loopIteratorPositionRecordClient,
  loopIteratorUnusedPositionRecord,
  objectEntriesMap,
  objectEntriesPair,
  objectEntriesHole,
  arrayEntriesPair,
  arrayFilterEntriesKey,
  arrayFilterKeysKey,
  arrayKeysMap,
  callbackLiteralIndex,
  findFieldOperand,
  arrayFilterIndexKey,
  arrayEntriesSecondParam,
  mapKeyIndex,
  mapIndexHandler,
  nestedMapIndexKey,
  nestedLoopOuterBinding,
  nestedLoopTripleDepth,
  nestedLoopRefConst,
  staticNestedLoopRef,
  staticNestedLoopRefClient,
  staticNestedLoopRefPrecomputed,
  staticNestedLoopPlain,
  staticNestedLoopDepth2,
  staticNestedLoopShadowedParam,
  staticLoopConditional,
  staticLoopConditionalPrecomputed,
  staticLoopConditionalClient,
  staticLoopConditionalFunctionHelper,
  staticLoopConditionalRowIndependentHelper,
  staticLoopRowConditionalBranchSignal,
  staticLoopRowChildSignalProp,
  staticLoopRowChildSignalPropClient,
  staticLoopRowChildSignalPropPrecomputed,
  staticLoopRowClientConditional,
  clientConditionalElementArms,
  staticLoopItemConditional,
  staticLoopItemConditionalPrecomputed,
  staticLoopItemConditionalClient,
  staticLoopItemBooleanAttr,
  staticLoopItemBooleanAttrPrecomputed,
  staticLoopItemBooleanAttrClient,
  staticNestedLoopConditional,
  staticNestedLoopConditionalPrecomputed,
  staticNestedLoopConditionalClient,
  nestedLoopIndependentSignal,
  keyedLoopPureIndexReorder,
  ternaryTemplateLiteralBranch,
  nestedLoopOuterIndexReorder,
  svgInnerLoop,
  siblingLoopsKeyIsolation,
  conditionalReturnNull,
  returnNullGuard,
  returnNullGuardLoop,
  returnNullGuardScalar,
  returnNullGuardObject,
  conditionalReturnChain,
  jsxElementProp,
  jsxPropSpaceBetweenElements,
  jsxElementPropTernary,
  jsxElementPropArray,
  jsxElementPropChildrenEscape,
  jsxElementPropExplicitChildren,
  jsxElementPropNoChildren,
  childrenPassthroughNoChildren,
  childrenPassthroughRenamed,
  childrenNullishFallback,
  textareaRowBreakout,
  textareaRowBreakoutComposite,
  jsxElementPropFragmentConditional,
  jsxElementPropRenamedDestructure,
  jsxElementPropRestBagDynamic,
  jsxElementPropRestBagStatic,
  grandchildComposition,
  compositeRowChildComponent,
  compositeRowChildDerivedProp,
  compositeRowChildAliasedProp,
  loopPreambleAttrValue,
  loopPreambleTemplateLiteral,
  loopPreambleChainedFilter,
  loopRowStaticConditional,
  childPrimitiveProps,
  childStringPropLiteralLookalike,
  childStringPropLiteralLookalikePositions,
  childStringPropLiteralLookalikeRestBag,
  childUndeclaredPropDropped,
  childRestBagGeneratedFieldName,
  nestedArrowDestructuredCapture,
  nestedArrowDestructuredCaptureClient,
  memoReduceMapPropSeed,
  memoReduceMapPropSeedShapes,
  memoReduceParamShadowsNullableProp,
  restMemberTernary,
  restMemberTernaryShapes,
  componentRestSpreadExplicitOverride,
  componentClosedRestKeyOverride,
  componentOpenRestKeyOverride,
  restSpreadExplicitBeforeClosedRest,
  restBindingShadowedByLoopRow,
  bodyRestMemberRead,
  bodyDestructureRestNonPropsSource,
  bodyDestructureNonLiteralDefault,
  bodyDestructureNonIdentifierSource,
  propsNestedDestructureParam,
  propsNestedDestructureBody,
  bodyRestTakenKeyRead,
  bodyRestPropsNameShadowed,
  childUndeclaredPropWholePropsSpread,
  childInlineStringArrayProp,
  preWhitespace,
  tableDynamicRows,
  adjacentDynamicText,
  atSignBeforeDynamicText,
  atSignBeforeDynamicTextPropsObject,
  atSignBesideBrace,
  templateDelimiterStaticText,
  templateDelimiterContextualEscape,
  templateDelimiterContextualEscapePositions,
  templateDelimiterContextualEscapeBranch,
  urlAttrBranchBeforeValue,
  urlAttrBranchNumberValue,
  urlAttrBranchAbsentValue,
  attrBranchValueText,
  attrBranchRenderedChildren,
  handlerLiteralNumberArgument,
  handlerLiteralNumberInName,
  attrOmittedLiteralChoiceOfText,
  attrOmittedLiteralChoiceOfTextClient,
  urlAttrManyBranchesBeforeValue,
  urlAttrManyBranchesBeforeValueClient,
  attrTemplateLiteralOmittedByTernary,
  rawTextLiteralComment,
  rawTextLiteralCommentDropped,
  bareAttributeValue,
  bareScriptType,
  styleUrlBranchBeforeValue,
  dangerousInnerHtmlLiteralComment,
  attrNestedTernaryOmitted,
  attrOmittingTernaryAbsentProp,
  attrNullFirstTernaryArm,
  templateDelimiterContextualEscapeUrlStart,
  templateDelimiterContextualEscapeHandler,
  templateDelimiterContextualEscapeUrlNames,
  templateDelimiterContextualEscapeStyle,
  templateDelimiterContextualEscapeNested,
  contextualEscapeDynamicValue,
  contextualEscapeFilteredValue,
  styleScriptTextDynamic,
  rawTextHostDynamic,
  rawTextHostStyleScript,
  rawTextHostSvgStyle,
  foreignTitleSlot,
  foreignTitleBareText,
  foreignTitleMarkupChild,
  rawTextHostReactive,
  rawTextBackslashEscape,
  rawTextBackslashEscapeStatic,
  rawTextBackslashReactive,
  rawTextForeignContent,
  rawTextForeignContentReactive,
  rawTextSplitBoundary,
  rawTextSplitBoundaryReactive,
  rawTextSplitBoundaryStatic,
  rawTextStyleEscapeReactive,
  rawTextStyleScriptEscape,
  rawTextStyleScriptStatic,
  rawTextBraceDelimiterScript,
  rawTextBraceDelimiterStyle,
  rawTextBraceDelimiterScriptType,
  rawTextBraceDelimiterScriptTypeExpression,
  rawTextBraceDelimiterScriptTypeNonAscii,
  rawTextBraceDelimiterScriptSpread,
  scriptTypeOptional,
  scriptTypeConditional,
  scriptTypeSpread,
  scriptTypeProps,
  scriptTypeRest,
  scriptTypeLoop,
  rawTextHostAnnotationXml,
  rawTextHostAnnotationXmlSvg,
  rawTextHostAnnotationXmlEncodings,
  rawTextHostTextareaLeadingNewline,
  templateDelimiterStaticTextPropsObject,
  percentDelimiterStringLiteral,
  percentDelimiterStringLiteralPropsObject,
  memoChain,
  memoMultiStatementBlock,
  childPropFromPropsObject,
  memoTernaryComparisonTest,
  memoFunctionExpression,
  undefinedAlternateTernaryAttrTestQuestionMark,
  signalObjectField,
  nestedFragments,
  deepNesting,
  signalAttrAndText,
  selectOptionSelected,
  dangerousInnerHtml,
  dangerousInnerHtmlDynamic,
  dangerousInnerHtmlRawTextDynamic,
  dangerousInnerHtmlScriptTypeExpression,
  rawTextScriptComputedTypeDataBody,
  rawTextScriptRuntimeTypeDataBody,
  rawTextScriptSpreadTypeDataBody,
  rawTextScriptOverridableTypeDataBody,
  dangerousInnerHtmlScriptTypeNonAscii,
  dangerousInnerHtmlScriptTypeNonAsciiClient,
  multilineAttrValue,
  stringSlice,
  stringReplaceAll,
  stringReplacePatterns,
  stringTrimSided,
  loopParamShadowsOuterName,
  loopParamShadowsConstKey,
  filterWrapperPropsReachable,
  filterParamNameDiffers,
  loopParamShadowsRecordConst,
  callbackParamShadowsProp,
  mapDestructuredObjectBody,
  mapObjectLiteralBody,
  signalObjectSpreadInit,
  signalObjectSpreadInitClient,
  moduleConstArraySeed,
  moduleConstArraySeedNoGeneric,
  moduleConstLoopSource,
  moduleConstLoopSourceCopy,
  moduleConstMultilineTemplateLiteral,
  moduleConstMultilineTemplateLiteralPropsObject,
  moduleConstLoopSourceChildComponent,
  moduleConstLoopSourceComputed,
  moduleConstLoopSourceComputedClient,
  moduleConstLoopSourceComputedPrecomputed,
  loopParamShadowsRecordTemplateSpan,
  loopDestructuredParamCondition,
  nestedLoopTailContent,
  loopParamShadowsBoolProp,
  loopParamShadowsSpreadConst,
  loopParamShadowsArrayConst,
  arrayElementIndex,
  unloweredMethodCall,
  unloweredMethodCallPrecomputed,
  unloweredMethodCallClient,
  unloweredGlobalCall,
  unloweredGlobalCallPrecomputed,
  unloweredGlobalCallClient,
  computedConstRead,
  computedConstShadowsProp,
  computedConstShadowsPropPositions,
  computedLetShadowsPropReassigned,
  computedConstNullishMemoArithmetic,
  computedConstReadUnlowerable,
  computedConstReadUnlowerablePrecomputed,
  computedConstReadUnlowerableClient,
  computedConstLoopSourceParenthesized,
  computedConstLoopSourceParenthesizedPrecomputed,
  computedConstLoopSourceParenthesizedClient,
  dateMethodUncatalogued,
  dateClientRevival,
  numberTolocaleString,
  numberTolocaleStringClient,
  dateLoopRowMember,
  dateLoopRowMemberPrecomputed,
  dateLoopRowMemberClient,
  dateClientCatalogued,
  dateClientAttrCatalogued,
  dateCataloguedAttr,
  dateCatalogued,
  dateInheritedProp,
  dateInheritedPropIntersection,
  dateInheritedPropInlineIntersection,
  dateInheritedPropInlineIntersectionBaseLast,
  dateInheritedPropInlineIntersectionLiteral,
  dateInheritedPropInlineIntersectionDestructured,
  dateInheritedPropInlineIntersectionNested,
  dateInheritedPropInlineIntersectionExtends,
  dateIntersectionMember,
  dateIntersectionMemberInterface,
  dateIntersectionMemberDestructured,
  dateIntersectionMemberLiteralArm,
  intersectionMemberChildForward,
  intersectionMemberIndexSignature,
  inlineObjectPropIndexSignatureDestructured,
  intersectionMemberIndexSignatureDestructured,
  inlineObjectPropIndexSignatureNamedOwner,
  intersectionMemberIndexSignatureNamedOwner,
  intersectionMemberIndexSignatureArray,
  intersectionMemberMappedArm,
  intersectionMemberRecordArm,
  intersectionMemberGenericArm,
  inlineObjectPropIndexSignature,
  intersectionMemberScalars,
  intersectionMemberOptional,
  intersectionMemberArray,
  intersectionMemberNamedOwner,
  inlineObjectPropNullableMember,
  inlineObjectPropChildForward,
  dateParenthesizedMember,
  dateParenthesizedMemberNested,
  dateParenthesizedMemberDestructured,
  parenthesizedMemberArray,
  parenthesizedMemberGenericArray,
  dateParenthesizedMemberNullable,
  dateParenthesizedAliasBody,
  dateParenthesizedPropsType,
  dateParenthesizedPropsAlias,
  dateTolocaleUnionGrouped,
  dateInheritedPropParenthesized,
  dateIntersectionRefineBaseFirst,
  dateIntersectionRefineBaseLast,
  dateIntersectionNestedNarrowing,
  richPropClientRead,
  richPropPrecompute,
  formatDate,
  formatDateClient,
  createQueryInitial,
  createQueryOptionalInitial,
  createQueryRequestClientOnly,
  createQueryDerivedMemo,
  createQueryActionRead,
  createQueryActionReadClient,
  createMutationForm,
  createMutationRequestClientOnly,
  memoLengthPropSeededSignal,
  memoOverArrayConstLength,
  destructureDefaultSpreadConstLength,
  memoOverArrayConstShapes,
  memoOverArrayConstIndex,
  computedArrayConstRead,
  destructureDefaultSpreadConstLengthClient,
  destructureDefaultSpreadConstMemo,
  destructureDefaultSpreadConstMemoClient,
  destructureDefaultSpreadMemoBody,
  destructureDefaultSpreadMemoBodyClient,
  destructureDefaultSpreadConstSignalSeed,
  destructureDefaultSpreadConstSignalSeedClient,
  destructureDefaultSpreadConstChildProp,
  destructureDefaultSpreadConstChildPropClient,
  destructureDefaultSpreadMethodMemo,
  destructureDefaultSpreadMethodMemoClient,
  destructureDefaultSpreadStoredMethod,
  destructureDefaultSpreadMethodText,
  destructureDefaultSpreadMethodTextClient,
  destructureDefaultSpreadInlineChildProp,
  destructureDefaultSpreadInlineChildPropClient,
  memoLengthPropSeededSignalShapes,
  emptyArrayCondition,
  emptyArrayConditionShapes,
  negatedEmptyArrayCondition,
  negatedEmptyArrayConditionShapes,
  negatedCompoundCondition,
  queryHref,
  queryHrefSrc,
  queryHrefTernary,
  queryHrefTernaryUndefined,
  queryHrefShorthandProp,
  dateToLocaleLiteral,
  dateToLocaleUnion,
  dateToLocaleDateStyle,
  dateToLocaleNamedTz,
  unionCatalogued,
  objectCatalogued,
  aliasedDestructuredProp,
  aliasedPropSignalTagCollision,
  selectValueSsr,
  selectLoopSelected,
  selectValueNoMatchSsr,
  selectValueMarkupLiteral,
  spreadClosedRestMarkupFallback,
  loopDestructureMarkupKey,
  selectMultipleValueNoMatchSsr,
  selectValueOmittedOptionSsr,
  textareaValueSsr,
  signalEarlyReturn,
  branchRootPropAttr,
  childPropRestForward,
  childPropRestForwardUndefinedStart,
  zeroArgSignal,
  nullishSignalAttr,
  nullishMemoAttr,
  nullishOptionalMemberAttr,
  nullishOptionalMemberMissingFieldAttr,
  nullishOptionalMemberFieldMatrix,
  nullishTernaryAttr,
  nullishTernaryFalseBranchAttr,
  nullishSignalArithmeticMemo,
  propSeededNullableSignalAttr,
  memberSeededNullableSignalAttr,
  memberSeededNullableSignalAttrInline,
  memberSeededNullableSignalSharedType,
  memberSeededNullableSignalSharedTypeNumber,
  optionalChainReceiverForwardedChild,
  optionalChainReceiverPositions,
  propSeededNullableSignalChildProp,
  conditionalReturnFragmentBranch,
  logicalAndZero,
  controlledCheckboxChecked,
  controlledRadioChecked,
  detailsOpen,
  dialogOpen,
  progressMeterValue,
  destructuredObjectPropNested,
  loopPreambleConditionalReactive,
  fragmentRootKeyedLoopRow,
  fragmentRootNestedKeyedLoopRow,
  fragmentBodyKeyedLoopRow,
  loopRowControlledTextarea,
  loopRowControlledInput,
  statelessRestSpreadForward,
  aliasedLoopSource,
  keyedLoopIndexReorder,
  selectOutOfRangeHydration,
  signalOptionalInit,
  refMountAttr,
  refMountAttrRendered,
  portalFragmentRoot,
  loopRowFragmentRootChild,
  refMountAttrClient,
  nestedPropSignalChildProp,
  nestedPropMemberSignalSeed,
  namedTypePropMemberSignalSeed,
  optionalObjectPropMemberSignalSeed,
  propMemberLengthSignalSeed,
  embeddedPropMemberSignalSeed,
  componentRootClientScope,
  lazyRowIndexReorder,
  condArmTagCollision,
  condForwardedChildAttr,
  componentPropBareGetter,
  componentPropGetterInObjectLiteral,
  componentPropBareSetter,
  moduleHelperAsync,
  moduleConstArrowHelper,
  moduleFunctionHelperChain,
  moduleConstDestructureDefault,
  moduleConstDefaultHydrate,
  moduleConstMemberKeyHydrate,
  moduleConstMemberReadHydrate,
  propsAliasHandlerHydrate,
  moduleHelperBoolcontextCall,
  opaqueLocalAccessorCall,
  opaqueLocalAccessorCallClient,
  staticLoopClientOnlyNested,
  staticLoopClientOnlyNestedClient,
  staticLoopClientOnlyNestedPrecomputed,
  compositeRowChildRestBagProp,
  compositeRowChildRestBagPropHoisted,
  loopRowChildChildrenAttrs,
  loopRowChildChildrenFnScopeArray,
  loopRowChildChildrenNestedShapes,
  loopRowChildChildrenNestedReactiveProp,
  loopRowChildChildrenNestedRowProp,
  loopRowChildChildrenOwnChildRowProp,
  loopElementRowChildOwnChildRowPropShapes,
  loopRowChildRestOwnChildRowProp,
  loopRowChildRestOwnChildRowPropClient,
  loopRowChildOwnChildRowPropPortal,
  loopRowChildOwnChildRowPropPositions,
  loopRowChildDependentDefaultRowProp,
  jsxPropReadByDependentDefault,
  jsxPropDependentDefaultOverridden,
  loopRowChildChildrenOwnReactiveProp,
  loopRowChildChildrenNestedIndexProp,
  loopRowChildChildrenInnerLoopShadow,
  loopRowChildChildrenHandler,
  loopRowChildChildrenRef,
  loopRowNestedChildChildrenHandler,
  loopElementRowNestedChildrenClick,
  loopRowAddedChildren,
  staticLoopRowChildOwnSlot,
  loopRowFragmentRootStaticHandler,
  loopRowChildChildrenInnerLoopHandler,
  loopRowChildChildrenInnerLoopComponent,
  signalLoopRowChildChildren,
  signalLoopRowChildChildrenShapes,
  signalLoopRowChildChildrenPropsObject,
  signalLoopRowChildChildrenMemberSeed,
  signalLoopRowChildChildrenMemberSeedPropsObject,
  loopRowChildChildrenNestedPreambleProp,
  loopRowChildChildrenNestedRowVarShapes,
  loopRowChildChildrenFilterCapturesRow,
  loopRowChildChildrenNestedRowVarLiteral,
  loopRowChildChildrenNestedPropFallback,
  loopRowChildChildrenNestedDestructuredProp,
  loopRowChildChildrenNestedDeepRowProp,
  loopComponentRowDestructuredParam,
  loopComponentRowDestructuredParamShapes,
  loopRowChildChildrenNestedClientProp,
  loopRowChildChildrenNestedClientRowProp,
  loopElementRowChildClientRowProp,
  loopRowChildChildrenUntypedArray,
  loopRowChildUntypedArrayNestedField,
  loopRowChildUntypedArrayNestedFieldTyped,
  loopRowChildUntypedArrayMismatchedKeys,
  loopRowChildUntypedArrayMismatchedKeysTyped,
  conditionalChildListenerCleanup,
  fragmentChildInConditional,
  fragmentRootConditionalReactiveAttrs,
  fragmentRootConditionalChildBoolProps,
  loopItemConditionalReactiveAttrs,
  nestedChildNegatedProp,
  diamondPropagation,
  onPrefixedDataProp,
  deferredChildPhrasingParent,
  deferredChildTableSvgParent,
  compositeRowChildRestrictedParent,
  rowPortalRef,
  rowPortalRefRemove,
  rowPortalRefStatic,
  rowPortalRefBranch,
  rowPortalRefComposite,
  rowPortalRefScope,
  rowPortalRefContents,
  falsyRowClicks,
  booleanStringifyPositions,
  booleanLogicalStringify,
  booleanLogicalStringifyDefaultAlias,
  booleanLogicalStringifyDependentDefault,
  destructureDefaultChain,
  destructureDefaultExpression,
  destructureDefaultBody,
  destructureDefaultReaders,
  destructureDefaultBodyChainOrder,
  destructureDefaultParamChainOrder,
  destructureDefaultArrayChild,
  destructureDefaultArrayMemo,
  destructureDefaultBodyRenamed,
  destructureDefaultParamRenamed,
  destructureDefaultExplicitFalsy,
  destructureDefaultLiteralSpelling,
  destructureDefaultLargeNumber,
  destructureDefaultBodyRenamedComputedArray,
  destructureDefaultParamComputedArray,
  destructureDefaultParamInlinedArrayConst,
  destructureDefaultParamInlinedConstPositions,
  destructureDefaultParamInlinedConstReactive,
  destructureDefaultBodyInlinedConst,
  destructureDefaultParamInlinedConstDefaultText,
  destructureDefaultParamInlinedConstScope,
  destructureDefaultParamInlinedConstIdentity,
  destructureDefaultParamInlinedConstIdentityReads,
  destructureDefaultParamInlinedConstMember,
  destructureDefaultParamInlinedConstShapes,
  destructureDefaultParamInlinedConstCall,
  destructureDefaultParamMethodCall,
  destructureDefaultParamArraySignalSeed,
  destructureDefaultParamSharedModuleConst,
  loopRowKeyRelayParamDefault,
  loopRowArrayLiteralChildProp,
  destructureDefaultParamInlinedConstScopeLate,
  destructureDefaultParamInlinedConstScopeSupplied,
  destructureDefaultParamInlinedConstScopeLateSupplied,
  destructureDefaultParamInlinedConstModuleDefault,
  destructureDefaultArrayLiteral,
  destructureDefaultArrayLiteralBody,
  destructureDefaultNumberArrayLiteral,
  destructureDefaultBodyRenamedCallback,
  destructureDefaultBodyRenamedCallbackPositions,
  destructureDefaultBodyRenamedCallbackChild,
  destructureDefaultBodyRenamedCallbackShadow,
  destructureDefaultBodyRenamedCallbackEarlier,
  destructureDefaultBodyRenamedCallbackMemo,
  destructureDefaultBodyMutatedMemo,
  propsDestructureStraightLineReassign,
  propsDestructureStraightLineReassignDefault,
  bodyStatementWriteDirectRead,
  bodyStatementWriteDirectReadClient,
  bodyStatementWriteRewrite,
  bodyStatementWriteChildProp,
  bodyStatementWriteChildPropSpread,
  bodyStatementWriteChildPropSpreadClient,
  bodyStatementWriteChildPropClient,
  bodyStatementWriteChildPropAlias,
  bodyStatementWriteChildPropMemo,
  bodyStatementWriteChildPropMemoChain,
  bodyStatementWriteChildPropHandler,
  bodyStatementWriteChildPropEvent,
  bodyStatementWriteChildPropEffect,
  bodyStatementWriteChildPropPrimitive,
  bodyStatementWriteSiblingGetterSpread,
  bodyStatementWriteThroughHolder,
  bodyStatementWriteReassignedPropAlias,
  bodyStatementWriteCopiedClosureHolder,
  bodyStatementWriteAliasedClosureReassigned,
  bodyStatementReassignCompound,
  bodyStatementReassignSeedOrder,
  bodyStatementWriteCopyReadLater,
  bodyStatementWriteComputedMethodName,
  bodyStatementWriteBlockShadowedCallback,
  bodyStatementWriteEarlierMemo,
  bodyStatementWriteOtherPropsMember,
  destructureDefaultBodyRenamedCallbackMemoChain,
  destructureDefaultBodyRenamedCallbackSignal,
  destructureDefaultBodyCallbackMemo,
  memoLocalFunctionNamedLikeProp,
  signalSeedLocalFunctionNamedLikeProp,
  memoModuleBindingNamedLikeProp,
  memoConstDeclaredAfterNamedLikeProp,
  localBindingsNamedLikeProps,
  markupUninlinableLocalFunctionNamedLikeProp,
  markupUninlinableLocalFunctionNamedLikePropClient,
  memoUninlinableLocalFunctionNamedLikeProp,
  memoUninlinableLocalFunctionNamedLikePropClient,
  signalSeedUninlinableLocalFunctionNamedLikeProp,
  signalSeedUninlinableLocalFunctionNamedLikePropClient,
  markupLocalFunctionReadNamedLikeProp,
  markupLocalFunctionReadBranchScope,
  markupLocalFunctionNamedLikeProp,
  localFunctionHidesModuleFunction,
  signalSeedUninlinableLocalFunctionHidesModuleFunction,
  signalSeedUninlinableLocalFunctionHidesModuleFunctionClient,
  moduleFunctionReadsModuleBinding,
  signalSeedConstFromUninlinableLocalFunction,
  signalSeedConstFromUninlinableLocalFunctionClient,
  signalSeedWrappedUninlinableLocalFunction,
  signalSeedWrappedUninlinableLocalFunctionClient,
  localFunctionCallThroughConstAndWrapper,
  loopRowNamedLikeUninlinableMemo,
  destructureDefaultParamRenamedCallbackMemo,
  destructureDefaultBodyCallback,
  destructureDefaultBodyCallbackShadow,
  destructureDefaultComputedScalar,
  destructureDefaultParamRenamedCallback,
  capturedMarkupEscaping,
  optionalChainMethodCall,
  optionalChainMethodLength,
  objectSignalFieldLength,
  objectSignalFieldMemo,
  objectSignalFieldChildProp,
  objectSignalFractionalFieldSeed,
  childNumberPropFraction,
  objectLengthPropertyFilter,
  textThenConditional,
  textThenConditionalStatic,
  conditionalThenText,
  conditionalTextAdjacencyShapes,
  staticLiteralLoopComponentInRow,
  staticLiteralLoopComponentInRowClient,
  staticLiteralLoopComponentInRowPrecomputed,
  loopRowChildKeyNotAProp,
  loopRowChildKeyShadowedByProp,
  loopRowChildScalarRowKey,
  loopRowChildNumberRowProp,
  loopRowChildScalarRowWrapper,
  loopRowChildScalarRowWrapperNestedComponent,
  loopRowChildSharedWrapper,
  loopRowChildSharedWrapperNestedComponent,
  loopRowChildPropNamedRowPlural,
  loopRowChildBodylessPropNamedRowPlural,
  loopRowScalarMemberLength,
  loopUndefinedElement,
  absentOptionalPropClassAttr,
  loopRowChildAbsentOptionalFieldAttr,
  loopRowAbsentOptionalMemberAttr,
  loopRowAbsentOptionalMemberAttrSources,
  loopRowAbsentOptionalMemberAttrModuleConst,
  loopRowAbsentOptionalMemberAttrModuleConstPrecomputed,
  loopRowAbsentOptionalMemberAttrModuleConstClient,
  loopRowBooleanMemberAttr,
  undefinedIdentifierNullish,
  stringLengthUtf16Positions,
  loopRowChildKeyShapes,
  loopRowChildPropDestinations,
  loopRowChildIndexKey,
  loopRowChildComputedKey,
  loopRowChildConcatIndexKey,
  stringNumberPlusConcatPositions,
  stringTypedBindingPlusConcat,
  omittedOptionalRowFieldPlus,
  loopRowChildChildrenIndexKey,
  loopRowChildChildrenComputedKey,
  loopRowChildBooleanKey,
  loopRowChildOuterStateKey,
  loopRowChildOuterStateKeyClient,
  loopRowChildCallerRowsOuterStateKey,
  loopRowChildCallerRowsOuterStateKeyClient,
  loopRowChildLiteralItemKey,
  loopRowChildChildrenPropArray,
  loopRowChildChildrenPropArrayShapes,
  loopRowChildChildrenPropArraySiblingPlural,
  loopRowChildChildrenPropArraySiblingPluralShapes,
  loopRowChildRenamedRowsSiblingPlural,
  constBooleanConditionalTest,
  moduleConstBooleanConditionalTest,
  constStringConditionalTest,
  literalConstConditionalShapes,
  moduleConstLiteralArrayLoop,
  functionConstLiteralArrayLoopParamNames,
  moduleConstLiteralArrayLoopShapes,
  moduleConstLiteralArrayLoopSignal,
  moduleConstLiteralArrayLoopInRow,
  stringConstQuoteNewline,
  stringConstCarriageReturn,
  moduleConstArrayLiteralIndex,
  moduleConstArrayChildProp,
  moduleConstRecordChildProp,
  moduleConstObjectArrayChildProp,
  moduleConstEmptyArrayChildProp,
  moduleConstArrayChildPropForwarded,
  moduleConstArrayNegativeZero,
  moduleConstMissingKey,
  moduleConstInheritedKey,
  moduleConstInheritedKeyClient,
  moduleConstInheritedKeyMemo,
  moduleConstInheritedKeyMemoChain,
  moduleConstInheritedKeyMemoMixed,
  moduleConstInheritedKeyMemoClient,
  moduleConstInheritedKeyFunction,
  moduleConstInheritedKeyFunctionDirect,
  moduleConstInheritedKeyFunctionNested,
  moduleConstInheritedKeyObjectMethod,
  moduleConstInheritedKeyIife,
  moduleConstInheritedKeyFunctionClient,
  moduleConstInheritedKeyRowShadow,
  moduleConstInheritedKeyValueClient,
  moduleConstInheritedKeyChildProp,
  moduleConstInheritedKeyChildPropClient,
  moduleConstInheritedKeyMemoMethod,
  moduleConstInheritedKeyMemoConst,
  moduleConstInheritedKeyMemoBlock,
  moduleConstInheritedKeySignalSeed,
  moduleConstInheritedKeyObjectSafe,
  memoObjectConstArrowSiblingKey,
  memoModuleObjectConstArrowSiblingKey,
  moduleConstObjectSpreadLiteral,
  moduleConstArraySpreadMemo,
  moduleConstArraySpreadInPlace,
  moduleConstArraySpreadSignalSeed,
  moduleConstArraySpreadLoop,
  moduleConstArraySpreadChildProp,
  moduleConstArraySpreadObjectRows,
  moduleConstArraySpreadUnresolved,
  moduleConstArraySpreadUnresolvedClient,
  moduleConstArraySpreadWholeSeed,
  moduleConstArraySpreadChildArrayProp,
  moduleConstArrayMemberSignalSeed,
  moduleConstObjectSpreadChainOverride,
  moduleConstObjectSpreadUnresolvedCall,
  moduleConstObjectSpreadUnresolvedMember,
  moduleConstObjectSpreadUnresolvedLet,
  moduleConstObjectSpreadUnresolvedArray,
  moduleConstObjectSpreadUnresolvedLocal,
  moduleConstObjectSpreadUnresolvedClient,
  moduleConstObjectSpreadMember,
  moduleConstObjectSpreadOverrideAfter,
  moduleConstHelperCallInlined,
  moduleConstHelperCallSpreadInlined,
  moduleConstHelperCallClient,
  moduleConstHelperCallChild,
  moduleConstHelperCallRuntimeAlias,
  moduleHelperReadsModuleConst,
  moduleHelperReadsModuleConstChain,
  moduleHelperReadsModuleConstValues,
  moduleHelperReadsModuleConstBranchLoop,
  moduleHelperReadsModuleConstInit,
  moduleHelperReadsModuleConstShadowed,
  moduleHelperReadsModuleConstPropHidden,
  moduleHelperParamReadsModuleConst,
  moduleFunctionReadsModuleConst,
  moduleConstIifeReadsModuleConst,
  moduleConstIifeValues,
  moduleConstIifeLoopChildSeed,
  componentConstIife,
  componentConstIifeReadsWrittenProp,
  componentConstIifeReadsWrittenPropClient,
  componentConstIifeReadsConstNamedLikeLet,
  componentConstIifeBlockBody,
  componentConstIifeBlockBodyClient,
  moduleConstIifeBlockBody,
  moduleConstIifeBlockBodyClient,
  moduleConstIifeWithArgument,
  moduleConstIifeWithArgumentClient,
  moduleConstIifeSamplingBody,
  moduleConstIifeReadNameWrittenInSwitch,
  moduleConstIifeReadNameWrittenInSwitchClient,
  componentConstIifeReturnsFunction,
  componentConstIifeReturnsFunctionClient,
  moduleLetNeverWrittenConstRead,
  moduleLetReassignedConstReadText,
  moduleLetReassignedConstReadAttribute,
  moduleLetReassignedConstReadCondition,
  moduleLetReassignedConstReadChain,
  moduleLetReassignedConstReadObject,
  moduleLetReassignedConstReadControl,
  moduleLetReassignedConstReadComponentLet,
  moduleLetReassignedConstReadHandler,
  moduleLetReassignedConstReadDelete,
  moduleConstScalarMemberArgument,
  moduleLetReassignedConstReadDestructuringWrite,
  moduleLetReassignedConstReadValuesAlias,
  moduleConstSortedValues,
  moduleLetReassignedConstReadReassignedAlias,
  moduleLetReassignedConstReadValuesCallback,
  moduleLetReassignedConstReadPopulatedSlot,
  moduleLetReassignedConstReadAssignedDestination,
  moduleLetReassignedConstReadExportedClass,
  moduleLetReassignedConstReadMapKey,
  moduleLetReassignedConstReadAlias,
  moduleLetReassignedConstReadEscape,
  moduleLetReassignedConstReadChild,
  moduleConstPureReaders,
  moduleLetUnwrittenArrayLoop,
  moduleLetPushedArrayLoop,
  moduleLetReassignedArrayLoop,
  moduleLetReassignedConstReadDestructuredAlias,
  moduleLetUnwrittenNestedArrayLoop,
  moduleConstIifeWriteBody,
  moduleConstIifeWriteBodyClient,
  moduleConstIifeNestedCall,
  moduleConstIifeNestedCallClient,
  moduleConstIifeSamplingBodyClient,
  moduleConstObjectMemberSignalSeed,
  componentHelperSignalChildProp,
  moduleHelperConstIdentity,
  moduleConstLiteralIdentity,
  constLiteralIdentityPositions,
  componentConstPropObjectIdentity,
  moduleConstAliasIdentity,
  moduleConstMemberAliasIdentity,
  moduleConstObjectSpreadUnresolvedComputedProps,
  moduleConstObjectSpreadUnresolvedComputedLocal,
  moduleConstObjectSpreadUnresolvedComputedOptional,
  moduleConstObjectSpreadUnresolvedComputedLoop,
  moduleConstObjectSpreadUnresolvedComputedSignal,
  moduleConstObjectSpreadUnresolvedComputedClient,
  undefinedLiteralElementPositions,
  moduleConstArrayMethodCall,
  localConstLiteralIndex,
  conditionalThenColonText,
  conditionalThenPercentText,
  conditionalBranchSigilText,
  nestedLoopStringAddition,
  nestedLoopAdditionShadowing,
  entriesLoopStringAddition,
  fractionalNumberArrayProp,
  fractionalNumberArrayRowOps,
  fractionalNumberCompareMatrix,
  optionalObjectNullishCompare,
  loopParamPropMemberCollision,
  loopParamPropMemberCollisionShapes,
  loopParamPropAliasNameCollision,
  underscorePrefixedProp,
  numberAdditionTextFormatting,
  numberArithmeticTextFormatting,
  numberArithmeticAttrFormatting,
  numberArithmeticAttrForms,
  numberArithmeticAttrExponentBoundaries,
  numberArithmeticTextExponentBoundaries,
  memoLiteralDivision,
  memoLiteralDivisionDestructured,
  ternaryBooleanBranchAttr,
  memoLoopParamCollision,
  memoStringConcatSignal,
  loopSetBoundParamShadow,
  loopPreambleLocalShadow,
  nestedLoopIndexShadowsRowBinding,
  loopParamShadowsInlinedConst,
  nestedLoopRowBindingShadowShapes,
  nestedLoopPreambleShadowsRowBinding,
  nestedLoopFilterCapturesShadowingParam,
  nestedLoopKeysShadowsRowBinding,
  nestedLoopFilterCapturesOuterBindings,
  nestedLoopFilterReadsOuterDestructureList,
  nestedDestructuredRowsReadOuterList,
  filterCaptureShadowedByMapParam,
  filterCaptureKeepsSameNameLiteral,
  filterCaptureReservedAnd,
  mapParamNamedLoop,
  filterParamNamedLoop,
  filterParamLiteralMatchesRenamedName,
  filterFeedsMapItemNamedProps,
  loopParamShadowsSignalAfterLoop,
  reservedNameAndSuffixedTwin,
  reservedNameAndInternalTwin,
  reservedNameAndRenamedTwin,
  reservedNameInSiblingLoops,
  reservedNameFilterParamAndInternalProp,
  reservedNameFilterParamRenamed,
  reservedNameFilterParamFeedsInternalMapParam,
  undefinedSignalArithmeticMemo,
  undefinedSignalArithmeticDirect,
  undefinedSignalArithmeticMemoChains,
  numberDivisionText,
  numberDivisionMatrix,
  conditionalNestedClient,
  conditionalNestedPrecomputed,
  conditionalNestedStatic,
  conditionalNestedSignal,
  createMutationElidedValue,
  styleObjectShorthand,
  clientHandlerKeywordProp,
  childrenNamedLocalEscaped,
  childrenNamedLoopRowEscaped,
  childrenChainedNullishFallbackEscaped,
  childrenNullishTextFallback,
  childrenNullishTextFallbackShapes,
  childrenOrTextFallback,
  childrenTernaryTextFallback,
  childrenRenamedParam,
  childrenRenamedParamFallbackShapes,
  childrenRenamedParamConditional,
  childrenLocalBindsOtherProp,
  childrenAliasHop,
  childrenBodyConstFallbackRead,
  childrenFallbackValueShapes,
  childrenFallbackReactiveRead,
  childrenFallbackConstRowShadow,
  childrenAliasHopFragmentRoot,
  childrenRenamedBesideChildrenLocal,
  childrenAliasLoopShadow,
  childrenAliasHopShadowedIntermediate,
  constAliasHopLoopShadow,
  constAliasLoopShadowHydrate,
  constObjectChildPropIdentity,
  constObjectPropIdentityHydrate,
  importedChildUnusedConstProp,
  signalConstObjectChildProp,
  signalConstObjectChildPropArrayLoop,
  signalConstObjectChildPropNested,
  signalConstObjectChildPropShadow,
  signalConstObjectChildPropShadowClient,
  signalConstObjectChildPropShadowPrecomputed,
  signalConstObjectChildPropSpread,
  constAliasDefaultPropLoopShadow,
  constGetterReadLoopShadowed,
  moduleConstHopLoopShadow,
  moduleConstShadowedByComponentConst,
  moduleConstShadowedByProp,
  moduleConstMutatedObjectRead,
  moduleConstMutatedObjectHiddenRead,
  moduleLetHiddenRead,
  moduleLetHandlerWriteHiddenRead,
  moduleLetBareHiddenRead,
  moduleLetInitializerHiddenRead,
  moduleLetNameHiddenRead,
  moduleLetSharedChainHiddenRead,
  moduleLetConstReadsSharedHiddenRead,
  moduleLetFunctionWriteHiddenRead,
  moduleLetLogicalInitializerHiddenRead,
  moduleLetArrowInitializerHiddenRead,
  moduleLetInitializerReadsModuleConst,
  moduleLetInitializerReadsModuleChain,
  moduleLetInitializerReadsComponentConst,
  moduleLetHandlerWriteInitializerReadsModuleConst,
  moduleLetConstReaderCallsModuleFunction,
  moduleLetConstReaderReadsContextThroughFunction,
  moduleConstShadowedBySignal,
  moduleConstDeclaredAfterComponent,
  moduleConstDestructureDefaultComponentConst,
  moduleConstShadowSiblingComponent,
  moduleConstReadsGlobalNamedLikeProp,
  moduleConstNamedLikeObjectProp,
  childrenNamedLoopRowKey,
  childrenLocalNullableAttr,
  childrenPreambleLocalEscaped,
  filterPredicateShapeLoop,
  filterPredicateShapeLoopClient,
  stringLiteralUnionAliasShapes,
  stringLiteralUnionAliasSignalSeeds,
  filterParamSigilInString,
  filterNestedCallbackReadsOuterParam,
  filterNestedCallbackReadsOuterParamClient,
  reassignedPropCounter,
  handlerWrittenLocals,
  reassignedPropStateless,
  loopParamNamedProps,
  loopParamNamedPropsMember,
  loopParamNamedPropsMemberPositions,
  loopParamNamedPropsMemberPropsObject,
  loopParamNamedPropsSpreadCustomName,
  loopParamNamedPropsSpreadChild,
  loopParamNamedPropsSpreadElement,
  elementSpreadPropsInSignalLoopRow,
  elementSpreadRestInLoopRowShapes,
  loopKeyToString,
  loopKeyToStringNumberComponentRow,
  loopKeyToStringNumberComponentRowClient,
  strictEqualityUntypedOperands,
  strictEqualityUntypedOperandsPropsObject,
  strictEqualitySameReference,
  strictEqualityDistinctReference,
  strictEqualityPositions,
  strictEqualityReferenceRewrite,
  strictEqualityBoxedNumberTypedSignalChild,
  strictEqualityPreambleReference,
  strictEqualityDestructureDefaultDistinct,
  strictEqualityDestructureDefaultClient,
  strictEqualityOptionalArrayElement,
  strictEqualityNullableArrayElement,
  strictEqualityReferenceClient,
  escapedTernaryBranch,
  signalArraySeedRowStruct,
  signalArrayPropFallbackSeed,
  signalArrayPropFallbackSeedDestructured,
  signalArrayPropFallbackSeedDefault,
  optionalMemberSignalSeedJsValue,
  explicitRowFieldPropStaysPresent,
  defaultedArrayPropNullCoercion,
  destructureDefaultLocalConst,
  destructureDefaultLocalConstReaders,
  destructureDefaultLocalConstSignalSeed,
  destructureDefaultCapitalizedChildren,
  destructureDefaultLocalConstPropHop,
  destructureDefaultParamModuleScope,
  destructureDefaultParamBodyConstSameName,
  destructureDefaultReadsSignal,
  destructureDefaultReadsSignalClient,
  nestedLoopChildComponentSignalRows,
  nestedLoopChildComponentRowArray,
  nestedLoopChildComponentForwardedChildren,
  nestedLoopChildComponentRecordCell,
  nestedLoopChildComponentOwnChild,
  nestedLoopChildComponentRowChildren,
  nestedLoopChildComponentDerivedIndex,
  nestedLoopChildComponentThreeLevels,
  nestedLoopChildComponentChildrenFilter,
  nestedLoopChildComponentChildrenBothRows,
  nestedLoopChildComponentRestOwnChild,
  loopRowChildChildrenOuterProp,
  loopRowChildChildrenOuterPropModuleConst,
  loopRowChildChildrenOuterPropPositions,
  loopElementRowChildChildrenOuterScope,
  loopElementRowChildChildrenDestructuredRow,
  loopElementRowChildChildrenNestedComponent,
  loopRowChildOmittedPropRowField,
  loopRowChildOmittedPropRowFieldModuleConst,
  loopRowChildOmittedPropRowFieldShapes,
  childSignalArrayTypedProp,
  childSignalArrayTypedPropShapes,
  nestedLoopChildComponentRestOwnChildClient,
  nestedLoopChildComponentKeyShapes,
  nestedLoopChildComponentLiteralArray,
  loopRowChildChildrenOuterSignal,
  componentSpreadPropsInNestedLoopRow,
  derivedStringConstSiblingComponent,
  derivedStringConstChildFiles,
  csrConstLiteralMethodCall,
  csrConstLiteralMethodCallShadow,
  searchParamsDerivedConst,
  memberReadOnLowPrecedenceConst,
  optionalChainSignalSeed,
  optionalChainSignalSeedIndexAttr,
  optionalChainSignalSeedIndex,
  signalSeedArrowParameterDefault,
  signalSeedLocalCallMemberOnConditional,
  memoTypeofProp,
  memoTypeofPropClient,
  signalSeedTypeofProp,
  signalSeedTypeofPropClient,
  memoTypeofThroughMemo,
  memoTypeofThroughMemoClient,
  memoTypeofFilterCallback,
  memoTypeofFilterCallbackClient,
  memoExponentOperator,
  memoExponentOperatorClient,
  constTypeofProp,
  constTypeofPropClient,
  memoTypeofChildProp,
  childPropTypeof,
  childPropTypeofClient,
  memoVoidNullishFallback,
  memoBlockBranchLocalScope,
  memoBlockVarRedeclare,
  memoBlockShadowingLocalReadsTypeofConst,
  memoBlockShadowingLocalReadsTypeofConstClient,
  memoBlockLocalChainReadsTypeofConst,
  memoBlockLocalChainReadsTypeofConstClient,
  memoBlockUncalledFunctionReadsTypeofConst,
  memoBlockCalledFunctionReadsTypeofConst,
  memoBlockCalledFunctionReadsTypeofConstClient,
  memoObjectBodyReadsTypeofConst,
  memoObjectBodyReadsTypeofConstClient,
  memoBlockReturnReadsTypeofConst,
  memoBlockReturnReadsTypeofConstClient,
  signalSeedReadsTypeofConst,
  signalSeedReadsTypeofConstClient,
  memoTypeofBlockReturn,
  memoTypeofBlockReturnClient,
  memoTypeofObjectMember,
  memoTypeofObjectMemberClient,
  constTypeofUnreadMember,
  memoTypeofBlockStatements,
  memoTypeofBlockStatementsClient,
  signalSeedSameNamedTransform,
  signalSeedSameNamedTransformKinds,
  memoSameNamedTransform,
  signalSeedSameNamedTransformLoopRow,
  signalSeedSameNamedFalsyFallback,
  memoSameNamedPropFallback,
  serverComponentProps,
  serverComponentClientChild,
  serverComponentAsyncClientChild,
  serverComponentClientChildJsxChildren,
  serverComponentToggledChildrenOpen,
  serverComponentToggledChildrenClosed,
  serverComponentFragmentClientChild,
  serverComponentFragmentRoot,
  clientParentServerChild,
  unitRegionChildIndependentRoot,
  unitPermanentChildIndependentRoot,
  unitSameUnitChildKeepsHostLink,
  scopeIdSlotChildren,
  scopeIdKeyedLoop,
  scopeIdIndexKeyLoop,
  scopeIdUnkeyedLoop,
  scopeIdNestedLoops,
  scopeIdDuplicateKeys,
  scopeIdRowKeyShapes,
  scopeIdEmptyRowKey,
  scopeIdLoopThroughServerComponent,
  scopeIdChildrenThroughRegionLayout,
  scopeIdPermanentInRegion,
  scopeIdTwoRoots,
  clientParentServerFragmentChild,
  clientParentServerGrandchild,
  clientParentServerFragmentGrandchild,
  memoTypeofMethodCallProp,
  memoMethodCallProp,
  memoLiteralConstMethodLength,
  signalSeedStringLiteralIndex,
  signalSeedHelperTofixed,
  signalSeedDefaultedArrayPropLength,
  signalSeedParamDefaultArrayPropLength,
  signalSeedParamDefaultArrayPropLengthClient,
  signalSeedArrayConstOverPropLength,
  memoStringConstLength,
  memoArrayConstMappedJoinLength,
  signalSeedModuleHelperConstMember,
  signalSeedModuleConstNamedLikePropNullish,
  memoObjectLiteralModuleConstMember,
  memoObjectLiteralSpreadCall,
  memoTypeofMethodCallPropClient,
  memoMethodCallPropClient,
  memoLiteralConstMethodLengthClient,
  signalSeedArrayConstOverPropLengthClient,
  signalSeedModuleHelperConstMemberClient,
  signalSeedHelperTofixedClient,
  memoObjectLiteralSpreadUnresolvedCall,
  componentConstChildrenFallbackModuleCallServer,
  memoObjectLiteralSpreadUnresolvedCallClient,
  memoPropsObjectMemberRead,
  memoPropsObjectMemberReadClient,
  memoPropsObjectChildInputRead,
  memoPropsObjectMixedMemberRead,
  childPropLiteralConstMethodCall,
  childPropLiteralConstMethodCallClient,
  signalSeedLiteralConstLabelBesideMethod,
  signalSeedLiteralConstPropLabelBesideMethod,
  signalSeedLiteralConstPropLabelBesideMethodClient,
  signalSeedArrayLiteralLength,
  signalSeedArrayLiteralLengthArithmetic,
  signalSeedArrayLiteralLengthArithmeticClient,
  memoArrayLiteralLengthArithmetic,
  literalConstMethodShorthandText,
  literalConstMethodShorthandChildProp,
  literalConstGetterText,
  componentConstMappedJoinRead,
  memoArrayConstNullishMappedJoinLength,
  memoArrayConstNullishMappedJoinLengthClient,
  memoArrayConstOrMappedJoinLength,
  memoArrayConstOrMappedJoinLengthClient,
  literalConstMethodShorthandChildPropClient,
  memoTypeConcatLength,
  memoTruthinessTernary,
  memoTypeFilterIncludesJoin,
  memoTypeFilterSomeJoin,
  memoTypeFilterSomeJoinClient,
  memoTypeConcatIncludes,
  memoTypeObjectLiteralChain,
  memoTypeTernaryLength,
  memoTypeComparisonLength,
  memoTypeFilterRowsInComponents,
  memoTypeNullishLengthFallback,
  memoTypeMixedChoiceLength,
  memoTypeNumberOfIncludes,
  memoTypeBooleanReadsRenderNothing,
  arrayConcatStringArgument,
  memoObjectLiteralLengthMember,
  memoFilteredModuleArrayRowFields,
  signalSeedStringPropNamedSize,
  memoTypeJoinSeparatorIncludes,
  constTypeFilterJoinRead,
  componentConstMappedJoinReadClient,
  constTypeFilterJoinReadClient,
  literalConstMethodShorthandTextClient,
  literalConstGetterTextClient,
  componentConstCallbackPositionReads,
  componentConstCallbackPositionReadsClient,
  componentConstCallbackFindRead,
  componentConstCallbackFindReadClient,
  componentConstCallbackChildProp,
  componentConstCallbackChildPropClient,
  componentConstCallbackProviderValue,
  memoTypeFilteredBooleansJoin,
  memoTypeStringOfFilterJoin,
  memoTypeBooleanSpelledThroughMemo,
  memoTypeJoinedBooleans,
  memoTypeNegatedLength,
  memoTypeOptionalJoin,
  memoTypeNullishOverElement,
  moduleCallMarkupStringPositions,
  moduleCallMarkupStringSeed,
  signalSeedFallbackCallReadByMemo,
  signalSeedFallbackCallCapturedByCallback,
  memoObjectLiteralMemberReadOfSeed,
  memoTernaryOverArrayLiteralOfSeed,
  styleObjectMarkupSeedValue,
  objectPropMemberTextChildShapes,
  booleanTextChildUnresolvedType,
  memoTypeNullishBooleanFallback,
  memoTypeNullishBooleanMemberConcat,
  memoTypeNullishBooleanMemberTest,
  memoTypeNullishBooleanMemberLocal,
  objectPropMemberGetterAliasTextChild,
]
