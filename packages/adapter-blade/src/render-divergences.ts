/**
 * Fixtures that compile clean on this adapter but render divergent from the
 * Hono reference on real PHP Blade. The conformance `skipJsx` set and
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
// #2943 graduated: a BODY-destructured prop's default now reaches
// `ParamInfo.defaultValue` directly (the analyzer overlays it onto
// `propsParams` at the binding's own declaration), so `extractSsrDefaults`
// seeds the evaluated default and the adapter's presence guard no longer
// treats the prop as defaultless — `data-label` now renders `'none'` here
// exactly like Hono, both for a plain default and a renamed one.
// #2994 graduated both entries formerly here (`module-const-arrow-helper`,
// `module-function-helper-chain`): a module-scope helper call in a
// template position (arrow-valued const OR `function` declaration) now
// refuses loudly with BF101 instead of silently rendering empty — see
// `conformance-pins.ts`.
// #3012 graduated `module-helper-boolcontext-call`: the `_boolContext`
// structural exemption (scoped by STRUCTURAL POSITION — any call inside a
// condition/ternary-test/unary-`!` operand — not by CALLEE IDENTITY) is
// removed entirely now that `isValidElement` (the one caller that
// legitimately needed it) is resolved as an identity-scoped
// `templatePrimitive` (`$bf->is_element`, backed by the `is_element`
// method the Twig adapter's #3012 PR added to the shared BarefootJS PHP
// runtime this adapter also backs onto — zero new runtime code needed
// here) ahead of `call()`'s generic fallback. Every other bare-name call
// — including this fixture's non-`isValidElement` helper called from a
// ternary `test` — now refuses loudly with BF101 regardless of position,
// so this no longer renders divergent output; it fails to compile the
// same way `module-const-arrow-helper` / `module-function-helper-chain`
// already do — see `conformance-pins.ts`.
export const renderDivergences: RenderDivergences = {
  // An attribute written without a value prints its name alone.
  'bare-attribute-value': { limitation: 'bare-attribute-value-omitted' },
  'bare-script-type': { limitation: 'bare-attribute-value-omitted' },
  // The taken arm of an omitting ternary is itself nullish.
  'attr-nested-ternary-omitted': { limitation: 'omitting-ternary-nullish-value' },
  // An absent value beside a ternary in a template literal is not converted to text.
  'url-attr-branch-absent-value': { limitation: 'absent-value-beside-literal-branch' },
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
  // A children fallback const read in a loop row whose parameter shadows a
  // name its initializer reads: the row renders empty.
  'children-fallback-const-row-shadow': { limitation: 'children-fallback-const-shadowed-read' },
  // A children fallback read with a boolean fallback: present children read
  // through a const are dropped, and an absent read prints `false`.
  'children-fallback-value-shapes': { limitation: 'children-fallback-boolean-display' },
  // `===` between arrays read through a const: compared by contents, so a
  // passed `[]` equals a separate `[]` default.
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
  // A binding a body statement mutates (`items.push('z')`) handed to a
  // child as a prop: the template runs no body statement and does not pass
  // on a binding whose declared value a statement changes, so the child
  // renders an empty array (`0`).
  // A const object whose members read a signal, passed bare as a child
  // component prop, reaches the child without its value.
  // A `.map()` callback destructuring `length` off a string or array row
  // reads the row's field, which a string or list does not have.
  'destructure-length-in-map': { limitation: 'destructured-length-on-string-or-array-row' },
  // `props-object-non-props-name-operand-typing` used to sit here: a props
  // object not named `props` left its members untyped, and the native `+`
  // over them did not concatenate. Since the runtime carries `undefined`
  // (#3848 U6) an unproven `+` takes the runtime's JS `plus`.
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
  // `number-division-zero-divisor` used to sit here: PHP's `/` threw
  // `DivisionByZeroError` on a zero divisor. `/` now goes through the
  // runtime's `div` (#3474).
  // `remainder-negative-zero-quotient` used to sit here: the runtime's `mod`
  // kept an int `0` for `-4 % 2`, which dropped JS's `-0` sign, so
  // `1 / (-4 % 2)` rendered `Infinity`. `mod` now keeps the float `-0.0`,
  // and index access reads it as `0` through the runtime's `index`
  // (#3698, #3744).
  // `remainder-nan-operand` used to sit here: PHP's `%` converted both
  // operands to integers, so `NaN % 2` rendered an integer. `%` now goes
  // through the runtime's `mod`, PHP's `fmod` (#3474).
  // `number-arithmetic-attr-exponent-boundaries` used to sit here: a number
  // at the 1e-6 / 1e21 boundary kept the host spelling. The runtime number
  // formatter now applies JavaScript's notation rules (#3380).

  // `undefined-signal-arithmetic-memo` used to sit here: arithmetic over an
  // `undefined`-initialized signal read the nil operand as `0` or threw. The
  // operand now goes through the runtime's JS `Number()`, giving `NaN` (#3390).

  // #3119 (graduated): the `ref`-callback SSR-portal pattern
  // (`ssrPortalOwnerScope`) now renders through
  // `BarefootJS::register_portal_element` / `bf.portals()` (an
  // `ob_start()`/`ob_get_clean()`-captured outlet, mirroring the Hono
  // reference's `<BfPortals />` and the Go adapter's
  // `{{.Portals.Render}}`), so `dialog`/`dropdown-menu`/`popover`/`portal`
  // no longer diverge here.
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
  // `undefined` and `null` as one nil. It now carries `Barefoot\Undefined`
  // apart from `null` (#3848 U6), so each renders like Hono.
  // A `null` / `undefined` `style` object property renders `color:` with
  // an empty value instead of being dropped.
  'style-object-nil-property': { limitation: 'style-object-nil-property' },
  // PHP adds two integers exactly past 2^53 (`2**53 + 1`), where JS rounds
  // the double: an accepted gap ("Decisions" (5) of
  // spec/js-primitive-semantics.md).
  'plus-beyond-safe-integer': { limitation: 'plus-beyond-safe-integer' },
  // A body rest over an open props type (`const { title, ...rest } = props`):
  // the template's rest bag holds only the keys the props type does not
  // declare, so the spread leaves out `tone`.
  'open-body-rest-spread-child-omits-keys': { limitation: 'open-body-rest-declared-key' },
  'open-body-rest-spread-element': { limitation: 'open-body-rest-declared-key' },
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
  // The same, a boolean over a string: a concatenation spells the boolean as the host does.
  'memo-type-nullish-boolean-member-concat': { limitation: 'memo-nullish-fallback-type' },
  // A const array holding the result of a callback array method: no template
  // binds the const, and the result cannot be read in its place.
  'array-const-callback-item': { limitation: 'component-const-callback-element-read' },
  // A closed rest declaring `tabIndex` and `tabindex`, then a later
  // `tabindex`: the rest's `tabIndex` still renders, first.
  'spread-closed-rest-both-cases-later-write': { limitation: 'closed-rest-both-cases-later-write' },
  // A closed rest key `strokeWidth` on an SVG element renders camelCased.
  'spread-closed-rest-svg-case-keys': { limitation: 'closed-rest-svg-camel-key-name' },
  // A closed rest key `HIDDEN` holding a string renders as a bare boolean.
  'spread-closed-rest-boolean-case-keys': { limitation: 'rest-key-boolean-name-case' },
  // Markup the component receives (children, a JSX-valued prop) bound into
  // an attribute renders unescaped there, so its quotes end the value; a
  // template literal over it renders `[object Object]`.
  'received-markup-in-attribute': { limitation: 'received-markup-in-attribute' },
  // A callback parameter default (`(x = 7) => …`) is ignored when the
  // template evaluator runs the callback.
  // A const no template binds, handed to a child or a provider rather than read here.
  'component-const-callback-child-prop': { limitation: 'unbound-const-read-handed-on' },
  'literal-const-method-shorthand-child-prop': { limitation: 'unbound-const-read-handed-on' },
  'component-const-callback-provider-value': { limitation: 'unbound-const-read-handed-on' },
  // A found element read as text renders empty.
  'component-const-callback-find-read': { limitation: 'component-const-callback-element-read' },
  'component-const-filter-read': { limitation: 'component-const-callback-element-read' },
  // The comparison is typed a number, so it renders as text.
  'memo-type-comparison-length': { limitation: 'type-guessed-from-inner-operand' },
  // `Number()` is typed a boolean, so it renders nothing.
  'memo-type-number-of-includes': { limitation: 'type-guessed-from-inner-operand' },
  // `.concat()` of a string argument drops the element.
  'array-concat-string-argument': { limitation: 'array-concat-non-array-argument' },
  // The concatenation is typed a boolean, so it renders nothing.
  'memo-type-concat-includes': { limitation: 'type-guessed-from-inner-operand' },
  // `String()` of the joined rows is typed a boolean, so it renders nothing.
  'memo-type-string-of-filter-join': { limitation: 'type-guessed-from-inner-operand' },
  // The join is typed a boolean, so it renders nothing.
  'memo-type-join-separator-includes': { limitation: 'type-guessed-from-inner-operand' },
  // A member read of a seed built from the props object is empty, or fails at render.
  'memo-props-object-child-input-read': { limitation: 'props-object-seed-member-read' },
  'memo-props-object-mixed-member-read': { limitation: 'props-object-seed-member-read' },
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
  // A caller that passes the key renders it once per expansion of the
  // repeated body rest (`id="x" id="x"`).
  'spread-body-rest-repeated-omitted:gen:id:empty': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:markup': { limitation: 'closed-rest-repeated' },
  'spread-body-rest-repeated-omitted:gen:id:multibyte': { limitation: 'closed-rest-repeated' },

  // `signal-array-prop-fallback-seed-default:items-null` used to sit here:
  // the seed applied a destructure default to an explicit `null`. It now
  // applies only to an absent or `undefined` prop (#3848 U6).
}
