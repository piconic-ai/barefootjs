/**
 * Fixtures excluded from `csr-conformance.test.ts` (#2613). Extracted to
 * its own module so `packages/compat`'s escape-coverage tier-2 check reads
 * the same set without the two silently drifting apart.
 */
export const CSR_SKIP_FIXTURES: ReadonlySet<string> = new Set([
  // The CSR template cannot evaluate the memo whose filter callback calls the
  // local arrow `matches`; the server render proves the empty-array value.
  'server-value-extra-provider-empty-filter',
  // The CSR template cannot evaluate the component const initialized by f(props.n).
  'server-value-component-const-module-helper-argument',
  // The client-directive escape intentionally elides the outer loop's
  // SSR rows. Its native-element CSR template eagerly creates those rows,
  // so comparing it with the empty SSR placeholder is not its contract.
  // The prop-precompute twin supplies the SSR/CSR parity proof; this twin's
  // mounted interactions were also verified in the real browser.
  'conditional-nested-loop-client-reactivity',
  // #2073 graduated by #2988: `format` (a module-scope arrow-valued const
  // with no free identifiers beyond its own param) is now classified
  // `module-scope-safe` by `compute-inlinability.ts` instead of the old
  // unconditional `arrow-literal` — so it's no longer in `unsafeLocalNames`,
  // and the containing `{tags.map(format).join(' ')}` template expression's
  // whole-expression safety check (which saw the bare word `format` in the
  // source text, independent of `resolveCallbackMethodFunctionReferences`'s
  // structural splice of the callback body) no longer falls back to empty.
  // `array-map-function-reference` now passes CSR conformance byte-for-byte
  // against the Hono reference; verified via `renderCsrComponent` directly.
  // #2073/#2321 class: `items` is seeded by a module-scope FUNCTION call
  // (`buildItems()`), not a static literal, so it can't be inlined into
  // the CSR template either; only the SSR-side compile refusal (BF101) and
  // its escape twins are pinned. `module-const-loop-source` and
  // `module-const-loop-source-child-component` (the fully-static-literal
  // shapes #2946 fixed) are NOT skipped here — those inline fine.
  'module-const-loop-source-computed',
  // #3473: the same function-scope computed const as `static-array-from-props`,
  // parenthesized; the template array is `[]` there too.
  'computed-const-loop-source-parenthesized',
  // #3494: the same computed const (`Object.keys(labels)`) read outside a
  // loop; SSR refuses it on the template adapters and the CSR template has
  // no value for it either.
  'computed-const-read-unlowerable',
  // A component or module const reads a module helper's result. The template adapters
  // refuse with BF101 under module-scope-helper-call, and the CSR template has no
  // value for the helper call either, so the member read renders empty.
  'server-value-component-const-module-helper',
  'server-value-module-const-module-helper',
  // #4022: a component const initialized by an immediately invoked arrow
  // with a block body. SSR refuses it on the template adapters (BF101,
  // pinned under `const-iife-unlowered`), and the CSR template has no value
  // for the const either, so `{B.k}` renders empty there too.
  'component-const-iife-block-body',
  // The same for a component const holding the anonymous arrow an IIFE
  // returns (`{B.name}` renders empty), and for module consts whose IIFE
  // writes (`(() => delete o.k)()`, renders `no||`) or sits in a conditional
  // (`c ? (() => 'c')() : 'd'`, renders empty); the CSR output is the same as
  // before #4022.
  'component-const-iife-returns-function',
  'module-const-iife-write-body',
  'module-const-iife-nested-call',
  // A component IIFE const reading props the body later writes keeps the
  // call (BF101 on the template adapters); the CSR template renders it empty,
  // as before #4022.
  'component-const-iife-reads-written-prop',
  // A module IIFE const reading a name a `switch` case writes elsewhere
  // keeps the call (writes go by spelling); the CSR template renders it
  // empty, as before #4022.
  'module-const-iife-read-name-written-in-switch',
  // A child prop fed by a literal const's method: the template-only evaluator
  // has no init to declare the const, so it leaves the child's placeholder.
  // `csr-conformance.test.ts` mounts this fixture and compares it there.
  'child-prop-literal-const-method-call',
  // A child prop fed by a callback-computed const, mounted there for the same reason.
  'component-const-callback-child-prop',
  // #3954: a memo calling a literal const's method that spreads a prop
  // (`api.add()`). SSR refuses it on the template adapters (BF101, pinned under
  // `array-literal-element-spread`), and the CSR template does not carry a
  // const holding a function either, so the memo renders empty there too.
  'destructure-default-spread-method-memo',
  // The same method called in markup (`{api.add()}`).
  'destructure-default-spread-method-text',
  // #3912: a row condition calling a component-scope helper
  // (`isSel(item.id)`). The helper is an init local, which the CSR template
  // has no init to declare, so the template reads the call as `undefined`
  // and renders the false branch; the template adapters refuse the call.
  // The loop's own first run corrects the rows on a real mount, which the
  // real-browser fixture-hydrate and oracle suites check.
  'static-loop-conditional-function-helper',
  // #3913: the row preamble reads an outer signal (`row.name + suffix()`).
  // The CSR template is evaluated without the component's init, so `suffix`
  // is not defined there. The real-browser fixture-hydrate and oracle suites
  // check the client, and per-adapter render conformance pins the SSR HTML.
  'keyed-row-branch-preamble-signal',
  // A value an init-time mutation computes (`const n = a.push('x') &&
  // b.length` over `let { a = [], b = a } = props`): the CSR template has no
  // init to run, and the template adapters refuse the call. The real-browser
  // fixture-hydrate and oracle suites check the client.
  'destructure-default-shared-array',
  'destructure-default-shared-array-renamed',
  // Children deferred to init (their prop reads an init-only local) under a
  // `<p>`, a `<tbody>`, a `<tr>` and an `<svg>`: the CSR template holds the
  // children's placeholders, which this string-level harness does not mount.
  // What these fixtures pin is where the parser leaves each placeholder and
  // so where the mounted child lands (#3955); the real-browser
  // fixture-hydrate suite and the `three-point` oracle's `csr-mount` render
  // check that.
  'deferred-child-phrasing-parent',
  'deferred-child-table-svg-parent',
  // A memo declared before a body statement mutates the binding it reads
  // (`createMemo(() => local.length)`, then `local.push('z')`): the CSR
  // template cannot inline a memo over a binding a statement changes, so its
  // slot is empty until the mount's effect fills it with the memo's value
  // (`1`, checked by `issue-3719-body-statement-write.test.ts` in
  // `packages/client`). Per-adapter render conformance pins the server HTML.
  'body-statement-write-earlier-memo',
  // A const initialized by a local function call (`const initial = value()`)
  // and an arrow const wrapping one live in the init body: the CSR template
  // has no init to run, so the signals seeded through them render empty
  // there. The server render is what these fixtures pin.
  'signal-seed-const-from-uninlinable-local-function',
  'local-function-call-through-const-and-wrapper',
  // A module function calling another module function that reads a module
  // const the component hides (`outer()` → `inner()` → `label`): the client
  // script keeps `outer` in the init body, which the CSR template has no
  // init to declare, so the template renders the two `outer()` reads empty
  // (the same not-modeled-init class as the entries above). The mount fills
  // them, and the server render is what this fixture pins.
  'module-function-reads-module-binding',
  // #1247: prop-derived static loops materialize children at init time, not
  // template-eval — CSR shape covered by `static-loop-csr-materialize.test.ts`.
  'static-array-from-props',
  // #1268: same init-time materialization, childComponent variant.
  'static-array-from-props-with-component',
  // #1407: `applyRestAttrs` needs the JS spread bag in `_p`, but the harness's
  // single `props` object can't carry both the flat shape JS expects and the
  // typed shape Go's Input struct requires. Go-side expectedHtml pins the SSR
  // contract; CSR runtime parity is a tracked harness follow-up.
  'jsx-spread-props-object',
  // Keyed child-component loop materializes at init — same as `static-array-from-props`.
  'todo-app',
  // #1467: `placeholder` flows through `{...props}` → `applyRestAttrs` at
  // init, which the harness stubs as a noop — same class as
  // `jsx-spread-props-object`; the fixture-hydrate layer exercises it for real.
  'input',
  // #2131: same `applyRestAttrs`-not-modeled class as `input`; per-adapter
  // render conformance pins the SSR contract.
  'rest-spread-child-attrs',
  // Same `applyRestAttrs`-not-modeled harness class: the per-row `title`
  // reaches the child's root only through its `{...rest}` spread, which the
  // harness stubs, so the CSR template lacks it. Per-adapter render
  // conformance pins the SSR contract (and is where the go-template gap
  // this fixture exists for shows up).
  'composite-row-child-rest-bag-prop',
  // Same fixture with the child declared after the parent — same harness
  // limitation on the `{...rest}`-delivered `title`; the declaration-order
  // contract it exists for is pinned by per-adapter render conformance.
  'composite-row-child-rest-bag-prop-hoisted',
  // Same `applyRestAttrs`-not-modeled harness class: the `rest-carrier`
  // rows' `token` reaches `Tag`'s root only through its `{...rest}` spread,
  // which the harness stubs. The fixture exists for the go-template row
  // construction and key carrier, pinned by per-adapter render conformance.
  'loop-row-child-prop-destinations',
  // #2754: the stateless sibling of `rest-spread-child-attrs`, and the same
  // harness limitation — the CSR path here evaluates only the `template`
  // lambda, and `data-probe` arrives through `applyRestAttrs` in `init`,
  // which the harness stubs against a scopeless object. Per-adapter render
  // conformance pins the SSR contract (including the `bf` slot the fix
  // allocates); the client half is pinned by
  // `packages/jsx/src/__tests__/issue-2754-rest-spread-needs-slot.test.ts`.
  'stateless-rest-spread-forward',
  // #3688: the parent's `{...props}` reaches the child's `renderChild(...)`
  // props, but `title` lands on the child's root only through its own
  // `{...rest}` element spread — `applyRestAttrs` in `init`, which the
  // harness stubs. A real mount is pinned by
  // `packages/client/__tests__/runtime/issue-3688-props-spread-merge.test.ts`.
  'component-spread-props-rest-bag',
  // Same `applyRestAttrs`-not-modeled harness class: `data-x` / `data-n` /
  // `title` reach `Box`'s root only through its `{...rest}` spread.
  'child-string-prop-literal-lookalike-rest-bag',
  // Same `applyRestAttrs`-not-modeled harness class: `Kid` spreads its whole
  // props object onto its root.
  'child-undeclared-prop-whole-props-spread',
  // Same `applyRestAttrs`-not-modeled harness class: `Spread` spreads its
  // whole props object onto its root.
  'received-markup-in-attribute-spread',
  // Same `applyRestAttrs`-not-modeled harness class: `Kid` and `Pill` spread
  // their whole props object (named `scopeID` / `bfParent`) onto their root.
  'props-object-non-props-name-spread',
  // Same `applyRestAttrs`-not-modeled harness class: each child spreads
  // its rest bag onto its root.
  'child-rest-bag-generated-field-name',
  // Same `applyRestAttrs`-not-modeled harness class: `Badge` spreads its
  // body rest onto its root. The real-browser fixture-hydrate and oracle
  // suites check the client.
  'open-body-rest-spread-element',
  // Same `applyRestAttrs`-not-modeled harness class: the `<script>`'s
  // `type` and `id` arrive through its `{...rest}` spread. Per-adapter
  // render conformance pins the SSR contract the fixture exists for.
  'raw-text-brace-delimiter-script-spread',
  'raw-text-script-spread-type-data-body',
  'raw-text-script-overridable-type-data-body',
  // Same `applyRestAttrs`-not-modeled harness class: every bag reaches its
  // element only through a spread, which the harness stubs as a noop, so the
  // template shows the literal each spread overrides. The per-adapter render
  // conformance pins the SSR contract.
  'literal-attr-before-spread',
  'literal-boolean-attr-before-spread',
  // Same class: the spread bags reach their elements only through
  // `applyRestAttrs`; `attr-spread-key-overlap` pins the SSR contract.
  'attr-spread-key-overlap',
  // Same class: the open bags reach their elements only through
  // `applyRestAttrs`; these fixtures pin the SSR spread-key names.
  'spread-open-bag-attr-names',
  'spread-open-bag-hono-renamed-keys',
  'spread-open-bag-literal-alias-before',
  'spread-open-bag-literal-renamed-elsewhere',
  'spread-open-bag-literal-case-alias',
  'spread-bag-unsafe-attr-names',
  'spread-open-bag-literal-alias-after',
  'spread-open-bag-literal-other-spelling-after',
  'spread-open-props-object-literal-alias-after',
  // The CSR template renders a closed rest's `readOnly: true` as a bare
  // boolean, and the open bag reaches its element only through
  // `applyRestAttrs` (limitation `spread-bag-boolean-value`).
  'spread-open-bag-boolean-values',
  'spread-record-prop-bag-boolean-value',
  'spread-closed-rest-boolean-values',
  // A DOM serializes an HTML element's attribute names lowercased, so the
  // client-built element shows the closed rest's `tabIndex` as `tabindex`
  // where the reference writes the key's spelling; a browser reads both as
  // one attribute. The per-adapter render conformance pins the SSR contract.
  'spread-closed-rest-literal-case-alias',
  // The CSR template renders a closed rest's `HIDDEN: "yes"` as a bare
  // boolean (limitation `rest-key-boolean-name-case`), and both keys of a
  // rest declaring `tabIndex` and `tabindex` beside a later `tabindex`
  // (limitation `closed-rest-both-cases-later-write`).
  'spread-closed-rest-boolean-case-keys',
  'spread-closed-rest-both-cases-later-write',
  // The CSR template renders every expansion of a repeated closed rest, as
  // the template adapters do (limitation `closed-rest-repeated`).
  'spread-closed-rest-repeated',
  'spread-closed-rest-repeated-last',
  'spread-closed-rest-repeated-around-bag',
  'spread-closed-rest-repeated-after-bag',
  'spread-closed-rest-repeated-attr-spelled-bag-key',
  'spread-closed-rest-then-bag-renamed-key',
  // Open bags reach their elements only through `applyRestAttrs`; these
  // fixtures pin the SSR contract.
  // Legacy demo skips: select, dropdown-menu and combobox render portal
  // markup differently in the CSR harness.
  'select',
  'dropdown-menu',
  'combobox',
  // `pagination`: the pinned export IS last, but `{ className = '', ...props }`
  // destructure defaults aren't applied at template-eval, so CSR emits literal
  // `undefined` class tokens — the `renderToTest` default-prop limitation
  // (CLAUDE.md).
  'pagination',
  // `bf-region` is emitted by the adapters' SSR `renderElement`; the CSR
  // template path deliberately omits it — client-built-DOM markers belong to
  // the deferred runtime region work (spec/router.md), not this lowering
  // spike. SSR emit is pinned by the `region-boundary` / `region-as-child` JSX conformance tests.
  'region-boundary',
  'region-as-child',
  // The ownership fixtures (spec/scope-ids.md "Ownership across units"): the
  // reference renders a child in another unit than its host as an independent
  // root; a client-only render has no server and no page to swap, so one init
  // builds the whole tree and every child is a slot of the component that
  // creates it, whose props reach it live. Two of them also write a `<Region>`,
  // whose marker the CSR template omits (above).
  'unit-region-child-independent-root',
  'unit-permanent-child-independent-root',
  'unit-same-unit-child-keeps-host-link',
  'scope-id-permanent-in-region',
  'scope-id-children-through-region-layout',
  // `conditional-return-fragment-branch` graduated out of this set (#3063):
  // the shape now refuses to compile (BF029) instead of silently diverging
  // between SSR and a pure client mount, so the fixture carries no
  // `expectedHtml` and the CSR conformance loop's own `!fixture.expectedHtml`
  // guard already skips it — no skip entry needed.
  // Priority-12 sweep: REAL SSR/CSR divergences (not harness artifacts),
  // skipped until the pipeline reconciles the two paths.
  // `jsx-element-prop` graduated (#2651 fixed): a non-children JSX prop now
  // reaches the CSR insert as `bfMarkup()`-branded HTML, matching the
  // claim-plan 'markup' classification instead of the stray `escapeText`
  // path that mangled the `__BF_PARENT_SCOPE__` sentinel.
  // `grandchild-composition` graduated (#2649 fixed): `renderChild` now
  // pushes `_parentScopeId` to a child's own derived scope while its
  // template evaluates, so a third composition level derives `test_s0_s0`
  // instead of collapsing onto `test_s0`. The `comment: true` wrapper
  // self-lookup collision that reverted the first attempt at this is
  // fixed at its source: a `comment: true` component's own root-level
  // child needs no `$c` lookup at all (it IS `__scope`) — see
  // `ClientJsContext.commentScopeRootSlotId` and
  // `comment-wrapper-grandchild-slot-collision.test.ts`.
  // `opaque-local-accessor-call` (`kind: 'refusal'`, BF101 on every DSL
  // adapter): a harness-configuration artifact, not a runtime gap. Whether
  // the CSR template may evaluate the opaque call inline (`label` →
  // `(makeLabel())()`) is decided by the adapter's `acceptsTemplateCall`
  // capability. The real pipeline always has one: `compileJSX` passes
  // Hono's (accepts any call, so production CSR renders `ready`, matching
  // `expectedHtml`), and every DSL adapter refuses the shape at compile
  // time. This harness compiles with NO adapter capabilities, so the call
  // is not inlined and the slot is emitted empty. Its `/* @client */` twin
  // (`opaque-local-accessor-call-client`) is NOT skipped.
  'opaque-local-accessor-call',
  // Same harness-configuration artifact (#3952): whether the CSR template
  // may evaluate the zero-argument helper call `mk()` through the inlined
  // module const `B` is decided by the adapter's `acceptsTemplateCall`,
  // which this harness does not pass, so the text slot is emitted empty.
  // Production CSR compiles with Hono's (accepts any call), inlines
  // `(mk()).k` and declares `mk` at module level, rendering `v` (the
  // client-JS scope gate compiles with Hono and checks the declaration);
  // every DSL adapter refuses the shape (BF101). Its sibling with an
  // argument (`module-const-helper-call-spread-inlined`) is NOT skipped.
  'module-const-helper-call-inlined',
  // The same harness-configuration artifact for a module helper the
  // component hides a name of (#3975): the CSR template reads
  // `(__bf_module_X.mk)()` from the module-scope replica, a call this
  // harness's missing `acceptsTemplateCall` does not accept, so the text
  // slot is emitted empty. Production CSR compiles with Hono's and renders
  // `v`; every DSL adapter refuses the read (BF101).
  'module-helper-reads-module-const-shadowed',
  'module-helper-reads-module-const-prop-hidden',
  // A REAL SSR/CSR divergence (#3975), not a harness artifact: a module
  // const built by a module helper with parameters (`mk('a')`) or by a
  // `function` declaration, either reading another module const. The CSR
  // template has no form for the helper, so `{B.k}` renders empty in
  // production too. The template adapters refuse the call (BF101), and
  // `module-scope-helper-call` lists both fixtures, so neither can cite a
  // silent entry in `CSR_RENDER_DIVERGENCES` as well.
  'module-helper-param-reads-module-const',
  'module-function-reads-module-const',
  // A REAL SSR/CSR divergence: a const aliasing an object literal const
  // (`const C = B`), or holding it in a member (`const B = { a: A }`),
  // compared with it. The CSR template binds a const whose own initializer
  // evaluates a fresh value once per template evaluation, but the alias is
  // spliced with the literal it resolves to, and a const that reads another
  // fresh const is left to the splice, so each read is a separate object
  // and the comparisons render `false` where the server renders `true`. The
  // template adapters refuse the comparison (BF101), and the refusal entry
  // lists both, so neither can cite a silent entry in
  // `CSR_RENDER_DIVERGENCES` as well.
  'module-const-alias-identity',
  'module-const-member-alias-identity',
  // Same harness-configuration artifact: whether the CSR template may
  // evaluate `Date.UTC()` through the computed const `stamp` is decided by
  // the adapter's `acceptsTemplateCall`, which this harness does not pass,
  // so the text slot is emitted empty. Production CSR compiles with Hono's
  // (accepts any call) and renders `NaN`, matching `expectedHtml`; every
  // template adapter refuses the shape (BF101, #3505).
  'unlowered-global-call',
  // #3059: `renderCsrComponent`'s harness stubs `createPortal` as a no-op
  // (`csr-render.ts`: `const createPortal = () => {}`) — it never moves
  // anything or stamps `bf-po`, unlike the REAL runtime
  // (`packages/client/src/runtime/portal.ts`) the oracle's `csr-mount`
  // leg uses. Before #3059 this coincidentally matched `expectedHtml`
  // (Hono rendered the same portal-marked element inline too, with no
  // `bf-po`); now that Hono places it at the `<BfPortals />` outlet, this
  // Bun-side mock's stub diverges from it — a pre-existing harness gap
  // the fix newly exposes, not a real CSR regression. `select` /
  // `dropdown-menu` / `combobox` carry the identical gap but were already
  // skipped above for unrelated reasons.
  'dialog',
  'popover',
  'portal',
  // Same harness gap for the fragment-root variant, and more so: its
  // `bf-po` is stamped by the init body right after the ref callback runs,
  // which this template-only harness never evaluates. The real-browser
  // oracle's `csr-mount` leg covers it.
  'portal-fragment-root',
  // Same harness gap for a top-level portaled element next to forwarded
  // children (#3432); its SSR escaping is what the fixture pins.
  'captured-markup-escaping',
  // Same harness gap for a loop-row element a `ref` callback portals
  // (#3318): SSR places it at the outlet, and the template-only CSR render
  // leaves it in its row. The real-browser oracle's `csr-mount` leg covers
  // all seven.
  'row-portal-ref',
  'row-portal-ref-remove',
  'row-portal-ref-static',
  'row-portal-ref-branch',
  'row-portal-ref-composite',
  'row-portal-ref-scope',
  'row-portal-ref-contents',
  // Same harness gap for a portaled element of a component nested in a
  // loop-row child; the per-row value it shows at SSR is what the fixture
  // pins.
  'loop-row-child-own-child-row-prop-portal',
  // A `/* @client */` prop on a component inside a loop row: the CSR
  // template omits it by design (it is deferred to `initChild`'s props
  // getters, `IRProp.clientOnly`), and this harness evaluates only the
  // `template` lambda — same not-modeled-init class as `input`. Per-adapter
  // render conformance pins the SSR contract these fixtures exist for.
  'loop-row-child-children-nested-client-prop',
  'loop-row-child-children-nested-client-row-prop',
  'loop-element-row-child-client-row-prop',
  // Text children that read the caller's data, held in state and printed:
  // `init` writes nothing, or the fallback, over them, as for
  // `children-element-read-into-state` (mounted, `CSR_MOUNT_FIXTURES`). The
  // fixture belongs to `template-time-children-read-into-state`, which the
  // go-template refusal cites, so it cannot also cite that entry.
  'children-text-read-into-state',
  // An element a `.map()` preamble builds, passed as a component's children:
  // the template of a first row prints it as text, its tags spelled out. A
  // row added later renders it. The template adapters refuse the preamble
  // (BF021, `statement-body-callback`), so the fixture cannot cite a silent
  // entry as well.
  'map-array-builder-component-children',
  // Markup, or a memo it reads, calling a local function or an object
  // const's method that reads a component local (a memo, a literal const):
  // the `template` lambda this harness evaluates is module scope, so it
  // cannot call the init body's function, and the text slot is filled once
  // init runs. Per-adapter render conformance pins the SSR contract (every
  // template adapter refuses the inherited-key read, BF101).
  'module-const-inherited-key-function',
  'module-const-inherited-key-function-direct',
  'module-const-inherited-key-function-nested',
  'module-const-inherited-key-object-method',
  'module-const-inherited-key-memo-method',
])

/**
 * Fixtures the CSR checks mount with the real module and runtime
 * (`csr-fixture.ts`). They exercise value imports or init-phase DOM writes,
 * and the template evaluator stubs both, so it cannot see their divergence.
 */
export const CSR_MOUNT_FIXTURES: ReadonlySet<string> = new Set([
  // JSX children held in state, or beside a reactive fallback: the template
  // renders them, and `init` then writes the slot.
  'children-element-read-into-state',
  'children-markup-nullish-seed',
  'children-markup-nullish-memo',
  'children-markup-nullish-seed-bindings',
  'children-param-default-nullish-seed',
  'children-fallback-reactive-read',
  'children-text-read-into-state',
  'received-markup-in-attribute',
  'server-value-component-const-dynamic-date-field',
  'server-value-component-const-imported-helper',
  'server-value-component-const-imported-helper-fallback',
  // A value the component's init computes (a module call, a const read through a
  // prop, a literal const's method): the template-only evaluator omits init.
  'component-const-children-fallback-module-call-server',
  'array-const-callback-item',
  'array-const-prop-method-item',
  'memo-array-const-mapped-join-length',
  'memo-literal-const-method-length',
  'component-const-mapped-join-read',
  'component-const-callback-position-reads',
  'component-const-callback-find-read',
  'component-const-filter-read',
  'const-type-filter-join-read',
  'memo-array-const-nullish-mapped-join-length',
  'memo-array-const-or-mapped-join-length',
  'signal-seed-literal-const-label-beside-method',
  'signal-seed-literal-const-prop-label-beside-method',
  'signal-seed-fallback-call-read-by-memo',
])

/**
 * Fixtures whose CSR render diverges from the reference, each citing the
 * `silent` registry limitation it is an instance of
 * (`packages/adapter-tests/limitations/<id>.ts`). Unlike a skip,
 * `csr-conformance.test.ts` still renders these and asserts the output
 * STILL differs, so a fix that lands without deleting the row goes red
 * ("stale — delete the entry"). The compat join test checks the id exists
 * and that the entry lists the fixture.
 */
export const CSR_RENDER_DIVERGENCES: Readonly<Record<string, { limitation: string }>> = {
  // The client prints the children inside an array child as text.
  'array-text-child-children-item': { limitation: 'markup-item-in-client-array-child' },
  // The client prints a plain object item as `[object Object]`.
  'array-text-child-object-item': { limitation: 'object-item-in-client-array-child' },
  // The CSR template has no value for a module binding written during initialization.
  'module-let-reassigned-const-read-attribute': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-chain': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-condition': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-object': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-text': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-delete': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-destructured-alias': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-destructuring-write': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-values-alias': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-reassigned-alias': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-values-callback': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-populated-slot': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-assigned-destination': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-exported-class': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-map-key': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-alias': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-escape': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-const-read-child': { limitation: 'csr-module-initialization-write' },
  'module-let-pushed-array-loop': { limitation: 'csr-module-initialization-write' },
  'module-let-reassigned-array-loop': { limitation: 'csr-module-initialization-write' },
  'combobox-form-demo': { limitation: 'block-memo-local-mutation' },
  'select-form-demo': { limitation: 'block-memo-local-mutation' },
  // A `"use client"` child of a no-directive parent: the reference renders
  // it as its own root (`Avatar_*`); a client-only render builds the parent
  // in the browser too, so the child stays a slot of it (`test_s0`).
  'server-component-client-child': { limitation: 'csr-server-component-child-scope' },
  'server-component-async-client-child': { limitation: 'csr-server-component-child-scope' },
  'server-component-client-child-jsx-children': { limitation: 'csr-server-component-child-scope' },
  'server-component-toggled-children-open': { limitation: 'csr-server-component-child-scope' },
  'server-component-toggled-children-closed': { limitation: 'csr-server-component-child-scope' },
  'children-body-const-fallback-read': { limitation: 'csr-server-component-child-scope' },
  'scope-id-loop-through-server-component': { limitation: 'csr-server-component-child-scope' },
  // An object const holding an arrow, read for a listed key in markup: the
  // CSR template does not carry the const, so `{H.safe}` renders empty.
  'module-const-inherited-key-object-safe': { limitation: 'csr-template-object-const-function-property' },
  // The same const read through a memo: the CSR template cannot inline the
  // memo over a const holding an arrow, so `m()` renders empty.
  'memo-object-const-arrow-sibling-key': { limitation: 'csr-template-object-const-function-property' },
  'memo-module-object-const-arrow-sibling-key': { limitation: 'csr-template-object-const-function-property' },
  // The same for a component const read for a listed key beside an uncalled method.
  'destructure-default-spread-stored-method': { limitation: 'csr-template-object-const-function-property' },
  // A boolean text child: the CSR template prints `true` / `false`; JSX
  // renders nothing.
  // A const read in markup over a parameter prop whose default names a module
  // binding the body binds again (`{ b = fallback }` beside `const fallback`):
  // the CSR template reads `_p.b` without the default, so an omitted prop
  // renders empty.
  'destructure-default-param-inlined-const-scope': { limitation: 'param-default-shadowed-by-body-binding' },
  'destructure-default-param-inlined-const-scope-late': { limitation: 'param-default-shadowed-by-body-binding' },
  // A JSX prop holding a nested component, read in a conditional arm or
  // forwarded to a grandchild: the CSR template prints the prop's markup
  // as text in the arm and resolves the forwarded element's scope
  // to the receiving component.
  'jsx-prop-nested-component-conditional': { limitation: 'nested-component-in-jsx-prop-conditional-arm' },
  'jsx-prop-nested-component-forwarded': { limitation: 'nested-component-in-jsx-prop-forwarded' },
  // A `null` / `undefined` `style` object property: the CSR template omits
  // the `style` attribute where the reference keeps `style=""`.
  'style-object-nil-property': { limitation: 'style-object-nil-property' },
  // A parameter default reading a module const (`{ b = DEF.toUpperCase() }`)
  // beside a body const of the same name: the CSR template inlines the body
  // const into the default.
  'destructure-default-param-body-const-same-name': { limitation: 'client-binding-named-like-module-binding' },
  // An element child a component reads into a signal or memo: `init` reads the
  // call's props, which leave JSX children out, so the text slot is written
  // empty or with the fallback. Measured on the mounted DOM
  // (`CSR_MOUNT_FIXTURES`); the template alone matches.
  'children-element-read-into-state': { limitation: 'children-element-read-into-state' },
  'children-markup-nullish-seed': { limitation: 'children-element-read-into-state' },
  'children-markup-nullish-memo': { limitation: 'children-element-read-into-state' },
  'children-markup-nullish-seed-bindings': { limitation: 'children-element-read-into-state' },
  'children-param-default-nullish-seed': { limitation: 'children-element-read-into-state' },
  // A children fallback read with a reactive fallback: `init` writes the
  // fallback over present JSX children, for the same reason. Mounted too.
  'children-fallback-reactive-read': { limitation: 'children-fallback-reactive-slot' },
  // Markup held in state and bound into an attribute: `init` removes the
  // attribute, for the same reason. Mounted too.
  'received-markup-in-attribute': { limitation: 'received-markup-in-attribute' },
  // An attribute written without a value: the CSR template prints its name alone.
  'bare-attribute-value': { limitation: 'bare-attribute-value-omitted' },
  'bare-script-type': { limitation: 'bare-attribute-value-omitted' },
}
/** CSR-only diagnostic pins for cases the reference renderer can execute. */
export const CSR_REFERENCE_REFUSALS: Readonly<Record<string, string>> = {
  'component-const-render-reference-identity': 'component-const-render-reference',
}
