/**
 * Fixtures that compile clean on this adapter but render divergent from the
 * Hono reference on real Java/Pebble. The conformance `skipJsx` set and
 * `packages/compat`'s published fixture-divergences both derive from this
 * one object, so the skip list and the declaration can't drift. Keep the
 * file even when the set is empty — the next divergence lands here, not in
 * a re-created file.
 */

import type { RenderDivergences } from '@barefootjs/jsx'

// #2994/#3000/#3012 fixed the silent-render divergence on all 8 sibling
// non-JS adapters by teaching their `call()` fallback to refuse the shape
// loudly with BF101 (#3011, #3014+). Pebble was developed on a separate
// stacked branch and didn't exist on `main` when those PRs landed, so it
// never received the port and was still on the old silent-divergence
// behavior for all three fixtures formerly pinned here.
//
// #3022 graduated all three: `call()`'s generic fallback for a bare-name
// identifier callee now refuses loudly with BF101 (`conformance-pins.ts`)
// instead of silently resolving the name against Pebble's template scope
// (undefined → empty render / falsy-picks-the-wrong-branch). No
// `_boolContext`-style structural exemption was ported — `isValidElement`
// (the one caller that needed to keep compiling, `ui/components/ui/slot`'s
// `asChild` guard) is resolved as an identity-scoped `templatePrimitive`
// (`bf.is_element`, backed by a new Java port of the shared BarefootJS
// runtime's shape-check method, `java/.../Bf.java`) ahead of `call()`'s
// generic fallback, so it never reaches the refusal at all.
export const renderDivergences: RenderDivergences = {
  // An attribute written without a value prints its name alone.
  'bare-attribute-value': { limitation: 'bare-attribute-value-omitted' },
  'bare-script-type': { limitation: 'bare-attribute-value-omitted' },
  // The taken arm of an omitting ternary is itself nullish.
  'attr-nested-ternary-omitted': { limitation: 'omitting-ternary-nullish-value' },
  // An absent value beside a ternary in a template literal is not converted to text.
  'url-attr-branch-absent-value': { limitation: 'absent-value-beside-literal-branch' },
  // An object-valued `style` in an intrinsic spread: the Java runtime stringifies
  // the map, so the attribute reads `[object Object]` where Hono renders the CSS.
  'server-value-extra-static-object-spread-style': { limitation: 'pebble-spread-object-style' },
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
  // A binding a body statement mutates (`items.push('z')`) handed to a
  // child as a prop: the template runs no body statement and does not pass
  // on a binding whose declared value a statement changes, so the child
  // renders an empty array (`0`).
  // A const object whose members read a signal, passed bare as a child
  // component prop, reaches the child without its value.
  // `props-object-non-props-name-operand-typing` used to sit here: a props
  // object not named `props` left its members untyped, and the native `+`
  // over them did not concatenate. Since the runtime carries `undefined`
  // (#3848 U7) an unproven `+` takes the runtime's JS `plus`.
  // A prop the child does not declare, spread onto its root through
  // `{...props}`, is missing from the element.
  'child-undeclared-prop-whole-props-spread': { limitation: 'whole-props-spread-undeclared-prop' },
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
  // `object-length-property-filter` used to sit here: an object row's own
  // `length` property read 0 in an inline filter predicate. The runtime
  // length helper now reads the object's property (#3449).
  // `undefined-signal-arithmetic-memo` used to sit here: arithmetic over an
  // `undefined`-initialized signal read the nil operand as `0` or threw. The
  // operand now goes through the runtime's JS `Number()`, giving `NaN` (#3390).
  // `memo-loop-param-collision` used to sit here: an index param bound with
  // `{% set i = loop.index %}` overwrote the template-level memo `i` after
  // the loop. A loop now saves and restores each template-level name it
  // binds with `set`; it renders like Hono.
  // `nullish-signal-arithmetic-memo` used to sit here: `s() * 2` with
  // `s()` = `null` raised on the nil operand. A possibly-nullish arithmetic
  // operand now reads as `0` (`coerceNullishOperand`); it renders like Hono.
  // #3119 graduated `dialog`/`dropdown-menu`/`popover`/`portal`: an
  // `ssrPortalOwnerScope`-flagged element now stamps `bf-po` on its own
  // tag and routes through `bf.register_portal_element`/`bf.portals()`
  // instead of rendering inline — see `wrapSsrPortalElement`
  // (`adapter/pebble-adapter.ts`) and `register_portal_element`/`portals`
  // (`java/…/pebble/Bf.java`).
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
  // `undefined` and `null` as one nil. It now carries `Undefined.INSTANCE`
  // apart from `null` (#3848 U7), so each renders like Hono.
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
  // Markup the component receives bound into an attribute through a
  // template literal throws at render (`to_string`).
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
  // applies only to an absent or `undefined` prop (#3848 U7).
}
