/**
 * Fixtures that compile clean on this adapter but render divergent from the
 * Hono reference on real Go. The conformance `skipJsx` set and
 * `packages/compat`'s published fixture-divergences both derive from this
 * one object, so the skip list and the declaration can't drift. Keep the
 * file even when the set is empty — the next divergence lands here, not in
 * a re-created file.
 *
 * (#2630's `static-array-from-props-with-component-precomputed` divergence
 * graduated once the harness (`test-render.ts`'s
 * `buildDynamicChildLoopSeeding`, despite the name — see its doc comment)
 * learned to seed a prop-backed static child-component loop's Props slice
 * the same way it already seeded a signal-backed dynamic one: the adapter's
 * own `emission` was never the bug, only this harness's route-handler
 * stand-in was missing the prop-derived case. The harness has since stopped
 * building a prop-backed loop's Props rows itself: it supplies the caller's
 * `<Name>s` Input rows and lets `NewXxxProps` build the rows, so the
 * constructor's own row loop — `BfDataKey` included — is executed here.)
 *
 * (#2703's `jsx-element-prop-fragment-conditional` divergence graduated by
 * reclassification, not a lowering fix: the underlying gap — a named
 * jsx-children prop whose value can't be baked into a static Go string
 * silently got no field at all, no diagnostic — is now a loud `BF101`
 * refusal (see `conformance-pins.ts`) instead of a silent wrong render.
 * "Compiles clean but renders divergent" no longer describes this fixture on
 * Go, so it moved off this table. Dynamic delivery for named jsx-children
 * props (the actual capability gap) is tracked separately at
 * https://github.com/piconic-ai/barefootjs/issues/2703.)
 *
 * (#2700's `signal-object-spread-init` divergence graduated the same way —
 * by reclassification, not a lowering fix: a `derived` signal/memo's
 * object-literal initializer referencing a live prop/signal has no
 * live-template-expression lowering on Go, only a static constructor-time
 * baker — now a loud `BF101` refusal (`conformance-pins.ts`) with a
 * verified `/* @client *\/` escape twin (`signal-object-spread-init-client`),
 * instead of a silent wrong render. Teaching the baker to emit
 * prop-referencing Go expressions — the actual capability gap — stays
 * tracked at https://github.com/piconic-ai/barefootjs/issues/2700.)
 *
 * (#2925's `component-prop-bare-getter` / `component-prop-getter-in-object-
 * literal` divergences graduated by an actual lowering fix, unlike #2703/
 * #2700 above: a local signal/memo getter's constructor-time seed IS
 * statically bakeable (the sibling top-level field bakes the same value
 * fine) — the nested-child-props baker just never tried a bare/wrapped
 * identifier operand. `resolveDynamicPropValue`'s bare-getter arm and
 * `ChildComponentShape.structTypedObjectParams` (`registerChildComponentShape`,
 * `objectBakeTargetFor`) now resolve both shapes against the same
 * `signalConstructorSeed`/`resolveLocalGetterAsGo` seeding the top-level field uses,
 * so `DisplayInput{ Value: 5 }` / `DisplayInput{ Value: DisplayValue{V: 5} }`
 * bake correctly instead of omitting the field.)
 *
 * (#3044's `nested-prop-object-array-with-component` was pinned here first,
 * then un-pinned in the same PR (#3048) once real `go run` verification
 * (a hand-written `main.go` populating `TagListInput.Tags` directly,
 * bypassing the harness) showed the ADAPTER'S OWN emission was never wrong:
 * `NewXxxProps` ranges over `.Tags` unconditionally, regardless of any other
 * field's type, and a real route handler populating it directly renders
 * correctly today. The empty render was `test-render.ts`'s own
 * `buildDynamicChildLoopSeeding`/`findLoopPropField` failing to resolve a
 * TWO-HOP prop-derived array (`data.entries`, where `data` — not `entries`
 * — is the destructured prop) — exactly #2630's original shape of gap, one
 * destructure-hop deeper. Same fix as #2630: teach the harness, not the
 * adapter — see `resolveNestedPropDerivedArrayValue`'s doc comment.)
 *
 * (`signal-optional-init`'s divergence graduated by an actual lowering
 * fix: `createSignal<string | undefined>('one')` seeded its Props field
 * from the union type (`interface{}`, `nil`) instead of the literal,
 * because `convertInitialValue`'s literal-union collapse deliberately left
 * a mixed nullish/primitive union alone and no primitive branch below it
 * matched. `unwrapNullableUnion` (`value/value-lowering.ts`) now takes the
 * single non-nullish primitive half for the literal-baking decision only —
 * the field stays `interface{}`-typed, so the `undefined` step of a
 * toggling signal keeps its `nil` zero value.)
 */

import type { RenderDivergences } from '@barefootjs/jsx'

// #2994 graduated both entries formerly here (`module-const-arrow-helper`,
// `module-function-helper-chain`): a module-scope helper call in a
// template position (arrow-valued const OR `function` declaration) now
// refuses loudly with BF101 at compile time instead of silently crashing
// `html/template` at render time — see `conformance-pins.ts`.
// #3062 graduated the entry formerly here for
// `composite-row-child-rest-bag-prop` (`loop-row-rest-bag-prop-override`):
// `loopRowChildPropOverrides` now delivers a rest-bag-routed per-row prop
// through `bf_with_bag`, the same route `queueDynamicPropDefine`'s static
// sibling already used, synced onto every render-consulted bag field
// (`restBagOverrideFields`, `lib/types.ts`) instead of leaving it
// undelivered.
// #3215 graduated `child-prop-rest-forward-undefined-start`
// (`go-undefined-signal-seed-not-nil`): `convertInitialValue` now keeps a
// nullable union's `undefined`/`null` initial value as the field's `nil`
// instead of baking the non-nullish branch's zero value (`""`), so the
// child's rest bag no longer receives `{"tag": ""}`.
// #3519 graduated `signal-prop-seed-logical-fallback`
// (`logical-signal-seed`): a signal seeded by a computed prop expression
// (`props.x || d`, `props.x && v`, `n * 2`) is now seeded by the runtime
// evaluator (`computedPropSeedGo`) instead of the bare prop or nil.
//
// #3532 graduated `signal-computed-prop-seed-absent`
// (`evaluated-nullish-absent-prop`): an optional prop under `??` in an
// evaluated seed takes the nillable field, so the evaluator gets `nil` for an
// absent one.
//
// #3572 graduated `children-renamed-param` (`renamed-children-param`): a
// children prop renamed in the parameter destructure (`{ children: kids }`)
// is held in the `Children` field the parent's children populate, not in a
// never-set field named after the local (`Kids`).
//
// #3699 graduated `jsx-prop-template-delimiters` (`nested-component-in-jsx-prop`):
// the components nested in a named JSX prop's companion define get their
// `<Name>SlotN` fields, a static child's `key` is stamped as its `BfDataKey`,
// and a literal child prop's string is escaped as a Go string literal.
//
// #3706 graduated `template-literal-attribute-quotes`: the literal segments
// of a template literal (outer and nested) are HTML-escaped where they land
// in markup outside a `{{…}}` action, so a `"` no longer closes the
// surrounding attribute.
export const renderDivergences: RenderDivergences = {
  // `length` destructured off an `any` row: the types do not prove a string or
  // an array, so it stays a field read.
  'destructure-length-untyped-row': { limitation: 'destructured-length-untyped-row' },
  'destructure-length-untyped-primitive-row': { limitation: 'destructured-length-untyped-row' },
  // `length` destructured off a character of a string row.
  'destructure-length-string-character': { limitation: 'destructured-length-of-string-character' },
  // html/template cannot tell which part of a URL a value in a style's `url(…)` stands in.
  'style-url-branch-before-value': { limitation: 'style-url-ambiguous-after-branch' },
  // html/template drops the comments of literal markup in the template.
  'dangerous-inner-html-literal-comment': { limitation: 'literal-inner-html-retokenized' },
  // It reads the literal text of a script or style the same way.
  'raw-text-literal-comment': { limitation: 'literal-raw-text-retokenized' },
  'raw-text-literal-comment-dropped': { limitation: 'literal-raw-text-retokenized' },
  // The taken arm of an omitting ternary is itself nullish.
  'attr-nested-ternary-omitted': { limitation: 'omitting-ternary-nullish-value' },
  // The `type` of a script decides how html/template reads its body (`emitBareAttr`).
  'bare-script-type': { limitation: 'bare-attribute-value-omitted' },
  // A `null` first arm is lowered to an empty string.
  'attr-null-first-ternary-arm': { limitation: 'null-first-ternary-arm-attribute' },
  // html/template writes a number in code with a space on each side.
  'handler-literal-number-argument': { limitation: 'handler-literal-value-spacing' },
  // Those spaces would split the name, so the values of that literal stay strings, which html/template quotes.
  'handler-literal-number-in-name': { limitation: 'handler-literal-value-as-string' },
  // Children passed to a component that places them in a region: the host
  // renders them before it knows the unit, so the child stays a slot of its host.
  'scope-id-children-through-region-layout': { limitation: 'children-placed-in-callee-unit' },
  // JSX children a component without the directive passes to a client
  // component: the payload leaves `children` out, where the reference
  // writes each JSX value as `null`.
  'server-component-client-child-jsx-children': { limitation: 'jsx-children-dropped-from-client-payload' },
  // Children are rendered before the component they are passed to, so a
  // consumer among them does not see the context that component provides.
  'context-provider-component-children': { limitation: 'context-consumer-in-provider-component-children' },
  // Markup children read through a `props.children ?? 'missing'` memo: the
  // memo is typed as the fallback's string, so its text slot escapes the markup.
  'children-markup-nullish-memo': { limitation: 'children-element-read-into-state' },
  // A defaulted children parameter: the seed is evaluated into a string, so
  // markup children render escaped.
  'children-param-default-nullish-seed': { limitation: 'children-element-read-into-state' },
  // A defaulted body destructure of children read into state seeds nil.
  // Children delivered at template execute time and forwarded into a nested
  // component's prop: the forwarding component's constructor built the
  // nested Props before they arrived, so the nested component reads the prop
  // as absent.
  'children-forwarded-into-child-prop-plain': { limitation: 'template-time-children-forwarded-into-child-prop' },
  // #3988: a children fallback of `false` / `0` read through a const (or a
  // destructured children) drops present children and prints the fallback
  // for absent ones, on every DSL adapter but ERB (as on main).
  'children-fallback-value-shapes': { limitation: 'children-fallback-boolean-display' },
  // #3988: a const read in a loop row whose parameter shadows a name the
  // initializer reads renders an empty row (as on main).
  'children-fallback-const-row-shadow': { limitation: 'children-fallback-const-shadowed-read' },
  // A signal seeded through a local helper reading a member of a destructured
  // prop (`createSignal(read())`, `read = () => word?.length`): the helper
  // reads the prop as nil, with or without optional chaining.
  // `===` between arrays read through a const: each read of the array
  // default is a separate copy, so one binding read twice is unequal.
  'destructure-default-param-inlined-const-identity': { limitation: 'array-equality-through-inlined-const' },
  // A key an open spread and another attribute or spread both write renders
  // twice (an expression or template value before the spread, an attribute
  // after it, two spreads), and an explicit `null` bag value renders the
  // earlier literal.
  'attr-spread-key-overlap': { limitation: 'attr-spread-key-overlap' },
  // An attribute after an open bag that carries it under another key
  // (`htmlFor`, `crossOrigin`, `tabIndex`) renders beside the bag's value.
  'spread-open-bag-literal-alias-after': { limitation: 'attr-spread-key-overlap' },
  'spread-open-bag-literal-other-spelling-after': { limitation: 'attr-spread-key-overlap' },
  // The undeclared `id` the open props object carries is dropped.
  'spread-open-props-object-literal-alias-after': { limitation: 'whole-props-spread-undeclared-prop' },
  // A boolean bag value outside the reference's boolean attribute set
  // renders bare / dropped (`readOnly`, `data-x`) instead of as its text.
  'spread-open-bag-boolean-values': { limitation: 'spread-bag-boolean-value' },
  'spread-closed-rest-boolean-values': { limitation: 'spread-bag-boolean-value' },
  'spread-record-prop-bag-boolean-value': { limitation: 'spread-bag-boolean-value' },
  // The rest's value renders twice ahead of the open bag's (`title="last" title="last" title="middle"`).
  'spread-closed-rest-repeated-both': { limitation: 'closed-rest-repeated' },
  // Every expansion of the repeated rest renders the key (`title="fallback" title="fallback"`).
  'spread-closed-rest-repeated': { limitation: 'closed-rest-repeated' },
  'spread-closed-rest-repeated-last': { limitation: 'closed-rest-repeated' },
  'spread-closed-rest-repeated-after-bag': { limitation: 'closed-rest-repeated' },
  // The bag's `crossOrigin` renders as `cross-origin` beside the folded literal `crossorigin`.
  'spread-closed-rest-then-bag-renamed-key': { limitation: 'spread-bag-camel-key-name' },
  // An open spread bag's camelCase key renders kebab-cased (`tabIndex` ->
  // `tab-index`, `crossOrigin` -> `cross-origin`), where the reference
  // writes it as it is or renames only its own few keys (`crossorigin`).
  'spread-open-bag-hono-renamed-keys': { limitation: 'spread-bag-camel-key-name' },
  // The bag's `tabIndex` renders as `tab-index` beside the literal
  // `tabindex`, which the compiler keeps since it is another attribute here.
  'spread-open-bag-literal-case-alias': { limitation: 'spread-bag-camel-key-name' },
  // The bag's `crossOrigin` renders as `cross-origin` beside the literal
  // `crossorigin`, which the compiler keeps since it is another attribute here.
  'spread-open-bag-literal-renamed-elsewhere': { limitation: 'spread-key-alias-literal-duplicate' },
  // A Date member inherited or intersected on a nested named type: the Go
  // struct for that type has only its own members.
  'date-intersection-nested-narrowing': { limitation: 'go-nested-inherited-date-member' },
  // A props member typed as a nullable inline object type: the Go field is
  // `interface{}` holding the source-keyed map, so a member read finds nothing.
  'inline-object-prop-nullable-member': { limitation: 'go-nullable-anonymous-object-member' },
  // A descendant reads a provider's data field or getter through `useContext`:
  // the Go constructor does not carry the provider value to the consumer, so the
  // consumer renders empty where the other adapters render the seed.
  // An inline object type with an index signature read by an undeclared
  // key: its struct has no field for the key, so the program does not build.
  'inline-object-prop-index-signature': { limitation: 'go-open-inline-object-key-read' },
  // A destructured open inline intersection: the `interface{}` map is read
  // by a capitalised dot path, so a declared member renders empty.
  'intersection-member-index-signature-destructured': { limitation: 'go-declined-intersection-destructured-member' },
  // An open inline intersection member on a named type: the hydration
  // payload carries the member's keys capitalised.
  'intersection-member-index-signature-named-owner': { limitation: 'go-declined-intersection-nested-payload-keys' },
  // The unresolved string .at() call leaves the signal's title and text empty.
  // Component rows that read the row's `length` are the host's to supply:
  // the constructor builds none, and the harness's stand-in for the host reads
  // `item.Length`, which does not compile on a string or a slice.
  'destructure-length-component-row': { limitation: 'loop-component-row-length-prop' },
  // A JSX prop holding a nested component, forwarded by the receiving
  // component to a grandchild prop, renders nothing in the grandchild.
  'jsx-prop-nested-component-forwarded': { limitation: 'nested-component-in-jsx-prop-forwarded' },
  // `.at(i)` on half of a surrogate pair: the runtime string can't hold a
  // lone surrogate, so it returns U+FFFD (halves compare equal, and
  // rejoining them renders `��` instead of the emoji).
  'string-at-lone-surrogate': { limitation: 'string-at-lone-surrogate' },
  // A `{` prints through `{{"{"}}`, which html/template escapes by context,
  // wherever leaving it as text could change how the next value is escaped:
  // with no literal text before it in a URL, in a `style`, in a handler, and in a template
  // literal lowered to one value (`escapeGoUrlText`).
  'template-delimiter-contextual-escape-url-start': { limitation: 'brace-delimiter-in-contextual-escape' },
  'template-delimiter-contextual-escape-handler': { limitation: 'brace-delimiter-in-contextual-escape' },
  'template-delimiter-contextual-escape-url-names': { limitation: 'brace-delimiter-in-contextual-escape' },
  'template-delimiter-contextual-escape-style': { limitation: 'brace-delimiter-in-contextual-escape' },
  'template-delimiter-contextual-escape-nested': { limitation: 'brace-delimiter-in-contextual-escape' },
  // html/template percent-encodes a value in a URL attribute.
  'contextual-escape-dynamic-value': { limitation: 'dynamic-value-contextual-escape' },
  // Its filters for a style value and a URL scheme are allow-lists, which
  // `rgb(…)`, `var(…)`, `1/2` and `tel:` are not on. A `srcset` takes no space
  // in a URL.
  'contextual-escape-filtered-value': { limitation: 'harmless-value-replaced-by-context-filter' },
  // A const reading a signal getter (`const b = count()`) read in a loop row
  // that binds the getter's name (`rows.map(count => …{b}…)`): the template
  // reads `b` as a variable that is never set.
  'const-getter-read-loop-shadowed': { limitation: 'loop-shadowed-const-alias-hop' },
  // An index read on a map retries the Go field spelling of the key
  // (`name` → `Name`), because rows without a named Go struct are maps keyed
  // by Go field names. A JS-keyed map holding only `Name` then answers a read
  // of `name`; the two map shapes cannot be told apart at runtime.
  'index-read-capitalised-key-only': { limitation: 'index-read-capitalised-key-only' },
  // A signal seeded from the binding (`createSignal(local.length)`), and an
  // identity memo over it (`createMemo(() => local)`): the Go seed reads the
  // Input field without the default. A memo the runtime evaluator computes
  // (`createMemo(() => local.length)`) applies it.
  // `omitted-optional-number-arithmetic` used to sit here: an omitted
  // optional number prop read as `0` in arithmetic. A prop that can only be
  // absent now reads its nil as `undefined`, giving `NaN` (#3533).
  // `omitted-optional-nullable-number-arithmetic` used to sit here: an
  // omitted `n?: number | null` prop read as `0` in arithmetic. The type
  // cannot say which nil it stands for, so the arithmetic is now refused
  // with BF101 (`conformance-pins.ts`).
  // The `component-spread-*` explicit-null / -undefined fixtures used to sit
  // here: the Input held an explicit `null` and an omitted prop as the same
  // nil, so a `{...props}` spread carried the key only when it was not nil.
  // An optional prop is now a `bf.Opt[T]`, whose `Passed()` the spread reads
  // (spec/js-undefined-value.md, U8).
  // `number-division-zero-divisor`, `nullish-operand-division-remainder`,
  // `string-index-non-finite` and `remainder-negative-zero-quotient` used to
  // sit here: `bf_div` gave `0` for a zero divisor. It is now IEEE division,
  // `Infinity` / `-Infinity` / `NaN` as in JS, and keeps the sign of
  // `bf_mod`'s `-0` (#3692).
  // `remainder-nan-operand` used to sit here: `bf_mod` converted both
  // operands to `int`, so `NaN % 2` rendered an integer. It now computes
  // JS's truncated remainder (#3474).
  // `memo-prop-read-beside-signal-nullish-seed` used to sit here: a memo
  // reading an optional prop raw beside a signal seeded by `props.b ?? 'y'`
  // read the signal's hoisted fallback local. It now reads the prop's input
  // field, so an omitted prop is `undefined` / `NaN` (#3697).
  // `object-signal-field-length` used to sit here: `.length` on a loop
  // item's field inside a `.filter()` predicate never matched. It now reads
  // through `bf_length` inline and the evaluator counts a typed slice (#3447).
  // `undefined-signal-arithmetic-memo` used to sit here: arithmetic over an
  // `undefined`-initialized signal read the nil operand as `0` or threw. The
  // operand now goes through the runtime's JS `Number()`, giving `NaN` (#3390).
  // `nullish-optional-member-missing-field-attr` used to sit here: an object
  // signal's missing optional field rendered `data-name=""`. A field read
  // where `undefined` is observable is now `interface{}` (#3421).
  // `optional-chain-length-string-receiver` used to sit here: an absent
  // optional string prop read through `?.length` rendered `0`. An
  // optional-chain receiver prop is now `interface{}`, so the guard sees nil (#3422).
  // The `row-portal-ref*` fixtures used to sit here: a `ref`-callback portal
  // element in a loop row rendered inline in its row. It is now collected
  // with its row scope (`bfPortalHTMLIn`) and rendered at the outlet (#3420).
  // `fractional-number-array-row-ops` used to sit here: html/template's
  // native `gt`/`lt`/`eq` refused a float64 against an int literal.
  // Comparisons now go through `bf_eq`/`bf_gt`/… (`goComparisonCall`).
  // #3119 graduated dialog/dropdown-menu/popover/portal off
  // `ref-callback-portal-content-inline-at-ssr`: an `ssrPortalOwnerScope`
  // element (#3059's compiler-level recognition of the `ref`-callback
  // SSR-portal pattern) now stamps `bf-po` on its own tag and routes
  // through `.Portals.AddElement` (`go-template-adapter.ts`'s
  // `wrapSsrPortalElement`) instead of rendering inline — collected by
  // the (now RECURSIVELY propagated, `PropagatePortals` in
  // `runtime/bf.go`) `*bf.PortalCollector` and emitted at
  // `{{.Portals.Render}}`, an outlet the app's own layout places near
  // `</body>` (mirrors Hono's `<BfPortals />`). Verified against real
  // `go run` output for all four fixtures, matching the Hono reference's
  // `bf-po` values exactly (`dialog`: two levels of "use client" nesting
  // below the page root — DialogOverlay/DialogContent live inside
  // Dialog — which is why propagation had to go recursive, not just to
  // direct children).
  // `combobox` / `select` use the same `ref`-callback SSR-portal pattern
  // for their `Content`, and that part already renders `bf-po` correctly
  // here (`isSsrPortalRefCallback` walks through `SelectContent`'s
  // `queueMicrotask(() => createPortal(...))` deferral). They were pinned
  // only for `SelectTrigger`'s (and `ComboboxTrigger`'s)
  // `showPlaceholder={!value()}`, a unary-not prop value that used to be
  // dropped on the way into a child component's SSR constructor
  // (`emitStaticChildInstances` → `resolveDynamicPropValue`). Fixed: both
  // now render byte-identical to Hono with no pin.
  // `loop-row-child-children-attrs` used to sit here: #3164 fixed the loop-
  // array-source lookup (a function-body-local `const opts = [...]` now
  // bakes the same as a module-scope one), but `go run`-verifying the
  // fixture surfaced a SEPARATE, deeper gap — the row's forwarded `<a>`
  // reads the OUTER `active()` signal, and a static loop's forwarded
  // children render through a companion `{{define}}` executed via
  // `bf_tmpl` (`runtime/bf.go`'s `TemplateFuncMap`), a FRESH
  // `ExecuteTemplate` call whose data is the row's own item — Go's `$`
  // resets on every such call, so nothing inside that define can reach the
  // parent's `.Active` field at all. #3170 turned this from a silent
  // empty-loop divergence into a loud BF101 refusal
  // (`emitStaticBodyWrappers`'s `bodyChildrenReferenceOuterReactiveState`
  // guard) — the fixture no longer "compiles clean but renders divergent"
  // (this table's own definition), so it moved to `conformance-pins.ts`
  // instead. Reaching outer reactive state from a static loop's forwarded
  // children on Go remains its own, unsolved capability gap.
  // `loop-row-child-children-nested-reactive-prop` used to sit here: a
  // component nested in a loop-row child's forwarded children got its props
  // from a literal-only copy of the child-prop lowering, so `on={highlight()}`
  // fell back to Go's zero value. Every loop-row construction site now shares
  // `lowerChildInputFields` with the non-loop path; it renders like Hono.
  // A prop there that reads the ROW ITEM is re-applied per row inside the
  // row's forwarded-children define (`loop-row-child-children-nested-row-prop`
  // passes). `loop-row-child-children-nested-index-prop` and
  // `-preamble-prop` used to sit here: that define is a separate
  // `ExecuteTemplate` whose data is the row wrapper, so the index
  // (`{{range $index, …}}`) and a callback-body local (`{{$t := …}}`) were
  // out of reach. The call site now hands them over in the wrapper's
  // `BfRowVars` and the define rebinds them; both render like Hono.
  // `number-arithmetic-attr-formatting` used to sit here: an arithmetic
  // result in an ATTRIBUTE value is boxed as `any` by `bf_add`/`bf_div`/…
  // and html/template printed it in Go's `%v` exponent form. Attribute
  // values now share text position's `bf_string` sink
  // (`numericTextExpression`); it renders like Hono.
  // `data-url-attr-dynamic-value` used to sit here: `html/template` strips a
  // `data-` prefix before classifying an attribute, and escaped `data-src` /
  // `data-url` as URLs (`a%20b`, `#ZgotmplZ`). Such a name is now emitted
  // through `bf_attr_name` (`isGoNonPlainDataAttrName`); it renders like Hono.

  // `empty-array-condition` used to sit here: a bare value as a `{{if}}`
  // test used Go's built-in truthiness, which reads an empty slice as false.
  // It now goes through `bf_truthy` like `!x` (`lowerJsTruthyTest`).

  // `loop-row-child-children-prop-array-sibling-plural` used to sit here: a
  // sibling loop whose child's plural was another prop's field name
  // (`<Item>` → `Items` next to an `items` prop) took that field for its own
  // rows, so the `items` loop rendered empty. A loop's rows field is now
  // renamed when a different prop owns the plural (`nestedRowsFieldName`).
  // A loop row passing its child an array-valued prop (`tags={[x + '!']}`,
  // `tags={props.items}`) renders no rows.
  'loop-row-array-literal-child-prop': { limitation: 'loop-row-array-literal-child-prop' },
  // A signal seeded from an element of a prop with an array default
  // (`createSignal(b[0])` over `{ b = ['y', 'z'] }`) starts empty when the
  // prop is omitted.
  // A default calling a method on a literal (`parts = 'a-b'.split('-')`):
  // the SSR defaults carry `null`, so an omitted prop renders empty.
  // A `null` / `undefined` `style` object property renders `color:` with
  // an empty value instead of being dropped.
  'style-object-nil-property': { limitation: 'style-object-nil-property' },
  // The `undef-null-*` fixtures, `destructure-default-null-hydrate`,
  // `awaits-undefined-plus-shapes`, `nullish-optional-row-field`,
  // `loop-row-child-absent-optional-field-attr`, the
  // `destructure-default-*-callback*` fixtures and
  // `props-object-non-props-name-operand-typing` used to sit here: the
  // runtime held `undefined` and `null` as one nil, and an omitted optional
  // prop or row field as its Go zero value. It now carries `bf.Undefined`
  // apart from nil, an optional prop is a `bf.Opt[T]` Input field read as
  // its JS value, and an optional scalar row field a `bf.Opt[T]` read
  // through `.V` (spec/js-undefined-value.md, U8).
  'object-entries-typed-object-signal': { limitation: 'object-entries-typed-object-signal' },
  // A body rest over an open props type (`const { title, ...rest } = props`):
  // the template's rest bag holds only the keys the props type does not
  // declare, so the spread leaves out `tone`.
  'open-body-rest-spread-child-omits-keys': { limitation: 'open-body-rest-declared-key' },
  'open-body-rest-spread-element': { limitation: 'open-body-rest-declared-key' },
  // An open `{...rest}` bag spread onto a child component: the child's
  // `<Child>Input{...}` literal is built from the call's explicit props only.
  'open-rest-spread-child-omits-keys': { limitation: 'open-rest-spread-onto-child-component' },
  'open-rest-spread-child': { limitation: 'open-rest-spread-onto-child-component' },
  'component-open-rest-key-override': { limitation: 'open-rest-spread-onto-child-component' },
  // The props object spread onto a row element of a signal-array loop: the
  // row renders without the keys the caller passed.
  'element-spread-props-in-signal-loop-row': { limitation: 'props-spread-element-in-signal-loop-row' },
  'element-spread-props-loop-row-live': { limitation: 'props-spread-element-in-signal-loop-row' },
  // An array the compiler cannot tell from its type, in child position: the template prints the
  // array stringified where JSX renders its items one after another.
  'array-text-child-untyped': { limitation: 'array-text-child' },
  'array-text-child-unresolved-type': { limitation: 'array-text-child' },
  'array-text-child-asserted-type': { limitation: 'array-text-child' },
  'array-text-child-mapped-element': { limitation: 'array-text-child' },
  // A boolean the compiler cannot tell from its type (a `Record` value, a
  // member of an `any`), as a text child: prints where JSX renders nothing.
  'boolean-text-child-unresolved-type': { limitation: 'boolean-text-child-unresolved-type' },
  // A member of an object-typed prop read through an alias of the getter that
  // holds it (`const read = shown`): the alias loses the member's type.
  'object-prop-member-getter-alias-text-child': { limitation: 'object-prop-member-through-getter-alias' },
  // A memo typed by its `??` fallback over a member of an object-typed prop: a
  // string over `false` renders nothing.
  'memo-type-nullish-boolean-fallback': { limitation: 'memo-nullish-fallback-type' },
  // The same, a boolean over a string: `false` is held as text, so it is truthy.
  'memo-type-nullish-boolean-member-test': { limitation: 'memo-nullish-fallback-type' },
  // The same through a const or behind another `??`: the text `false` prints.
  'memo-type-nullish-boolean-member-local': { limitation: 'memo-nullish-fallback-type' },
  // A const array holding the result of a callback array method: no template
  // binds the const, and the result cannot be read in its place.
  'array-const-callback-item': { limitation: 'component-const-callback-element-read' },
  // Children nested in a component whose `children` prop is a `string[]` or a
  // required `string`: the field cannot hold the rendered markup as markup.
  'array-typed-children-prop': { limitation: 'array-typed-children-prop' },
  'string-typed-children-prop': { limitation: 'array-typed-children-prop' },
  // A closed rest declaring `tabIndex` and `tabindex`, then a later
  // `tabindex`: the rest's `tabIndex` still renders, first.
  'spread-closed-rest-both-cases-later-write': { limitation: 'closed-rest-both-cases-later-write' },
  // A closed rest key `strokeWidth` on an SVG element renders camelCased.
  'spread-closed-rest-svg-case-keys': { limitation: 'closed-rest-svg-camel-key-name' },
  // A closed rest key `HIDDEN` holding a string renders as a bare boolean.
  'spread-closed-rest-boolean-case-keys': { limitation: 'rest-key-boolean-name-case' },
  // Markup the component receives (children, a JSX-valued prop) bound into
  // an attribute renders as its text only (`title="hello"`).
  'received-markup-in-attribute': { limitation: 'received-markup-in-attribute' },
  'received-markup-in-attribute-shapes': { limitation: 'received-markup-in-attribute' },
  // A callback parameter default (`(x = 7) => …`) is ignored when the
  // template evaluator runs the callback.
  // A const no template binds, handed to a child or a provider rather than read here.
  'component-const-callback-provider-value': { limitation: 'unbound-const-read-handed-on' },
  // A memo returning an object literal that spreads a call (`({ ...mk() })`) renders its slot empty.
  'memo-object-literal-spread-call': { limitation: 'object-memo-spread-call-unseeded' },
  'memo-array-literal-length-arithmetic': { limitation: 'memo-array-literal-length-arithmetic' },
  // The comparison is typed a number, so it renders as text.
  'memo-type-comparison-length': { limitation: 'type-guessed-from-inner-operand' },
  // `Number()` is typed a boolean, so it renders nothing.
  'memo-type-number-of-includes': { limitation: 'type-guessed-from-inner-operand' },
  // The choice is typed a number, so the string prints `NaN`.
  'memo-type-mixed-choice-length': { limitation: 'type-guessed-from-inner-operand' },
  // The filtered rows are typed a boolean, so their fields do not compile.
  'memo-type-filter-rows-in-components': { limitation: 'type-guessed-from-inner-operand' },
  // The memo is typed by the `??` fallback, so the string prints `NaN`.
  'memo-type-nullish-length-fallback': { limitation: 'memo-nullish-fallback-type' },
  // The memo is typed by the `??` fallback, so the string prints `NaN`.
  'memo-type-nullish-over-element': { limitation: 'memo-nullish-fallback-type' },
  // The constructor leaves the object memo nil, so the member read is empty.
  'memo-object-literal-length-member': { limitation: 'object-memo-spread-call-unseeded' },
  // The filtered array's rows lose their fields in the constructor.
  'memo-filtered-module-array-row-fields': { limitation: 'filtered-module-array-memo-row-fields' },
  // `props.size` types the signal a number, so the passed string does not compile.
  'signal-seed-string-prop-named-size': { limitation: 'size-named-prop-typed-number' },
  // `.concat()` of a string argument drops the element.
  'array-concat-string-argument': { limitation: 'array-concat-non-array-argument' },
  // The concatenation is typed a boolean, so it renders nothing.
  'memo-type-concat-includes': { limitation: 'type-guessed-from-inner-operand' },
  // `String()` of the joined rows is typed a boolean, so it renders nothing.
  'memo-type-string-of-filter-join': { limitation: 'type-guessed-from-inner-operand' },
  // A member read off a memo returning an object literal (`m().n`) renders its slot empty.
  'memo-object-literal-member-read-of-seed': { limitation: 'object-memo-spread-call-unseeded' },
  // A memo ternary testing an array literal is typed as a slice and renders its slot empty.
  'memo-ternary-over-array-literal-of-seed': { limitation: 'memo-array-literal-length-arithmetic' },
  // A style object value holding `&`, `<`, `>` or a balanced quote pair is escaped twice.
  'style-object-markup-seed-value': { limitation: 'style-object-markup-value' },
  // The join is typed a boolean, so it renders nothing.
  'memo-type-join-separator-includes': { limitation: 'type-guessed-from-inner-operand' },
  // A member read of a seed built from the props object is empty, or fails at render.
  'memo-props-object-member-read': { limitation: 'props-object-seed-member-read' },
  'memo-props-object-mixed-member-read': { limitation: 'props-object-seed-member-read' },
}

// #2943 graduated: a BODY-destructured prop's default now reaches
// `ParamInfo.defaultValue` directly (the analyzer overlays it onto
// `propsParams` at the binding's own declaration), so `extractSsrDefaults`
// seeds the evaluated default and the adapter's presence guard no longer
// treats the prop as defaultless — `data-label` now renders `'none'` here
// exactly like Hono, both for a plain default and a renamed one (the
// renamed shape also needed a duplicate-Input-field dedup and an
// `interface{}`-safe fallback extraction in `generateInputStruct` /
// `generatePropsStruct` — see their docstrings).

/**
 * Data points (`<fixture>:<point>`) that render divergent from the Hono
 * reference on real Go while the fixture's primary render matches, so the
 * fixture itself is not in `renderDivergences`. The conformance
 * `skipDataPoints` set derives from the keys, and each entry cites the
 * limitation it is an instance of: graduating (deleting) that entry fails
 * `go-template-adapter.test.ts`'s citation check until the skip goes too.
 */
export const dataPointDivergences: Readonly<Record<string, { limitation: string }>> = {
  // A caller that passes the key renders it once per expansion of the
  // repeated body rest (`id="x" id="x"`).
  'spread-body-rest-repeated-omitted:gen:id:empty': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:markup': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:multibyte': { limitation: 'closed-rest-repeated' },

  // The value is percent-encoded in the URL.
  'template-delimiter-contextual-escape:gen:a:markup': { limitation: 'dynamic-value-contextual-escape' },
  'template-delimiter-contextual-escape:gen:a:multibyte': { limitation: 'dynamic-value-contextual-escape' },
  'url-attr-branch-before-value:gen:a:markup': { limitation: 'dynamic-value-contextual-escape' },
  'url-attr-branch-before-value:gen:a:multibyte': { limitation: 'dynamic-value-contextual-escape' },
  'url-attr-branch-absent-value:gen:d:markup': { limitation: 'dynamic-value-contextual-escape' },
  'url-attr-branch-absent-value:gen:d:multibyte': { limitation: 'dynamic-value-contextual-escape' },
  'attr-template-literal-omitted-by-ternary:gen:a:markup': { limitation: 'dynamic-value-contextual-escape' },
  'attr-template-literal-omitted-by-ternary:gen:a:multibyte': { limitation: 'dynamic-value-contextual-escape' },

  // `signal-array-prop-fallback-seed-default:items-null` used to sit here:
  // the destructure default applied to an explicit `null`. It now applies
  // only to an absent or `undefined` prop (#3848 U8).
}
