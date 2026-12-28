/**
 * Per-fixture build-time contracts for shapes this adapter intentionally
 * refuses to lower. Declared per adapter, not on the shared fixtures, so
 * adding a new adapter never touches a cross-adapter file. Per-fixture
 * rationale lives on each fixture's docstring
 * (`packages/adapter-tests/fixtures/<id>.ts`) and spec/callback-fidelity.md;
 * comments below only mark where this adapter's set diverges from siblings.
 */

import type { ConformancePins } from '@barefootjs/jsx'

export const conformancePins: ConformancePins = {
  'signal-const-object-child-prop-shadow': [{ code: 'BF101', severity: 'error', limitation: 'reactive-aggregate-shadowed-getter' }],
  'component-const-render-alias-write': [{ code: 'BF101', severity: 'error', limitation: 'component-const-render-reference' }],
  'component-const-render-direct-identity': [{ code: 'BF101', severity: 'error', limitation: 'component-const-render-reference' }],
  'component-const-render-reference-identity': [{ code: 'BF101', severity: 'error', limitation: 'component-const-render-reference' }],
  // The template cannot read values changed by a module initialization statement.
  'module-let-reassigned-const-read-attribute': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-chain': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-condition': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-object': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-text': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-delete': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-destructured-alias': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-destructuring-write': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-values-alias': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-reassigned-alias': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-values-callback': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-populated-slot': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-assigned-destination': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-exported-class': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-map-key': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-alias': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-escape': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-const-read-child': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-pushed-array-loop': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],
  'module-let-reassigned-array-loop': [{ code: 'BF101', severity: 'error', unescapable: true, limitation: 'module-let-reassigned-const-read' }],

  'child-prop-typeof': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'destructure-default-spread-const-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'destructure-default-spread-inline-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'module-const-inherited-key-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-child-prop-typeof-out-of-vocabulary': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-computed-rest': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-conditional': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-default-chain-runs': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-default-runs-marker-first': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-default-runs-value-first': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-explicit-undefined': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-forwarded-optional': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-maybe-member': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-call-site-spread': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-prop-refusal': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-bracket': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-default': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-loop': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-pass-through': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-props-object': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-rename': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-child-read-rest': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'server-value-extra-go-rule-memo-refusal': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-nested-method' }],
  'server-value-extra-go-rule-signal-refusal': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-nested-method' }],
  // Server-read seeds refused by the settled plan.
  'memo-typeof-block-statements': [{ code: 'BF101', severity: 'error', limitation: 'statement-body' }],
  'module-const-array-spread-unresolved': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-extra-module-loose-array-equality': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-extra-module-object-getter-alias': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-extra-module-object-identity': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-extra-provider-context': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-extra-provider-field-refusal': [{ code: 'BF101', severity: 'error', limitation: 'provider-unlowerable-seed', unescapable: true }],
  'server-value-extra-provider-getter-refusal': [{ code: 'BF101', severity: 'error', limitation: 'provider-unlowerable-seed', unescapable: true }],
  'server-value-extra-static-object-spread': [{ code: 'BF101', severity: 'error', limitation: 'settled-intrinsic-spread', unescapable: true }],
  'server-value-extra-static-object-spread-style': [{ code: 'BF101', severity: 'error', limitation: 'settled-intrinsic-spread', unescapable: true }],
  'server-value-extra-static-object-matrix-case-keys-forward': [{ code: 'BF101', severity: 'error', limitation: 'go-struct-field-name-collision', unescapable: true }],
  'server-value-component-const-dynamic-date-field': [{ code: 'BF101', severity: 'error', limitation: 'unsupported-shape' }],
  'server-value-component-const-imported-helper': [{ code: 'BF101', severity: 'error', limitation: 'imported-helper-initial-value' }],
  'server-value-component-const-imported-helper-fallback': [{ code: 'BF101', severity: 'error', limitation: 'imported-helper-initial-value' }],
  'server-value-memo-body-imported-helper': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-memo-body-local-array-relational': [{ code: 'BF101', severity: 'error', limitation: 'statement-body' }],
  'server-value-memo-body-module-helper-argument': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-memo-body-statement-loop': [{ code: 'BF101', severity: 'error', limitation: 'statement-body' }],
  'server-value-memo-body-statement-reassignment': [{ code: 'BF101', severity: 'error', limitation: 'statement-body' }],
  'server-value-component-const-filter-async': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'server-value-filter-predicate-memo': [{ code: 'BF101', severity: 'error', limitation: 'statement-body' }],
  'server-value-signal-seed-imported-helper': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-signal-seed-module-helper-argument': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  'server-value-component-const-module-helper-argument': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'server-value-component-const-method-out-of-vocabulary': [{ code: 'BF101', severity: 'error', limitation: 'unlowered-method-call', unescapable: true }],
  'server-value-component-const-module-helper': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call', unescapable: true }],
  'server-value-component-const-typeof-out-of-vocabulary': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'server-value-memo-body-typeof-out-of-vocabulary': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'server-value-module-const-module-helper': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call', unescapable: true }],
  'server-value-signal-seed-filter-length': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed', unescapable: true }],
  'server-value-signal-seed-length': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed', unescapable: true }],
  'server-value-signal-seed-typeof-out-of-vocabulary': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'format-date': [{ code: 'BF056', severity: 'error', limitation: 'authored-format-date-call' }],
  'filter-typeof-predicate': [{ code: 'BF021', severity: 'error', limitation: 'off-subset-callback-body' }],
  'map-array-builder-body': [{ code: 'BF021', severity: 'error', limitation: 'statement-body-callback' }],
  'map-array-builder-component-children': [{ code: 'BF021', severity: 'error', limitation: 'statement-body-callback' }],
  'map-array-builder-escaping': [{ code: 'BF021', severity: 'error', limitation: 'statement-body-callback' }],
  // html/template parses `<style>` / `<script>` text as CSS / JS and escapes
  // the value (`ZgotmplZ`, a quoted string); a `template.CSS` / `template.JS`
  // pass-through would make the value a style / script injection point (#3810).
  'style-script-text-dynamic': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-host-style-script': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-host-reactive': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-host-svg-style': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-host-annotation-xml-svg': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-backslash-escape': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-backslash-reactive': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-foreign-content': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-foreign-content-reactive': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-split-boundary': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-split-boundary-reactive': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-array-child': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-array-markup-item': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-style-script-escape': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  'raw-text-style-escape-reactive': [{ code: 'BF101', severity: 'error', limitation: 'dynamic-text-in-style-script-element', unescapable: true }],
  // html/template trims and lower-cases a `<script type>` with Go's Unicode
  // rules (a BOM kept, U+0085 dropped), which the compiler does not mirror
  // outside ASCII (#3967).
  'raw-text-brace-delimiter-script-type-non-ascii': [{ code: 'BF101', severity: 'error', limitation: 'brace-in-script-text-with-non-ascii-type', unescapable: true }],
  // The same reading for a dynamic `dangerouslySetInnerHTML` value, which
  // prints typed for the body's context (#4008).
  'dangerous-inner-html-script-type-non-ascii': [{ code: 'BF101', severity: 'error', limitation: 'raw-html-in-script-with-non-ascii-type' }],
  // Inside an omitting ternary the text an interpolation chooses would print as
  // a value, and html/template escapes what follows by the text before it.
  'attr-omitted-literal-choice-of-text': [{ code: 'BF101', severity: 'error', limitation: 'omitted-template-literal-choice-of-text' }],
  // Each value needs a copy of the rest of the URL for every part it may stand in.
  'url-attr-many-branches-before-value': [{ code: 'BF101', severity: 'error', limitation: 'url-with-many-branches' }],
  // html/template reads `<title>` / `<textarea>` as RCDATA whatever the
  // namespace and escapes every `<` there, so the slot markers of a reactive
  // child (and any element child) in foreign content can't be emitted (#3937).
  'foreign-title-slot': [{ code: 'BF101', severity: 'error', limitation: 'foreign-rcdata-dynamic-child', unescapable: true }],
  'foreign-title-markup-child': [{ code: 'BF101', severity: 'error', limitation: 'foreign-rcdata-dynamic-child', unescapable: true }],
  'raw-text-host-annotation-xml-encodings': [{ code: 'BF101', severity: 'error', limitation: 'foreign-rcdata-dynamic-child', unescapable: true }],
  'fill-unsupported': [{ code: 'BF101', severity: 'error', limitation: 'array-fill' }],
  // `===` / `!==` over an object or array: JS compares by reference, which
  // no template runtime can tell from equal contents (#3824 step 8).
  'strict-equality-distinct-reference': [{ code: 'BF101', severity: 'error', limitation: 'object-equality-by-contents' }],
  'strict-equality-same-reference': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'strict-equality-preamble-reference': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'strict-equality-destructure-default-distinct': [{ code: 'BF101', severity: 'error', limitation: 'object-equality-by-contents' }],
  'strict-equality-optional-array-element': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'strict-equality-nullable-array-element': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  // The props constructor applies the default before any read, so a
  // `/* @client */` read site doesn't avoid the refusal: no escape twin.
  'callback-index-param': [{ code: 'BF101', severity: 'error', limitation: 'callback-index-param' }],
  'filter-index-param-loop': [{ code: 'BF021', severity: 'error', limitation: 'callback-index-param' }],
  'sort-opaque-comparator': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'map-opaque-projection': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'nested-arrow-destructured-capture': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'reduce-nonliteral-seed': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'filter-opaque-predicate': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'filter-native-nested-index': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'filter-array-method-predicate': [{ code: 'BF101', severity: 'error', limitation: 'callback-outside-evaluator' }],
  'find-typeof-predicate': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  'some-typeof-predicate': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  'every-typeof-predicate': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  'reduce-typeof-body': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  'reduce-right-typeof-body': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  'flatmap-typeof-projection': [{ code: 'BF101', severity: 'error', limitation: 'off-subset-callback-body' }],
  // A pure PROJECTION flatMap body (`flatmap-expression-body`) is NOT pinned —
  // it lowers to neutral nested-loop IR this adapter templatizes natively;
  // only the statement-carrying body refuses.
  'tag-cloud': [{ code: 'BF021', severity: 'error', limitation: 'statement-body-callback' }],
  'preamble-cells': [{ code: 'BF021', severity: 'error', limitation: 'statement-body-callback' }],
  // The position param keeps the authored iterator call as the loop's array.
  'loop-iterator-position': [{ code: 'BF101', severity: 'error', limitation: 'loop-iterator-position' }],
  'loop-iterator-position-record': [{ code: 'BF101', severity: 'error', limitation: 'loop-iterator-position' }],
  // Refused for the COMPUTED loop array (`const entries = Object.entries(...)
  // .filter(...)`), not the destructure param (that lowers, #2087) — loud
  // BF101 instead of silently iterating an unbound name zero times.
  // A const holding an array with a spread element (`[...b, 'z']`) is read where
  // a template has no binding for it: refused, not an unbound name.
  'destructure-default-spread-const-length': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  // The same array read through a memo, a signal seed or a child prop, which
  // no emitter spells: refused at the declaration the server render reads.
  'destructure-default-spread-const-memo': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  'destructure-default-spread-memo-body': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  'destructure-default-spread-const-signal-seed': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  'destructure-default-spread-method-memo': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  'destructure-default-spread-method-text': [{ code: 'BF101', severity: 'error', limitation: 'array-literal-element-spread' }],
  // #3981: an operator no template lowers (`typeof`, `**`, `~`) in a value the
  // server render computes off the emitter: refused at the declaration it reads.
  'memo-typeof-prop': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'signal-seed-typeof-prop': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-typeof-through-memo': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-typeof-filter-callback': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-typeof-block-return': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-typeof-object-member': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-object-body-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-block-return-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'signal-seed-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-block-called-function-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-block-shadowing-local-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-block-local-chain-reads-typeof-const': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'memo-exponent-operator': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  'const-typeof-prop': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator' }],
  // A component renders on the server whatever directive its prop carries: no escape.
  'memo-typeof-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator', unescapable: true }],
  'static-array-from-props': [
    {
      code: 'BF101',
      severity: 'error',
      limitation: 'computed-const-loop-source',
    },
  ],
  // No BF103 pin: the harness registers sibling templates (#2205).
  'static-array-from-props-with-component': [
    {
      code: 'BF101',
      severity: 'error',
      limitation: 'computed-const-loop-source',
    },
  ],
  // Module-scope companion of `static-array-from-props` above: the const
  // is computed via a function call, not a static literal — genuinely
  // unresolvable at SSR render time, same #2321 design gap applied
  // uniformly regardless of which scope the const lives in (#2946 fixed
  // the STATIC-literal module-scope case; this is the still-open
  // computed-const case). Escape twin: `module-const-loop-source-computed-client`.
  'module-const-loop-source-computed': [
    {
      code: 'BF101',
      severity: 'error',
      limitation: 'computed-const-loop-source',
    },
  ],
  // The same computed-const source, parenthesized (`(keys).map(…)`): the
  // gate reads the parsed tree, so the parentheses do not hide it (#3473).
  'computed-const-loop-source-parenthesized': [
    {
      code: 'BF101',
      severity: 'error',
      limitation: 'computed-const-loop-source',
    },
  ],
  // A loop filter predicate with no template form refuses rather than
  // rendering every row (#3534).
  'filter-predicate-shape-loop': [
    { code: 'BF101', severity: 'error', limitation: 'unlowerable-loop-filter-predicate' },
  ],
  // A method call no template lowers, outside a callback, refuses rather
  // than rendering a read of the method name (#3493).
  // A const initializer pushing onto a destructured binding (`const n =
  // a.push('x') && b.length`): the call has no template lowering. Escaped by
  // the `/* @client */` twins (`destructure-default-shared-array*-client`).
  'destructure-default-shared-array': [{ code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' }],
  'destructure-default-shared-array-renamed': [{ code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' }],
  'unlowered-method-call': [
    { code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' },
  ],
  // A zero-arg call on a JavaScript global (`Date.UTC()`) refuses rather
  // than rendering a member read of it (#3505).
  'unlowered-global-call': [
    { code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' },
  ],
  // The same refusal reached through a computed const read outside a loop:
  // the const reads as its initializer (#3494).
  'computed-const-read-unlowerable': [
    { code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' },
  ],
  // A loop over a static LITERAL array (module- or function-scope `const`)
  // whose row renders a child component anywhere but as the row root
  // (inside an element, a conditional branch or a nested loop) refuses with
  // the same BF101 as the computed-const case above, though the array is
  // known at compile time (the same loop with a plain element row, or with
  // the component as the row root, renders). Escape twins:
  // `static-literal-loop-component-in-row-{client,precomputed}`.
  'static-literal-loop-component-in-row': [
    { code: 'BF101', severity: 'error', limitation: 'static-literal-loop-component-row' },
  ],
  // The same refusal for the hydration fixture of a signal passed to such a child.
  'static-loop-row-child-signal-prop': [
    { code: 'BF101', severity: 'error', limitation: 'static-literal-loop-component-row' },
  ],
  // A static literal loop array whose rows omit a field the row reads: the
  // compile-time unroll cannot read the missing field, so the loop refuses.
  // Escape twins: `loop-row-absent-optional-member-attr-module-const-{precomputed,client}`.
  'loop-row-absent-optional-member-attr-module-const': [
    { code: 'BF101', severity: 'error', limitation: 'static-literal-loop-absent-row-field' },
  ],
  // Untyped object-literal loop arrays with no single row shape: there is
  // no one Go struct to synthesize for the rows, so `resolveNestedLoopItemTypes`
  // refuses instead of baking the array to `nil` and dropping the loop.
  // Escape twin (an explicit element type): the `-typed` fixture.
  'loop-row-child-untyped-array-mismatched-keys': [
    { code: 'BF101', severity: 'error', limitation: 'untyped-loop-array-no-row-struct' },
  ],
  // #2038: `renderFilterExpr`'s `call` arm has no faithful Go form for a
  // nested arrow — loud BF101 instead of the old silent drop of the arrow
  // argument.
  'filter-nested-callback-predicate': [
    { code: 'BF101', severity: 'error', limitation: 'nested-callback-in-filter-predicate' },
  ],
  'filter-nested-find-predicate': [{ code: 'BF101', severity: 'error', limitation: 'nested-callback-in-filter-predicate' }],
  'filter-nested-callback-reads-outer-param': [
    { code: 'BF101', severity: 'error', limitation: 'nested-callback-in-filter-predicate' },
  ],
  'number-tolocale-string': [{ code: 'BF101', severity: 'error', limitation: 'ambient-locale-number-formatting' }],
  'date-method-uncatalogued': [{ code: 'BF021', severity: 'error', limitation: 'ambient-locale-date-formatting' }],
  'date-loop-row-member': [{ code: 'BF021', severity: 'error', limitation: 'date-loop-row-receiver' }],
  'rich-prop-client-read': [{ code: 'BF049', severity: 'error', limitation: 'rich-typed-prop-hydration' }],
  // A ternary or array literal LITERALLY WRAPPING JSX at a non-children prop
  // position (e.g. `header={cond ? <a/> : <b/>}`) is refused ahead of
  // `adapter.generate()` in the shared jsx-to-ir.ts phase, so it is pinned
  // identically on every adapter (including Hono) — same reasoning as
  // `rich-prop-client-read` above. This is the permanent, intended behavior
  // (formerly tracked as #2667, closed): the issue's own acceptance criteria
  // treated a loud refusal as fully resolving the silent-divergence bug, so
  // no open issue tracks further work here.
  'jsx-element-prop-ternary': [{ code: 'BF021', severity: 'error', limitation: 'jsx-wrapped-in-non-children-prop' }],
  'jsx-element-prop-array': [{ code: 'BF021', severity: 'error', limitation: 'jsx-wrapped-in-non-children-prop' }],
  // `jsx-element-prop-fragment-conditional` (#2703) and
  // `jsx-element-prop-rest-bag-dynamic` (#2805, graduated) are NOT pinned
  // here — both render correctly: `queueDynamicPropDefine`
  // (go-template-adapter.ts) extended the reserved `children` slot's
  // dynamic-delivery route to named jsx-children props, and #2805 further
  // extended it to a prop that routes into the child's rest bag (`bf_with_bag`
  // / `WithBagEntry`, `runtime/bf.go`) rather than a declared field.
  // #2700: a `derived` signal/memo (non-empty free set) seeded from an
  // object literal the constructor-time baker can't reproduce (identifier/
  // member/call operands defer, `parsed-literal-to-go.ts`) now refuses
  // loudly instead of silently keeping the Go zero value — this fixture's
  // `merged().id` / `merged().done` reads are exactly that shape. A working
  // `/* @client */` escape twin exists (`signal-object-spread-init-client`),
  // verified to render correctly, so no `unescapable`.
  'signal-object-spread-init': [{
    code: 'BF101',
    severity: 'error',
    limitation: 'derived-object-literal-signal',
  }],
  // A reactive primitive invoked through a namespace import
  // (`import * as bf from '@barefootjs/client'`, `bf.createSignal(...)`)
  // that the analyzer's checker-less fast path cannot recognize refuses
  // loudly (BF013) instead of silently dropping the declaration — fired
  // in the shared analyzer pass ahead of any adapter's `adapter.generate()`,
  // so all nine adapters (including Hono) pin this identically. A compile
  // that supplies a shared `ts.Program` (e.g. via `@barefootjs/vite`)
  // resolves the primitive normally and never reaches this refusal (formerly
  // tracked as #2771, closed) — no open issue tracks further work.
  'namespace-import-primitive': [{ code: 'BF013', severity: 'error', limitation: 'namespace-import-primitive-without-program' }],
  // #2893's nested-loop STRUCTURAL bail (the whole reason this fixture used
  // to refuse — see #2893's own minimal `static-nested-loop-plain` fixture,
  // which now compiles clean) is fixed: `analyzeBakeableStaticElementLoop`
  // recurses into a nested `loop` node through the same analysis, resolving
  // its array (`item.children`, a member read off the OUTER item) via
  // `evaluateStaticLiteral` against the accumulated outer→inner bindings.
  // This fixture still refuses for a DIFFERENT, narrower reason: its inner
  // row also reads a signal (`count()`) in TEXT position, which
  // `allExpressionsFoldFor`'s plain-`expression` case has no
  // item-independent escape hatch for (unlike a `conditional`'s own
  // condition, #2898's `classifyBakedCondition`) — tracked separately as
  // #2909.
  // A `/* @client */` nested loop inside a static outer loop's row: the
  // static-array bake (`isFoldableTree`) refuses a `clientOnly` loop node
  // and falls through to the generic computed-loop-array BF101.
  'static-loop-client-only-nested': [
    { code: 'BF101', severity: 'error', limitation: 'client-only-loop-in-static-loop' },
  ],
  // #2994 graduated the render-divergence pin: a call to a module-scope
  // helper (arrow-valued const OR `function` declaration) by bare name
  // has no Go binding in template scope — `call()`'s generic fallback now
  // refuses it loudly (BF101) instead of emitting a bare struct-field
  // reference (`.Fmt .Label`) that `html/template` fails to evaluate at
  // RENDER time (`can't evaluate field Fmt in type ...`, `go run` exiting
  // non-zero) with no compile-time diagnostic. No verified escape twin
  // exists yet (the shape has no structural lowering — see #2994's
  // "Suggested fix shape" for the deferred, harder direction);
  // `/* @client */` works informally but isn't pinned as a corpus fixture
  // yet.
  'module-const-arrow-helper': [
    { code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call', unescapable: true },
  ],
  'module-function-helper-chain': [
    { code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call', unescapable: true },
  ],
  // #3012: the boolean-TEST-position companion of the two entries above —
  // a ternary's `test`, not a plain text position, so it never reaches
  // `call()`'s generic (BF101) fallback at all. `renderConditionExpr`
  // (`go-template-adapter.ts`) is a SEPARATE, dedicated boolean-context
  // expression renderer used only for condition/predicate positions; it
  // already resolves `isValidElement` by identity (registered by name,
  // #2266) ahead of a hard BF102 refusal for every other user-defined
  // predicate call — this adapter never had a `_boolContext`-style
  // structural exemption for the generic case, so it's unaffected by the
  // gap #3012 fixes elsewhere. Permanent by design (`unescapable`):
  // `html/template` cannot evaluate an arbitrary JS predicate
  // server-side, so forcing a result (true or false) is a correctness
  // hazard, not a capability gap to close later.
  'module-helper-boolcontext-call': [
    { code: 'BF102', severity: 'error', limitation: 'module-scope-helper-call', unescapable: true },
  ],
  // #3894: a keyed loop row whose conditional branch calls a module-scope
  // helper in text position, the refusal of `module-const-arrow-helper`
  // above. The fixture pins the client re-render of that branch on the
  // reference adapter and declares `escapeNotOwed`.
  'keyed-row-branch-call': [
    { code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' },
  ],
  // #3912: a static array row whose conditional calls a component-scope
  // helper (arrow, block arrow and `function` declaration) with the row's
  // id, which Go refuses as a user-defined predicate (BF102). The fixture
  // pins the client's branch switch over rows hydration adopted from the
  // reference adapter's HTML and declares `escapeNotOwed`.
  'static-loop-conditional-function-helper': [
    { code: 'BF102', severity: 'error', limitation: 'component-scope-helper-call' },
  ],
  // #3170: a static loop row that calls a child component, forwarding a
  // JSX element as `children`, where that element reads an OUTER
  // signal/memo (not just the row's own item). Used to compile clean and
  // silently drop the whole loop from SSR (`render-divergences.ts`); now
  // a loud BF101 instead — see `emitStaticBodyWrappers`'s
  // `bodyChildrenReferenceOuterReactiveState` guard in
  // `go-template-adapter.ts`. No verified escape twin exists yet;
  // `/* @client */` on the loop should work in principle (it bypasses
  // `emitStaticBodyWrappers` entirely, and the client-JS reactive-effect
  // gap this same fixture used to pin for forwarded children is fixed —
  // see `loop-row-child-children-attrs-frozen`'s history) but isn't
  // pinned as a corpus fixture yet — same `unescapable` shape as
  // `module-const-arrow-helper` above.
  'loop-row-child-children-attrs': [
    { code: 'BF101', severity: 'error', limitation: 'loop-row-child-children-attrs-frozen', unescapable: true },
  ],
  // A scalar row's forwarded-children define runs with the bare row value
  // as its data, so a nested component's slot field on the row wrapper is
  // out of reach there (`bodyChildrenReferenceOuterReactiveState`).
  'loop-row-child-scalar-row-wrapper-nested-component': [
    { code: 'BF101', severity: 'error', limitation: 'loop-row-child-scalar-row-nested-component', unescapable: true },
  ],
  // The row component of a child-component loop inside another loop's row
  // renders from its one slot instance under a scope minted per row. A
  // child that renders components of its own has to re-run its constructor
  // under that scope, and a rest object keeps it from getting a props
  // rebuilder (`rangedRowInstance`, `recordRepropsSpec`). Escape twin:
  // `nested-loop-child-component-rest-own-child-client`.
  'nested-loop-child-component-rest-own-child': [
    { code: 'BF101', severity: 'error', limitation: 'nested-loop-row-child-own-child-no-rebuild' },
  ],
  // A row component rendered from an already-built instance (a wrapper row
  // with forwarded children, a component inside an element row) gets its
  // per-row props patched onto that instance, which does not reach the
  // Props of a component it renders and hands the prop on to. Its
  // constructor has to be re-run for the row, and a rest object keeps it
  // from getting a props rebuilder (`derivedFieldRebuild`,
  // `recordRepropsSpec`). Escape twin:
  // `loop-row-child-rest-own-child-row-prop-client`.
  'loop-row-child-rest-own-child-row-prop': [
    { code: 'BF101', severity: 'error', limitation: 'loop-row-child-forwarded-row-prop-no-rebuild' },
  ],
  // #3063: a client-interactive component with a multi-return chain
  // where one branch is a bare JSX fragment refuses ahead of
  // `adapter.generate()` in the shared jsx-to-ir.ts phase (the client
  // hydration claim can't tell branches apart — see the registry entry),
  // so it is pinned identically on every adapter including Hono.
  'conditional-return-fragment-branch': [
    { code: 'BF029', severity: 'error', limitation: 'fragment-wrapped-conditional-return-branch-scope' },
  ],
  // A `ref` callback writing an attribute on mount that the element's JSX
  // never renders refuses (BF063) in the shared jsx-to-ir.ts phase, ahead
  // of `adapter.generate()` — a ref never runs at SSR, so the attribute
  // could never reach the server HTML on any backend — so it is pinned
  // identically on every adapter including Hono.
  'ref-mount-attr': [
    { code: 'BF063', severity: 'error', limitation: 'ref-effect-attr-state-ssr' },
  ],
  // #3144: a component-body local bound to an opaque call
  // (`const label = makeLabel(); {label()}`), invoked in text position,
  // refuses ahead of the generic signal-getter fallback in this
  // adapter's own `call()` (`adapter/expr/emitters.ts` /
  // `go-template-adapter.ts`) -- not a shared jsx-to-ir.ts refusal, since
  // Hono's real JS runtime evaluates this shape correctly and must keep
  // doing so.
  'opaque-local-accessor-call': [{ code: 'BF101', severity: 'error', limitation: 'opaque-local-accessor-call' }],
  // A zero-argument call of a local function the template cannot inline.
  'markup-uninlinable-local-function-named-like-prop': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  'memo-uninlinable-local-function-named-like-prop': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  'signal-seed-uninlinable-local-function-named-like-prop': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  'signal-seed-uninlinable-local-function-hides-module-function': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  'signal-seed-const-from-uninlinable-local-function': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  'signal-seed-wrapped-uninlinable-local-function': [{ code: 'BF101', severity: 'error', limitation: 'uninlinable-local-function-call' }],
  // A destructure default reading a signal through a component const: no
  // template has the signal's value when it applies the default (#3725).
  'destructure-default-reads-signal': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-reads-component-state' }],
  // A signal seed is baked as the Input field path its prop member chain
  // lives at (`resolvePropMemberSeed`, `adapter/value/prop-member-seed.ts`).
  // A chain that reads a member of a non-struct value
  // (`initial.items.length`, `[]Item`) has no such path, and neither does
  // one read inside a larger expression (`initial.count + 1`, or
  // `initial?.label ?? 'none'`, whose optional object prop is also
  // `map[string]interface{}`), so `convertInitialValue` refuses rather
  // than bake a zero value.
  'optional-object-prop-member-signal-seed': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed', unescapable: true }],
  'prop-member-length-signal-seed': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed', unescapable: true }],
  'embedded-prop-member-signal-seed': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed', unescapable: true }],
  // A row key reading outer state (`key={props.prefix + n}`) has no lowering
  // in the constructor loop that builds the rows from the array prop.
  'loop-row-child-outer-state-key': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-key-outer-state' }],
  // The same key on rows built from caller-supplied Input values (a child
  // prop computed from the row), where the key can't be read either.
  'loop-row-child-caller-rows-outer-state-key': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-key-outer-state' }],
  // A computed key of the row (`key={n.toString()}`) on rows built from
  // caller-supplied Input values (`label={n.toString()}` is computed): no
  // child prop carries the key as a plain row read, so the Input has no
  // field to read it from.
  'loop-key-to-string-number-component-row': [{ code: 'BF101', severity: 'error', limitation: 'caller-rows-computed-key' }],
  // A const record indexed by a prop whose keys are not known at compile
  // time reads inherited keys in JS (`labels['toString']`); no template
  // lookup does, so the read refuses rather than rendering `undefined`.
  'record-const-index-inherited-key': [{ code: 'BF102', severity: 'error', limitation: 'record-const-index-unknown-keys' }],
  'module-const-inherited-key': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-object-spread-unresolved-call': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-member': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-let': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-array': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-local': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-computed-props': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-computed-local': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-computed-optional': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-computed-loop': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-object-spread-unresolved-computed-signal': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-helper-call-inlined': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-const-helper-call-spread-inlined': [{ code: 'BF101', severity: 'error', limitation: 'const-object-spread-unresolved' }],
  'module-const-helper-call-child': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-const-helper-call-runtime-alias': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  // #3975: the module helper behind an inlined const reads another module const.
  'module-helper-reads-module-const': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-reads-module-const-chain': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-reads-module-const-values': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-reads-module-const-branch-loop': [
    { code: 'BF102', severity: 'error', limitation: 'module-scope-helper-call' },
    { code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' },
  ],
  'module-helper-reads-module-const-init': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-reads-module-const-shadowed': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-reads-module-const-prop-hidden': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-param-reads-module-const': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-function-reads-module-const': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  'module-helper-const-identity': [{ code: 'BF101', severity: 'error', limitation: 'module-scope-helper-call' }],
  // #4022: a const initialized by a function literal call no template
  // evaluates (a block body, an argument, a body that constructs a value or
  // writes, a returned function, a call below the top of the initializer).
  'module-const-iife-block-body': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-iife-with-argument': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-iife-sampling-body': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'component-const-iife-block-body': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'component-const-iife-returns-function': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-iife-write-body': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-iife-nested-call': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'component-const-iife-reads-written-prop': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-iife-read-name-written-in-switch': [{ code: 'BF101', severity: 'error', limitation: 'const-iife-unlowered' }],
  'module-const-literal-identity': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'const-literal-identity-positions': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'component-const-prop-object-identity': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'module-const-alias-identity': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'module-const-member-alias-identity': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'destructure-default-param-inlined-const-identity-reads': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'destructure-default-param-shared-module-const': [{ code: 'BF101', severity: 'error', limitation: 'array-self-equality' }],
  'module-const-inherited-key-memo': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-memo-chain': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-memo-mixed': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-function': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-function-direct': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-function-nested': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-object-method': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-iife': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-signal-seed': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-memo-const': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-memo-block': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  'module-const-inherited-key-memo-method': [{ code: 'BF101', severity: 'error', limitation: 'const-literal-inherited-key' }],
  // A component-body destructure with no const form, and a read of a taken
  // key through a props-object body rest, are refused in the shared
  // analyzer, ahead of any adapter (#3854).
  'body-destructure-rest-non-props-source': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'body-destructure-non-literal-default': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'body-destructure-non-identifier-source': [{ code: 'BF101', severity: 'error', limitation: 'body-destructure-without-const-form' }],
  'props-nested-destructure-param': [{ code: 'BF101', severity: 'error', limitation: 'props-nested-destructure' }],
  'props-nested-destructure-body': [{ code: 'BF101', severity: 'error', limitation: 'props-nested-destructure' }],
  // A spread of an object other than the props onto a child component: the
  // child's Input literal is built one field per key at compile time, and
  // the spread names no key (#3861).
  'object-spread-branch-child': [{ code: 'BF101', severity: 'error', limitation: 'object-spread-onto-child-component', unescapable: true }],
  'object-spread-loop-row-child': [{ code: 'BF101', severity: 'error', limitation: 'object-spread-onto-child-component', unescapable: true }],
  'object-spread-prop-child': [{ code: 'BF101', severity: 'error', limitation: 'object-spread-onto-child-component', unescapable: true }],
  // A loop row named like the props object is spread as the row, not as the
  // component's props (#3727): an object other than the props.
  'loop-param-named-props-spread-child': [{ code: 'BF101', severity: 'error', limitation: 'object-spread-onto-child-component', unescapable: true }],
  'body-rest-taken-key-read': [{ code: 'BF101', severity: 'error', limitation: 'body-rest-taken-key-read' }],
  'body-rest-props-name-shadowed': [{ code: 'BF101', severity: 'error', limitation: 'body-rest-props-name-shadowed' }],
  // A binding a body statement writes after its declaration, read by the
  // markup or by a declaration after the statement, is refused in the shared
  // compile, ahead of any adapter (#3719).
  'destructure-default-earlier-assignment': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-alias': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-helper': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-earlier-assignment-late-helper': [{ code: 'BF101', severity: 'error', limitation: 'destructure-default-assigns-earlier-binding' }],
  'destructure-default-body-mutated-memo': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-spread': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-alias': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-memo': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-child-prop-memo-chain': [{ code: 'BF101', severity: 'error', limitation: 'init-statement-mutation-unrun-on-server' }],
  'body-statement-write-direct-read': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-block-shadowed-callback': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-computed-method-name': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-sibling-getter-spread': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-through-holder': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-reassigned-prop-alias': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  'body-statement-write-copied-closure-holder': [{ code: 'BF101', severity: 'error', limitation: 'body-statement-write-read-as-declared' }],
  // An array of object literals passed as a child prop (in place, or a
  // const the IR passes as the literal) has no spelling as the child's
  // prop value here; the server cannot render the child's rows.
  'module-const-object-array-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'object-array-literal-child-prop', unescapable: true }],
  // JSX children (or a JSX prop) the template renders through a companion
  // define reach the child after its constructor computed its signal seeds
  // and memos from them (#3961).
  'children-dynamic-read-into-state': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  'children-text-read-into-state': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  'children-read-into-state-forms': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  // The children-seeded signal of a call that also spreads an open rest bag:
  // refused for its children before the dropped spread can render (the
  // spread is `open-rest-spread-onto-child-component`).
  'open-rest-spread-child-children': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  // A same-named signal / memo shares the prop's field, so a late delivery
  // overwrites what it computed from the prop.
  'children-read-into-state-shadow-transform': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  // The same, one level removed: the call's children (or JSX prop) are
  // forwarded into a nested component's prop, and the nested component's
  // Props are built by the forwarding component's constructor (#3986).
  'children-forwarded-into-child-prop-seed': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  'children-forwarded-into-child-prop-seed-forms': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  // A destructure default that reads the JSX-valued prop is computed by the
  // same constructor.
  'jsx-prop-read-by-dependent-default': [{ code: 'BF101', severity: 'error', limitation: 'template-time-children-read-into-state', unescapable: true }],
  // A JSX prop that reads the loop row has no per-row delivery to a
  // component in that row, in either loop position.
  'jsx-prop-loop-row-element-dynamic': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-dynamic-jsx-prop', unescapable: true }],
  'jsx-prop-loop-row-component-dynamic': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-dynamic-jsx-prop', unescapable: true }],
  // The same, when a later `{...props}` carries the key only if the caller
  // passed it: the row's JSX is the value when the key is absent.
  'jsx-prop-loop-row-element-spread-optional': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-dynamic-jsx-prop', unescapable: true }],
  'jsx-prop-loop-row-component-spread-optional': [{ code: 'BF101', severity: 'error', limitation: 'loop-row-dynamic-jsx-prop', unescapable: true }],
  // A struct holds only the members the prop's type declares, so an object
  // type with an index signature has no Go value that carries every key.
  'spread-open-object-prop-bag': [{ code: 'BF101', severity: 'error', limitation: 'open-object-prop-bag-spread', unescapable: true }],
  // #3981 / #4050 / #3985 / #4016 / #4018: refused at the declaration the server render reads.
  // Two refusals share a code: each pin names its own diagnostic by a message fragment, so the fixture fails if either goes.
  'memo-typeof-method-call-prop': [
    { code: 'BF101', severity: 'error', limitation: 'server-read-unlowered-operator', messageIncludes: "Memo 'kind'" },
    { code: 'BF101', severity: 'error', limitation: 'unlowered-method-call', messageIncludes: "memo 'after'" },
  ],
  'memo-method-call-prop': [{ code: 'BF101', severity: 'error', limitation: 'unlowered-method-call' }],
  'memo-literal-const-method-length': [{ code: 'BF101', severity: 'error', limitation: 'memo-literal-const-method-call' }],
  'signal-seed-array-const-over-prop-length': [{ code: 'BF101', severity: 'error', limitation: 'signal-seed-array-const-reading-prop' }],
  'signal-seed-module-helper-const-member': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  // #4077: a memo spreading a call the static seed evaluator cannot resolve reads a name no template binds.
  'memo-object-literal-spread-unresolved-call': [{ code: 'BF101', severity: 'error', limitation: 'unbound-name' }],
  // #4007: a number format call through a local helper has no constructor lowering.
  'signal-seed-helper-tofixed': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-helper-number-format' }],
  // A server read of a const no template binds.
  'component-const-mapped-join-read': [{ code: 'BF101', severity: 'error', limitation: 'component-const-callback-method-read' }],
  'const-type-filter-join-read': [{ code: 'BF101', severity: 'error', limitation: 'component-const-callback-method-read' }],
  'component-const-callback-position-reads': [{ code: 'BF101', severity: 'error', limitation: 'component-const-callback-method-read' }],
  'literal-const-method-shorthand-text': [{ code: 'BF101', severity: 'error', limitation: 'literal-const-method-shorthand-read' }],
  'literal-const-getter-text': [{ code: 'BF101', severity: 'error', limitation: 'literal-const-method-shorthand-read' }],
  'component-const-callback-find-read': [{ code: 'BF101', severity: 'error', limitation: 'component-const-callback-method-read' }],
  'component-const-filter-read': [{ code: 'BF101', severity: 'error', limitation: 'component-const-callback-method-read' }],
  'component-const-callback-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'go-constructor-child-prop' }],
  'child-prop-literal-const-method-call': [{ code: 'BF101', severity: 'error', limitation: 'child-prop-literal-const-method-call' }],
  'signal-seed-literal-const-prop-label-beside-method': [{ code: 'BF101', severity: 'error', limitation: 'unsupported-shape' }],
  'memo-array-const-nullish-mapped-join-length': [{ code: 'BF101', severity: 'error', limitation: 'array-const-mapped-join-fallback-element' }],
  'memo-array-const-or-mapped-join-length': [{ code: 'BF101', severity: 'error', limitation: 'array-const-mapped-join-fallback-element' }],
  'signal-seed-param-default-array-prop-length': [{ code: 'BF101', severity: 'error', limitation: 'prop-member-chain-signal-seed' }],
  'literal-const-method-shorthand-child-prop': [{ code: 'BF101', severity: 'error', limitation: 'child-prop-literal-const-method-call' }],
  'signal-seed-array-literal-length-arithmetic': [{ code: 'BF101', severity: 'error', limitation: 'signal-seed-array-literal-length-arithmetic' }],
  'memo-type-filter-some-join': [{ code: 'BF101', severity: 'error', limitation: 'nested-callback-in-filter-predicate' }],
}
