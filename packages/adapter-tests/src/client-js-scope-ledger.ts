/**
 * The client-JS scope gate's shrink-only ledger (`__tests__/client-js-scope.test.ts`):
 * fixtures whose emitted client JS is scope-unsound today. Each entry names the
 * undeclared identifiers and the registry limitation it is an instance of
 * (`packages/adapter-tests/limitations/<id>.ts`, kind `silent`). Extracted to
 * its own module so `packages/compat`'s limitation join reads it as a pin site
 * alongside the adapters' declarations and the e2e quarantine ledgers.
 */

export interface KnownHole {
  /** Undeclared identifier names, sorted, exactly as the gate reports them. */
  names: string[]
  /** Registry limitation id (`packages/adapter-tests/limitations/<id>.ts`, kind `silent`). */
  limitation: string
}

export const KNOWN_UNDECLARED: Record<string, KnownHole> = {
  // A parameter default reading a module const (`{ b = DEF.toUpperCase() }`)
  // beside a body const of the same name: the component's view of the file
  // hides the module const behind the body const, so no binding is declared
  // for the mount's read of the default.
  'destructure-default-param-body-const-same-name': {
    names: ['DEF'],
    limitation: 'client-binding-named-like-module-binding',
  },
  // #4076 (a component binding read in a `.map()` row preamble, which the
  // module-scope CSR template splices verbatim: `row.name + suffix()`) is
  // FIXED — the template binds each name the preamble reads
  // (`MapCallbackPreamble.outerReads`) around the row, so
  // `keyed-row-branch-preamble-signal` graduated.
  // #3531 (a destructure default reading an earlier param,
  // `{ off = false, on = off }`) is FIXED — the analyzer splits the default
  // at its reads of earlier bindings (`ParamInfo.defaultParts`) and
  // `propDefaultText` renders each as that prop's live read, so
  // `boolean-logical-stringify-dependent-default` graduated.
  // #2654 (env-signal getter referenced at module scope by the template
  // lambda) is FIXED — `buildTemplateDefPart` in `emit-registration.ts`
  // now gives the template lambda its own `const [<getter>] =
  // <envFactory>()` prelude, so `search-params` / `search-params-derived-filter`
  // / `search-params-derived-memo` / `search-params-derived-memo-bare`
  // graduated.
  // #2463 (signal-conditioned early return) is FIXED — the statement
  // form now lowers to the root-ternary insert() plan, so its template
  // substitutes the signal initial instead of leaking `loading`.
  // #2468 (CSR template lambdas referencing init-scoped bindings) is
  // FIXED — the seven fixtures it pinned (button, tooltip, kbd, command,
  // map-index-handler, reactive-props, props-reactivity-comparison)
  // graduated with the memo/`templateExpr`/getter-elided-signal emission
  // fixes; see the issue for the closing PR.
  // #2806 (a component reading its own rest-bag spread directly in JSX,
  // `{rest.header}`) is FIXED — the four template builders in
  // `html-template.ts` now thread `restPropsName` into the same
  // `rewritePropsObjectRef` door the init body already used (#2723), so
  // `rest.x` resolves to `_p.x` in the template the same way it always did
  // in init.
  // #2924 (a component prop whose value is a local signal/memo getter,
  // `<Display value={count} />`) is FIXED — `csrSubstitute` now treats a
  // BARE (uncalled) reference to a `call`-kind substitution entry (a
  // signal/memo getter) as the accessor itself, substituting a thunk over
  // its value (`(() => (5))`) instead of leaving the source-level `count`
  // untouched in the module-scope `template` lambda's `renderChild(...)`
  // props literal.
  // #3313 (a component loop row whose callback destructures its row param,
  // `({ id, tone }) => <Mark key={id} tone={tone} />`) is FIXED — the
  // component-loop plan now passes the loop's `paramBindings` to
  // `buildComponentPropsExpr`, so the row's props getters read
  // `__bfItem().tone` instead of the unbound `tone`.
}
