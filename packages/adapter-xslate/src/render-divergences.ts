/**
 * Fixtures that compile clean on this adapter but render divergent from the
 * Hono reference on real Text::Xslate. The conformance `skipJsx` set and
 * `packages/compat`'s published fixture-divergences both derive from this
 * one object, so the skip list and the declaration can't drift. Keep the
 * file even when the set is empty — the next divergence lands here, not in
 * a re-created file.
 */

import type { RenderDivergences } from '@barefootjs/jsx'

// #2696 graduated: `todo-app` / `todo-app-ssr` seeded `todos` opaque
// because their `.map(t => ({ ...t, editing: false }))` callback body's
// object-literal SPREAD refused (`checkSupport`). Step 2 admits a spread
// at value position and the runtime evaluator's `object-literal` case
// now merges it, so the seed classifies `derived` and SSRs identically
// to Hono.
// #2679 graduated (capture-before-shadow in `generateDerivedMemoSeed`,
// packages/adapter-xslate/src/adapter/memo/seed.ts): a self-referencing
// derived signal/memo now seeds a throwaway `__bf_seed_<name>` local from
// the RAW-stash-var Kolon lowering BEFORE `$<name>` is declared, then binds
// the real name off that capture — the same in-template recompute the other
// six template-stash backends already had. Keep the file even when the set
// is empty — the next divergence lands here, not in a re-created file.
// #2943 graduated: a BODY-destructured prop's default now reaches
// `ParamInfo.defaultValue` directly (the analyzer overlays it onto
// `propsParams` at the binding's own declaration), so `extractSsrDefaults`
// seeds the evaluated default and the adapter's nullable-optional
// classification no longer treats the prop as defaultless — `data-label`
// now renders `'none'` here exactly like Hono, both for a plain default
// and a renamed one.
// #2994 graduated both entries formerly here (`module-const-arrow-helper`,
// `module-function-helper-chain`): a module-scope helper call in a
// template position (arrow-valued const OR `function` declaration) now
// refuses loudly with BF101 instead of silently rendering empty — see
// `conformance-pins.ts`.
export const renderDivergences: RenderDivergences = {
  'combobox-form-demo': { limitation: 'block-memo-local-mutation' },
  'data-table-filtering-demo': { limitation: 'module-const-array-method-call' },
  'data-table-selection-demo': { limitation: 'module-const-array-method-call' },
  'select-form-demo': { limitation: 'block-memo-local-mutation' },
  'server-value-component-const-date-day': { limitation: 'constructed-date-member' },
  'server-value-component-const-date-month': { limitation: 'constructed-date-member' },
  'server-value-component-const-imported-helper': { limitation: 'imported-helper-initial-value' },
  'server-value-component-const-module-map-false': { limitation: 'module-const-array-method-call' },
  'server-value-component-const-object-values-reduce': { limitation: 'module-record-values-reduction' },
  'server-value-component-const-void-nullish': { limitation: 'memo-void-operand' },
  'server-value-memo-body-date-day': { limitation: 'constructed-date-member' },
  'server-value-memo-body-date-month': { limitation: 'constructed-date-member' },
  'server-value-memo-body-imported-helper': { limitation: 'imported-helper-initial-value' },
  'server-value-memo-body-local-array-relational': { limitation: 'block-memo-local-mutation' },
  'server-value-memo-body-module-filter-signal': { limitation: 'module-const-array-method-call' },
  'server-value-memo-body-module-helper-argument': { limitation: 'module-helper-argument-seed' },
  'server-value-memo-body-module-map-false': { limitation: 'module-const-array-method-call' },
  'server-value-memo-body-module-math-round': { limitation: 'module-number-rounded-seed' },
  'server-value-memo-body-module-record-prop': { limitation: 'module-record-prop-lookup' },
  'server-value-memo-body-object-values-reduce': { limitation: 'module-record-values-reduction' },
  'server-value-memo-body-statement-loop': { limitation: 'block-memo-local-mutation' },
  'server-value-memo-body-statement-reassignment': { limitation: 'block-memo-local-mutation' },
  'server-value-signal-seed-date-day': { limitation: 'constructed-date-member' },
  'server-value-signal-seed-date-month': { limitation: 'constructed-date-member' },
  'server-value-signal-seed-imported-helper': { limitation: 'imported-helper-initial-value' },
  'server-value-signal-seed-module-helper-argument': { limitation: 'module-helper-argument-seed' },
  'server-value-signal-seed-module-map-false': { limitation: 'module-const-array-method-call' },
  'server-value-signal-seed-module-math-round': { limitation: 'module-number-rounded-seed' },
  'server-value-signal-seed-module-record-prop': { limitation: 'module-record-prop-lookup' },
  'server-value-signal-seed-object-values-reduce': { limitation: 'module-record-values-reduction' },
  'server-value-extra-earlier-memo-signal': { limitation: 'signal-seed-earlier-memo' },
  'server-value-extra-provider-context': { limitation: 'provider-context-memo' },
  'server-value-component-const-filter-length': { limitation: 'component-const-callback-array-method' },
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
  // A block memo computing `typeof` in a local before its `return`: the
  // memo is left uncomputed, so the slot renders empty.
  'memo-typeof-block-statements': { limitation: 'memo-block-unlowered-operator' },
  // A children fallback const read in a loop row whose parameter shadows a
  // name its initializer reads: the row renders empty.
  'children-fallback-const-row-shadow': { limitation: 'children-fallback-const-shadowed-read' },
  // A children fallback read with a boolean fallback: present children read
  // through a const are dropped, and an absent read prints `false`.
  'children-fallback-value-shapes': { limitation: 'children-fallback-boolean-display' },
  // A module array const spreading a value no compile-time evaluator
  // computes (`[...new Set(['y', 'y']), 'z']`): a memo reading it renders empty.
  'module-const-array-spread-unresolved': { limitation: 'module-const-array-spread-unresolved' },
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
  // A binding a body statement mutates (`items.push('z')`) handed to a
  // child as a prop: the template runs no body statement and does not pass
  // on a binding whose declared value a statement changes, so the child
  // renders an empty array (`0`).
  'body-statement-write-child-prop': { limitation: 'init-statement-mutation-unrun-on-server' },
  // A method call on a module array-literal const reads the const as an
  // unbound template variable.
  'module-const-array-method-call': { limitation: 'module-const-array-method-call' },
  // Markup reading, without calling it, a local function named like a typed
  // prop the body never binds: the template reads the prop of that name.
  'markup-local-function-read-named-like-prop': { limitation: 'local-function-read-named-like-prop' },
  // A const object whose members read a signal, passed bare as a child
  // component prop, reaches the child without its value.
  'signal-const-object-child-prop': { limitation: 'signal-const-object-child-prop' },
  // A `.map()` callback destructuring `length` off a string or array row
  // reads the row's field, which a string or list does not have.
  'destructure-length-in-map': { limitation: 'destructured-length-on-string-or-array-row' },
  // A props object parameter not named `props` (`function C(p)`): its
  // members are not typed as the component's props, so `p.label + p.n`
  // does not concatenate (or the boolean `p.on` prints as `1`). Since the
  // runtime carries `undefined` (#3848 U5) an unproven `+` takes the
  // runtime's JS `plus`, so the concatenations render like Hono; the boolean
  // still prints as Perl's `1`.
  'props-object-non-props-name-operand-typing': { limitation: 'props-object-non-props-name-operand-typing' },
  // A prop the child does not declare, spread onto its root through
  // `{...props}`, is missing from the element.
  'child-undeclared-prop-whole-props-spread': { limitation: 'whole-props-spread-undeclared-prop' },
  // A boolean text child prints `true` / `false`; JSX renders nothing.
  // `.at(i)` on half of a surrogate pair: the runtime string can't hold a
  // lone surrogate, so it returns U+FFFD (halves compare equal, and
  // rejoining them renders `��` instead of the emoji).
  'string-at-lone-surrogate': { limitation: 'string-at-lone-surrogate' },
  // A const reading a signal getter (`const b = count()`) read in a loop row
  // that binds the getter's name (`rows.map(count => …{b}…)`): the template
  // reads `b` as a variable that is never set.
  'const-getter-read-loop-shadowed': { limitation: 'loop-shadowed-const-alias-hop' },
  // `omitted-optional-number-arithmetic` used to sit here: an omitted
  // optional number prop read as `0` in arithmetic. A prop that can only be
  // absent now reads its nil as `undefined`, giving `NaN` (#3533).
  // `omitted-optional-nullable-number-arithmetic` used to sit here: an
  // omitted `n?: number | null` prop read as `0` in arithmetic. The type
  // cannot say which nil it stands for, so the arithmetic is now refused
  // with BF101 (`conformance-pins.ts`).
  // An explicit `null` carried by a `{...props}` spread onto a child: the
  // engine holds it and an omitted prop as the same nil, so the spread
  // carries the key only when it is not nil and an earlier explicit prop
  // keeps its value where JS overrides it with `null`.
  // `remainder-nan-operand` used to sit here: Kolon's `%` is Perl's integer
  // modulus, so `NaN % 2` rendered an integer. `%` now goes through the
  // runtime's `mod`, JS's truncated remainder (#3474).
  // `boolean-logical-stringify` used to sit here: a stringified `&&` / `||`
  // over a boolean prop and a computed boolean rendered the native `1` its
  // last operand evaluates to. A name declared `boolean` now counts as a
  // boolean operand, so the expression prints through `bool_str` (#3443).
  // `falsy-row-clicks` used to sit here: a boolean row rendered its key and
  // `String(f)` as `0` / `1`. The runtime's `string` now prints a JSON
  // boolean as `true` / `false` (#3440).
  // `undefined-signal-arithmetic-memo` used to sit here: arithmetic over an
  // `undefined`-initialized signal read the nil operand as `0` or threw. The
  // operand now goes through the runtime's JS `Number()`, giving `NaN` (#3390).
  // `number-arithmetic-{attr,text}-exponent-boundaries` used to sit here:
  // Perl's `%.15g` padded a small exponent. An arithmetic result now prints
  // through `string`'s JS `Number::toString` (#3380).
  // `nullish-ternary-false-branch-attr` used to sit here: a taken `false`
  // branch next to a non-boolean branch lowered to Perl `0`. Such branches
  // are now rewritten to `'true'` / `'false'` (`stringifyBooleanBranches`);
  // it renders like Hono.

  // `memo-dependency-loop-shadow` used to sit here: a row param `label`
  // redeclared the template-level `my $label` the memo compiles to, which
  // Kolon refuses to parse. Such a memo is now declared and read as
  // `$__bf_memo_label` (`collectMemoKolonRenames`); it renders like Hono.

  // #3119 graduated `dialog`/`dropdown-menu`/`popover`/`portal`: an
  // `ssrPortalOwnerScope`-flagged element now stamps `bf-po` on its own
  // tag and routes through `$bf.register_portal_element`/`$bf.portals()`
  // instead of rendering inline — see `wrapSsrPortalElement`
  // (`adapter/xslate-adapter.ts`) and `register_portal_element`/`portals`
  // (`@barefootjs/perl`'s shared `BarefootJS.pm`).
  // `combobox` / `select` were re-pinned here on the SAME assumption
  // (their `Content` element uses the identical `ref`-callback
  // SSR-portal pattern), but never re-verified against a real render.
  // They in fact ALREADY render the portal correctly and match Hono
  // byte-for-byte — `isSsrPortalRefCallback` (`jsx-to-ir.ts`) already
  // covers `SelectContent`'s `queueMicrotask(() => createPortal(...))`
  // deferral (see that function's own docstring), and this adapter
  // renders `ssrPortalOwnerScope` through the same shared,
  // component-agnostic path #3119 built for the other four. The portal
  // divergence never applied here; the two stayed skipped only because
  // the compiled fixture failed elsewhere the whole time (first the
  // graduated `nested-child-static-prop-text-slot-elided` marker bug),
  // so nobody re-ran them to notice. No divergence remains on this
  // adapter (verified against a real render of both fixtures).
  // `awaits-undefined-plus-shapes`, `destructure-default-null-hydrate` and
  // the `undef-null-*` fixtures used to sit here: the runtime held
  // `undefined` and `null` as one nil. It now carries `$BarefootJS::UNDEF`
  // apart from `undef` (#3848 U5), so each renders like Hono.
  // A default assigning an earlier binding (`b = (a = 2)`) never runs.
  'destructure-default-earlier-assignment': { limitation: 'destructure-default-assigns-earlier-binding' },
  // A `null` / `undefined` `style` object property renders `color:` with
  // an empty value instead of being dropped.
  'style-object-nil-property': { limitation: 'style-object-nil-property' },
  // A body rest over an open props type (`const { title, ...rest } = props`):
  // the template's rest bag holds only the keys the props type does not
  // declare, so the spread leaves out `tone`.
  'open-body-rest-spread-child-omits-keys': { limitation: 'open-body-rest-declared-key' },
  'open-body-rest-spread-element': { limitation: 'open-body-rest-declared-key' },
  // An array in child position: the template prints the array stringified
  // where JSX renders its items one after another.
  'array-text-child': { limitation: 'array-text-child' },
  // A boolean member of an object-typed prop as a text child (`{props.cfg.on}`)
  // prints the boolean where JSX renders nothing.
  'object-prop-member-boolean-text-child': { limitation: 'object-prop-member-boolean-text-child' },
  // A member of an object-typed prop holding an infinity as a text child
  // (`{props.range.max}`): the member is not known to be a number, so it
  // prints with Perl's spelling (`Inf` / `-Inf`) instead of through `string`.
  'object-prop-member-non-finite-text': { limitation: 'object-prop-member-non-finite-text' },
  // A closed rest declaring `tabIndex` and `tabindex`, then a later
  // `tabindex`: the rest's `tabIndex` still renders, first.
  'spread-closed-rest-both-cases-later-write': { limitation: 'closed-rest-both-cases-later-write' },
  // A closed rest key `strokeWidth` on an SVG element renders camelCased.
  'spread-closed-rest-svg-case-keys': { limitation: 'closed-rest-svg-camel-key-name' },
  // A closed rest key `HIDDEN` holding a string renders as a bare boolean.
  'spread-closed-rest-boolean-case-keys': { limitation: 'rest-key-boolean-name-case' },
  // Markup the component receives (children, a JSX-valued prop) bound into
  // an attribute renders unescaped there, so its quotes end the value.
  'received-markup-in-attribute': { limitation: 'received-markup-in-attribute' },
  // A callback parameter default (`(x = 7) => …`) is ignored when the
  // template evaluator runs the callback.
  'signal-seed-arrow-parameter-default': { limitation: 'arrow-parameter-default-ignored' },
}

/**
 * Data points (`<fixture>:<point>`) that render divergent from the Hono
 * reference on this adapter while the fixture's primary render matches,
 * so the fixture itself is not in `renderDivergences`. The conformance
 * `skipDataPoints` set derives from the keys, and each entry cites the
 * limitation it is an instance of — same pattern as
 * `@barefootjs/go-template`'s `dataPointDivergences`.
 */
export const dataPointDivergences: Readonly<Record<string, { limitation: string }>> = {
  'toggle:outline-lg': { limitation: 'module-record-prop-lookup' },
  // A caller that passes the key renders it once per expansion of the
  // repeated body rest (`id="x" id="x"`).
  'spread-body-rest-repeated-omitted:gen:id:empty': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:markup': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:multibyte': { limitation: 'closed-rest-repeated' },

  // `signal-array-prop-fallback-seed-default:items-null` used to sit here:
  // the seed applied a destructure default to an explicit `null`. It now
  // applies only to an absent or `undefined` prop (#3848 U5).
}
