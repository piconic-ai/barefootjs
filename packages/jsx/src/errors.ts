/**
 * BarefootJS Compiler - Error Definitions
 */

import path from 'node:path'
import type {
  CompilerError,
  ErrorSeverity,
  ErrorSuggestion,
  SourceLocation,
} from './types.ts'

// =============================================================================
// Error Codes
// =============================================================================

export const ErrorCodes = {
  // Directive errors (BF001-BF009)
  MISSING_USE_CLIENT: 'BF001',
  CLIENT_IMPORTING_SERVER: 'BF003',
  // BF004-BF007: constructs a server component (no "use client") cannot
  // carry, because it ships no client JS and serializes no props (#4100).
  // See `server-component-boundary.ts`.
  SERVER_COMPONENT_FUNCTION_PROP: 'BF004',
  SERVER_COMPONENT_EVENT_HANDLER: 'BF005',
  SERVER_COMPONENT_CLIENT_MARKER: 'BF006',
  SERVER_COMPONENT_CONTEXT_PROVIDER: 'BF007',

  // Signal/Memo errors (BF011-BF019). BF012 is retired (see
  // `invalid-signal-usage.audit.test.ts`) — BF013 is the next free slot.
  SIGNAL_OUTSIDE_COMPONENT: 'BF011',
  // A reactive primitive (createSignal/createMemo/createEffect/onMount/
  // onCleanup/createSearchParams) called through a namespace import
  // (`import * as bf from '@barefootjs/client'`, `bf.createSignal(...)`)
  // that the analyzer could not resolve — no shared `ts.Program` was
  // supplied, so `resolvePrimitiveKind`'s checker-based slow path never
  // ran. Same failure shape as BF011: the declaration is silently dropped
  // from the compiled output and every reference to it throws
  // ReferenceError at hydrate. #2771.
  PRIMITIVE_VIA_NAMESPACE_IMPORT: 'BF013',

  // JSX errors (BF021-BF029). BF022 was retired (see
  // `invalid-jsx-attribute.audit.test.ts`) and BF026 is reserved by
  // `spec/callback-fidelity.md` for a future `.map()`-callback-shape
  // diagnostic. The JSX range is full.
  UNSUPPORTED_JSX_PATTERN: 'BF021',
  MISSING_KEY_IN_LIST: 'BF023',
  MISSING_KEY_IN_NESTED_LIST: 'BF024',
  UNSUPPORTED_DESTRUCTURE_REST: 'BF025',
  // The component's return statement resolves to a bare identifier that
  // refers to a local `const`/`let` whose initializer IS JSX (or a
  // JSX-shaped ternary/`&&`/`||`/`??`), e.g. `const __root = <div/>; return
  // __root`. JSX-child position resolves such identifiers through
  // `jsxConstants` / `inlineableJsxConsts` (#547 / #1409), but return
  // position deliberately does not (see `transformExpressionInner`'s
  // docstring) — so the dispatcher's scalar-leaf fallback silently produces
  // no IR and no diagnostic (#2720). Loud stopgap until the analyzer learns
  // to resolve the identifier at return position too.
  RETURN_VALUE_NOT_JSX: 'BF027',
  // #3063: a `'use client'` (or otherwise client-interactive) component
  // whose multi-return `if`/`else` chain has at least one branch wrapped in
  // a bare JSX fragment (`return <>…</>`, no wrapping element). The
  // `ComponentDef`'s `comment: true` / `fragmentRoot: true` client-JS flags
  // (`emit-registration.ts`) are decided ONCE per component from
  // `ir.root.type`, which is always `'if-statement'` here regardless of any
  // individual branch's shape — so the client hydration claim
  // (`materializeComponent`, `packages/client/src/runtime/component.ts`)
  // never learns to look for that branch's comment-scope boundary. SSR and
  // a fresh CSR mount both render the branch correctly; only claiming
  // existing SSR markup during hydration misses it (no `bf-s`, so the
  // branch's own events never bind). See
  // `packages/adapter-tests/limitations/fragment-wrapped-conditional-return-branch-scope.ts`.
  FRAGMENT_WRAPPED_CONDITIONAL_RETURN_BRANCH: 'BF029',
  // A `<Region>` the compiler cannot lower as written: a prop other than a
  // literal `id` / `asChild`, an id with characters an attribute cannot hold
  // verbatim, two regions with one id in a file, or `asChild` without exactly
  // one HTML element child. Before this code, unknown props on `<Region>`
  // (including `id`) were dropped silently.
  INVALID_REGION_USAGE: 'BF028',

  // Scope-unit errors (BF120-BF122): what the compiler can prove about the
  // units a component's scope ids are spelled with (`scope-units.ts`,
  // spec/scope-ids.md).
  DUPLICATE_PERMANENT_KEY: 'BF120',
  UNIT_CROSSING_UNSENDABLE_PROP: 'BF121',
  PERMANENT_KEY_SHADOWED: 'BF122',

  // Component errors (BF043-BF049). BF043 is retired (it warned that props
  // destructuring broke reactivity, which it no longer does) and is the next
  // free slot.
  SIGNAL_GETTER_NOT_CALLED: 'BF044',
  JSX_IN_LOCAL_FUNCTION: 'BF045',
  COMPONENT_REQUIRED_PROP_MISSING: 'BF046',
  // A JSX-typed `const X = <jsx/>` declared inside an early-return
  // `if`-block is referenced inside a raw-captured callback body
  // (`ref={(el) => use(X)}`, `onClick={() => use(X)}`). The
  // multi-return pipeline has no way to keep the JSX live as a
  // runtime value here — substituting the JSX literal into the
  // emitted callback body would produce TS JSX inside a JS string
  // (invalid), and leaving the bare identifier produces a runtime
  // ReferenceError at hydrate. Fail loud with workaround pointers
  // (#1414 cell 5).
  JSX_BRANCH_LOCAL_IN_CALLBACK: 'BF047',
  // A `'use client'` file's emitted template references a same-file
  // sibling component (`<NavIcon .../>`, a `.map()` child, …) whose own
  // body never produced a template — most commonly a multi-return JSX
  // dispatch (`switch` / `if`-`else` chain) that `compileMultipleComponents`
  // silently dropped from its output. Pre-fix this compiled clean and threw
  // `ReferenceError: <Name> is not defined` at SSR/hydrate time (#2556). The
  // equivalent shape in a NON-"use client" file is fine — #932 preserves the
  // helper verbatim instead of compiling it as a component — so this code
  // fires only for the client-component compilation path.
  SIBLING_COMPONENT_NOT_COMPILED: 'BF048',
  // A prop typed as a host rich type whose `JSON.stringify` output is not
  // revivable (`Map`, `Set`, `BigInt`, …) is used by this component's own
  // client code (a handler, an effect) — regardless of whether a method is
  // called on it, since `checkRichTypeMethodCalls`'s BF021 only walks
  // template-lowered expression positions and never sees a handler/effect
  // body either way. The prop still crosses the `bf-p` hydration boundary as
  // JSON and arrives de-riched (or, for `BigInt`, fails to serialize at all,
  // throwing at SSR render). Sibling of BF021 for the "client-side use"
  // shape, which BF021's template-only walk can never reach (#2643).
  RICH_TYPE_PROP_NOT_HYDRATABLE: 'BF049',

  // Import errors (BF050-BF059)
  SHARED_PROGRAM_REQUIRED: 'BF050',
  WRONG_PACKAGE_IMPORT: 'BF051',
  // A bare `<Async>` / `<Region>` tag was used without importing it from
  // `@barefootjs/client`. The built-ins are recognised import-scoped (#1915),
  // so an unimported tag with the built-in name is either a forgotten import
  // or an undeclared component — fail loud with the import to add.
  BUILTIN_REQUIRES_IMPORT: 'BF054',

  // A relative `.ts` module inlined into a client bundle (`resolveRelativeImports`'s
  // top-level IIFE wrap) was asked for a name it does not export. The IIFE's
  // `return { … }` has no binding for that name, so the reference throws
  // `ReferenceError: <name> is not defined` at load — killing the page's
  // client JS before hydrate. Fail the build instead of shipping the
  // dangling reference (#2432).
  INLINED_IMPORT_MISSING_EXPORT: 'BF055',

  // `@barefootjs/client`'s `formatDate` called directly by name in a
  // template-lowered position (#3089). `formatDate` is compiler ABI — the
  // lowering TARGET of the `.toLocaleDateString()` sugar, emitted by the
  // compiler itself — never an authored API, so this is a POLICY refusal
  // (not a per-adapter capability gap) and fires identically on every
  // adapter including Hono. See `format-date-refusal.ts`.
  FORMAT_DATE_AUTHORED_CALL: 'BF056',

  // A module-level declaration or a value import binds the name of a
  // `@barefootjs/client/runtime` helper (`insert`, `hydrate`, `qsa`, …) and
  // the compiled client JS calls that name (#3537). The call may be the
  // compiler's own, which the user's binding would capture. Before import
  // detection resolved scopes, this shape emitted the binding next to a
  // runtime import of the same name: a duplicate-declaration SyntaxError.
  RUNTIME_HELPER_NAME_COLLISION: 'BF057',

  // Init statement errors (BF052)
  UNDECLARED_INIT_STATEMENT_REFERENCE: 'BF052',

  // Stripped-import diagnostics (BF053) — a relative import was removed
  // from a compiled client bundle (e.g. a sibling '.tsx' deferred to its
  // own client JS, an unresolved path, or a circular relative dep) but
  // the binding name still appears as a value reference in the bundle.
  // Silent strips here surface as runtime `ReferenceError`; making the
  // strip a build-time error closes the gap. See piconic-ai/barefootjs#1227.
  STRIPPED_CLIENT_IMPORT_REFERENCED: 'BF053',

  // Stage-violation errors (BF060-BF069) — cross-scope references the
  // staged-IR refactor (#1138) surfaces structurally rather than
  // hiding behind silent fallbacks. All three are hard errors: at
  // the offending template position the SSR HTML observably differs
  // from the intended output (missing attribute, permanently-empty
  // text, wrong conditional branch, or zero-item loop), and the
  // pipeline has no slot for hydrate to recover from. The diagnostic
  // is gated on `templateRiskyNames` in `compute-inlinability.ts` so
  // safe-fallback positions (component props, slotted JSX
  // expressions, `/* @client */` wrappers) don't trigger — those
  // shapes recover at hydrate without a visible artefact.
  STAGE_REACTIVE_IN_TEMPLATE: 'BF060',
  STAGE_INIT_LOCAL_IN_TEMPLATE: 'BF061',
  STAGE_AWAIT_IN_TEMPLATE: 'BF062',
  // An element's `ref` callback unconditionally writes an attribute
  // (`el.setAttribute('<name>', …)` / `el.dataset.<x> = …`) at mount —
  // directly, or at the top level of a directly nested `createEffect` /
  // `onMount` — that the element's own JSX never renders. A `ref` callback
  // never runs at SSR, so the server HTML always lacks the attribute and
  // the first client pass adds it: pre- and post-hydration DOM differ (a
  // visible snap). Narrowed to that decidable, always-divergent shape: an
  // attribute the JSX DOES render (e.g. a `data-state="closed"` literal an
  // effect later overwrites) is out of scope, since the literal is often
  // exactly the value the effect computes on its first run. Escapable with
  // `/* @client */` before the ref expression. See
  // `packages/adapter-tests/limitations/ref-effect-attr-state-ssr.ts`.
  REF_ATTR_ABSENT_AT_SSR: 'BF063',
  // A `ref` callback portals an element out of a `.map()` row
  // (`createPortal(el, document.body, { ownerScope })`), but the row cannot
  // be paired with the portaled element at hydration: the loop is nested or
  // unkeyed, or the element is forwarded as a child component's children.
  // SSR would place the element at its portal outlet with nothing linking it
  // back to its row, so its delegated event handlers would stop running
  // after hydration (#3318). A keyed top-level row is supported.
  ROW_PORTAL_UNPAIRABLE: 'BF064',
  // A `'use client'` component's markup writes a component binding while it
  // renders (`{++nextId}`, a `.map()` row incrementing a counter, a
  // callback any call in the markup may run in place), outside a function
  // the markup hands on (an attribute / prop value, or a wrapped event
  // handler; `markupTiming`). The client template runs at module scope
  // and cannot write the binding, and init re-evaluates only reactive
  // positions, so a client-side mount would silently lose the written
  // value. Refused instead (`markWrittenBindings`, analyzer.ts).
  STAGE_WRITE_IN_MARKUP: 'BF065',

  // Inline JSX-callback synthesis errors (BF080-BF089) — raised by the
  // preprocess-inline-jsx-callbacks pass (#1211) when an inline JSX-
  // returning arrow cannot be safely hoisted into a synthesized
  // module-scope component.
  INLINE_JSX_CALLBACK_CAPTURE: 'BF080',

  // Reactive factory errors (BF110-BF119)
  UNRECOGNIZED_REACTIVE_FACTORY: 'BF110',
  REACTIVE_FACTORY_RENAME_UNSUPPORTED: 'BF111',
  REACTIVE_FACTORY_MODULE_CAPTURE: 'BF112',
  REACTIVE_FACTORY_IMPORT_COLLISION: 'BF113',
  REACTIVE_FACTORY_PARAM_SHADOWED: 'BF114',
  // A tuple destructure of `createSignal`/`createMemo` whose element count
  // the factory doesn't return (#3159). Before this code existed, an
  // over-arity destructure (`const [a, b, c] = createSignal(...)`) silently
  // dropped the WHOLE declaration from the compiled output — every
  // reference then fell through to an unrelated same-name prop accessor if
  // one happened to exist, or threw ReferenceError at hydrate if not.
  REACTIVE_FACTORY_ARITY_MISMATCH: 'BF115',
  // An authored `createSignal`/`createMemo` call with more arguments than
  // the primitive accepts (#3159). Before this code existed, the extra
  // argument(s) were silently dropped from the emitted client JS.
  REACTIVE_FACTORY_EXTRA_ARGUMENTS: 'BF116',
  // An async action's accessors (`action.isPending()` / `action.error()`, from
  // `createQuery` or `createMutation`), or the action itself, read in a
  // template-lowered position where their seed would not render like Hono
  // (#3165; #3166 seeds the positions where it does). Refused on every
  // adapter including Hono. See `async-action-refusal.ts`.
  ASYNC_ACTION_READ_IN_TEMPLATE: 'BF117',
  // An `initial` option passed to `createMutation` (#3210). A mutation has no
  // initial request to seed from (spec/async.md §7.4): its value is
  // `undefined` until the action is called, and the runtime ignores the key.
  MUTATION_INITIAL_OPTION: 'BF118',
} as const

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes]

// =============================================================================
// Error Messages
// =============================================================================

const errorMessages: Record<ErrorCode, string> = {
  [ErrorCodes.MISSING_USE_CLIENT]:
    "'use client' directive required for components with createSignal or event handlers",
  [ErrorCodes.CLIENT_IMPORTING_SERVER]:
    'Client component cannot import server component',
  [ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP]:
    'A component without "use client" cannot pass a function to a client component',
  [ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER]:
    'A component without "use client" cannot attach an event handler or a ref',
  [ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER]:
    'A component without "use client" cannot contain a /* @client */ expression',
  [ErrorCodes.SERVER_COMPONENT_CONTEXT_PROVIDER]:
    'A component without "use client" cannot render a Context.Provider',

  [ErrorCodes.SIGNAL_OUTSIDE_COMPONENT]:
    'Module-level reactive declaration (createSignal / createMemo) is not allowed. ' +
    'The downstream codegen drops the declaration silently and every reference becomes a ReferenceError at SSR and at hydrate. ' +
    'Move the declaration inside a component function so each mount gets its own state.',
  [ErrorCodes.PRIMITIVE_VIA_NAMESPACE_IMPORT]:
    "Reactive primitive called through a namespace import of '@barefootjs/client' (import * as ns) is not recognized; " +
    'the declaration is dropped and its references throw ReferenceError at hydrate. Import the primitive by name instead.',

  [ErrorCodes.UNSUPPORTED_JSX_PATTERN]: 'Unsupported JSX pattern',
  [ErrorCodes.MISSING_KEY_IN_LIST]:
    'Missing key attribute in list rendering. Add a key prop for efficient updates',
  [ErrorCodes.MISSING_KEY_IN_NESTED_LIST]:
    'Nested .map() loop requires key attribute for event delegation. Add a key prop to elements in the inner loop',
  [ErrorCodes.UNSUPPORTED_DESTRUCTURE_REST]:
    // Despite the legacy `UNSUPPORTED_DESTRUCTURE_REST` name, this code now
    // fires only for shapes that are valid TypeScript but unrepresentable in
    // IR — currently just non-literal computed property keys (`{ [KEY]: v }`).
    // Rest elements themselves were lowered in #1244 / #1309; the constant
    // keeps its name so external consumers' `e.code === 'BF025'` checks remain
    // stable.
    'Computed property key in .map() callback destructure is not supported. Rewrite the callback to destructure explicit bindings (e.g., `({ a, b }) => ...`) so the compiler can rewrite references to per-item signal accessors.',

  [ErrorCodes.RETURN_VALUE_NOT_JSX]:
    "Component's return value is not recognized as JSX — return the JSX expression directly instead of binding it to a local variable first.",

  [ErrorCodes.FRAGMENT_WRAPPED_CONDITIONAL_RETURN_BRANCH]:
    'A fragment-wrapped branch of a multi-return client component is never hydrated: the client only decides once per component whether its root scope is comment-based, so this branch renders correctly at SSR and on a fresh client mount, but its events never bind after hydrating existing server HTML. Wrap this branch\'s JSX in a real element instead of a bare fragment (`<>…</>` → `<div>…</div>`), or add /* @client */ immediately before the fragment to compile it anyway and accept the known hydration gap.',

  [ErrorCodes.INVALID_REGION_USAGE]:
    '<Region> takes only a literal id (letters, digits, _ . : -, unique in the file) and a literal asChild; with asChild it needs exactly one HTML element child.',

  [ErrorCodes.DUPLICATE_PERMANENT_KEY]:
    'Two `data-bf-permanent` nodes in one file have the same literal key. The router keeps one live node per key, and the scope ids of the two would share a unit.',
  [ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP]:
    'A component rendered in another unit (a <Region>, a permanent node) initializes on its own and takes serializable props only: it cannot take a function, a signal or a memo from the component that hosts it.',
  [ErrorCodes.PERMANENT_KEY_SHADOWED]:
    'A loop or callback inside a `data-bf-permanent` node binds a name the node\'s key reads, so a component below would be placed in a unit named from the inner value.',

  [ErrorCodes.SIGNAL_GETTER_NOT_CALLED]:
    'Signal/memo getter passed without calling it. Use getter() to read the value.',
  [ErrorCodes.JSX_IN_LOCAL_FUNCTION]:
    'Local function returns JSX but cannot be inlined. Extract it as a top-level PascalCase component or use a single return statement.',

  [ErrorCodes.COMPONENT_REQUIRED_PROP_MISSING]:
    'Built-in component is missing a required prop.',

  [ErrorCodes.JSX_BRANCH_LOCAL_IN_CALLBACK]:
    "JSX-typed local declared inside an `if`-block cannot be referenced from a callback body (ref / event handler). " +
    "Render it as a child instead: `<div ref={...}>{local}</div>`.",

  [ErrorCodes.SIBLING_COMPONENT_NOT_COMPILED]:
    "Referenced component did not compile to a template, so this reference would throw " +
    "`ReferenceError` at render time. Multi-return JSX dispatch (a `switch` or `if`/`else` " +
    "chain across multiple JSX-returning branches) cannot compile as a component in a " +
    "'use client' file. Extract it to a separate non-\"use client\" file (where it is preserved " +
    "verbatim, see #932), or rewrite it as a single-return ternary/conditional chain so the " +
    "component pipeline can compile it.",

  [ErrorCodes.RICH_TYPE_PROP_NOT_HYDRATABLE]:
    'Rich-typed prop cannot cross the bf-p hydration boundary as JSON.',

  [ErrorCodes.SHARED_PROGRAM_REQUIRED]:
    'Shared ts.Program required for type-based reactivity classification. This source imports a Reactive<T>-branded library (e.g. @barefootjs/form) whose getters cannot be classified by regex alone. Pass `options.program` (built via `createProgramForCorpus`) so the analyzer can resolve the brand through the TypeChecker.',

  [ErrorCodes.WRONG_PACKAGE_IMPORT]:
    'Import from wrong package.',

  [ErrorCodes.FORMAT_DATE_AUTHORED_CALL]:
    'formatDate cannot be called directly — it is compiler ABI, not an authored API.',

  [ErrorCodes.RUNTIME_HELPER_NAME_COLLISION]:
    'This module-level name is also a BarefootJS runtime helper, and the compiled client JS calls it. ' +
    'Rename the declaration, or import it under an alias.',

  [ErrorCodes.BUILTIN_REQUIRES_IMPORT]:
    "Built-in <Async> / <Region> must be imported from '@barefootjs/client'. " +
    'The compiler recognises these tags by their import (not by tag name), ' +
    'so an unimported tag with this name is treated as an undeclared component.',

  [ErrorCodes.UNDECLARED_INIT_STATEMENT_REFERENCE]:
    'Init statement references an undeclared identifier. Declare it at module scope, inside the component, or import it — otherwise ESM strict mode throws ReferenceError at runtime.',

  [ErrorCodes.STRIPPED_CLIENT_IMPORT_REFERENCED]:
    "Import was stripped from the client bundle but its binding is still referenced. Client components ('use client' .tsx) are not callable as plain functions from imperative .ts modules — render them as JSX from a 'use client' parent instead. If the flagged name is a local shadow rather than the stripped import, please file an issue.",

  [ErrorCodes.INLINED_IMPORT_MISSING_EXPORT]:
    'An inlined relative import requests a name the target module does not export. The client bundle would throw ReferenceError at load.',

  [ErrorCodes.STAGE_REACTIVE_IN_TEMPLATE]:
    'Reactive binding (signal getter or memo) referenced from template scope. The template lambda runs at module scope without the reactive context, so the value cannot be evaluated at SSR. Wrap the JSX expression in /* @client */ to defer it to hydrate, or restructure so the template uses a prop or static value.',

  [ErrorCodes.STAGE_INIT_LOCAL_IN_TEMPLATE]:
    'Init-scope local referenced from template scope. The template lambda runs at module scope (via render() / renderChild()) and cannot reach init-body locals. Wrap the JSX expression in /* @client */, or lift the value to a prop or module-scope const.',

  [ErrorCodes.STAGE_AWAIT_IN_TEMPLATE]:
    'AwaitExpression in template scope. The generated template and init functions are synchronous — a bare `await` produces a SyntaxError at parse time. Move the await into the component body (before the return) or into an onMount/effect callback, and pass the resolved value to JSX.',
  [ErrorCodes.REF_ATTR_ABSENT_AT_SSR]:
    'A ref callback writes an attribute on mount that the element\'s JSX never renders. A ref callback never runs at SSR, so the server HTML lacks the attribute and hydration adds it — the DOM visibly changes at the hydrate boundary.',

  [ErrorCodes.ROW_PORTAL_UNPAIRABLE]:
    'A ref callback portals an element out of a .map() row that hydration cannot pair with the element (the row root itself, a nested or unkeyed loop, an element inside a reactive conditional in the row, or an element inside a child component\'s children), so its event handlers would stop running after hydration.',
  [ErrorCodes.STAGE_WRITE_IN_MARKUP]:
    "A client component's markup writes a component binding while it renders (an assignment or ++/-- outside an event handler), which the client template cannot reproduce.",

  [ErrorCodes.INLINE_JSX_CALLBACK_CAPTURE]:
    "Inline JSX-returning arrow function captures a non-module identifier. Extract the callback into a top-level 'use client' component (e.g. `function MyNode(n) { return <div/> }` then `renderNode={MyNode}`) or pass captured values via component props.",

  [ErrorCodes.UNRECOGNIZED_REACTIVE_FACTORY]:
    'Tuple destructuring of a non-reactive factory call. The compiler only recognizes createSignal / createMemo calls and same-file helpers that wrap them with a single `return [a, b]` exit.',

  [ErrorCodes.REACTIVE_FACTORY_RENAME_UNSUPPORTED]:
    'Reactive factory object return/destructure must use shorthand properties only. ' +
    'Property renames (`{ lists: myLists }`), defaults, and rest elements are not ' +
    'supported — destructure with the factory\'s own property names.',

  [ErrorCodes.REACTIVE_FACTORY_MODULE_CAPTURE]:
    'Imported reactive factory references bindings from its own module scope, so its ' +
    'body cannot be inlined into the component file. Move those helpers into the ' +
    'component file, pass them to the factory as parameters, or define the factory ' +
    'in the component file.',

  [ErrorCodes.REACTIVE_FACTORY_IMPORT_COLLISION]:
    'Inlining an imported reactive factory requires re-importing one of its helper ' +
    'imports into this file, but that name is already bound here to something else. ' +
    "Rename the conflicting binding in this file, or alias the import in the factory's own file.",

  [ErrorCodes.REACTIVE_FACTORY_PARAM_SHADOWED]:
    'Reactive factory parameter is shadowed by a nested declaration inside the factory body, so argument substitution at the inline site would be ambiguous. Rename the inner binding so it does not collide with the parameter.',

  [ErrorCodes.REACTIVE_FACTORY_ARITY_MISMATCH]:
    "Tuple destructure of 'createSignal'/'createMemo' does not match the number of " +
    'elements the factory returns. `createSignal` returns `[getter, setter]` (destructure ' +
    '1 or 2 elements); `createMemo` returns a single getter (do not destructure it as an ' +
    'array at all).',

  [ErrorCodes.REACTIVE_FACTORY_EXTRA_ARGUMENTS]:
    "'createSignal'/'createMemo' call passes more arguments than the primitive accepts " +
    '(`createSignal(initialValue?)`, `createMemo(computeFn)`, `createSearchParams()`). The extra argument(s) are ' +
    'silently dropped from the compiled client JS.',

  [ErrorCodes.ASYNC_ACTION_READ_IN_TEMPLATE]:
    "An async action's accessors (`isPending()` / `error()`) cannot be read in this template position — " +
    'the request function never runs on the server, so there is no value to render.',
  [ErrorCodes.MUTATION_INITIAL_OPTION]:
    '`createMutation` takes no `initial` option — a mutation has no initial request to seed its value from. ' +
    'Use `createQuery` for a value that needs an initial state.',
}

// =============================================================================
// Error Factory
// =============================================================================

export function createError(
  code: ErrorCode,
  loc: SourceLocation,
  options?: {
    severity?: ErrorSeverity
    message?: string
    suggestion?: ErrorSuggestion
  }
): CompilerError {
  // Guard against silent failure when a stale build of this package is
  // loaded by a consumer: if `code` is `undefined` (typically because a
  // newer source-level ErrorCodes entry isn't present in the compiled
  // artifact), every error this consumer creates would otherwise carry
  // `code: undefined` and pass through downstream `errors[i].code ===
  // 'BFxxx'` checks as `undefined` — a runtime ReferenceError waiting to
  // happen. Fail loud at the construction site instead.
  if (code === undefined || !(code in errorMessages)) {
    throw new Error(
      `createError: unknown error code ${JSON.stringify(code)}. ` +
        `This usually means a consumer is loading a stale build of @barefootjs/jsx ` +
        `that predates the ErrorCodes entry, or the code was renamed without ` +
        `updating callers.`,
    )
  }
  return {
    code,
    severity: options?.severity ?? 'error',
    message: options?.message ?? errorMessages[code],
    loc,
    suggestion: options?.suggestion,
  }
}

export function createWarning(
  code: ErrorCode,
  loc: SourceLocation,
  options?: {
    message?: string
    suggestion?: ErrorSuggestion
  }
): CompilerError {
  return createError(code, loc, { ...options, severity: 'warning' })
}

export function createInfo(
  code: ErrorCode,
  loc: SourceLocation,
  options?: {
    message?: string
    suggestion?: ErrorSuggestion
  }
): CompilerError {
  return createError(code, loc, { ...options, severity: 'info' })
}

// =============================================================================
// Code Frame Generator
// =============================================================================

export function generateCodeFrame(
  source: string,
  loc: SourceLocation,
  contextLines = 2
): string {
  const lines = source.split('\n')
  const startLine = Math.max(0, loc.start.line - 1 - contextLines)
  const endLine = Math.min(lines.length, loc.end.line + contextLines)

  const frameLines: string[] = []
  const lineNumWidth = String(endLine).length

  for (let i = startLine; i < endLine; i++) {
    const lineNum = i + 1
    const isErrorLine = lineNum >= loc.start.line && lineNum <= loc.end.line
    const prefix = isErrorLine ? '>' : ' '
    const paddedLineNum = String(lineNum).padStart(lineNumWidth)

    frameLines.push(`${prefix} ${paddedLineNum} | ${lines[i]}`)

    // Add underline for error lines
    if (isErrorLine) {
      const startCol = lineNum === loc.start.line ? loc.start.column : 0
      const endCol =
        lineNum === loc.end.line ? loc.end.column : lines[i].length

      const padding = ' '.repeat(lineNumWidth + 4 + startCol)
      const underline = '^'.repeat(Math.max(1, endCol - startCol))
      frameLines.push(`${padding}${underline}`)
    }
  }

  return frameLines.join('\n')
}

// =============================================================================
// Error Formatter
// =============================================================================

// path.relative produces `..`-prefixed results when `from` is outside
// `projectDir`. For dependency files surfaced through the analyzer
// (node_modules, sibling workspaces) that's noisier than the absolute
// path the developer can copy into their editor, so we fall back to
// the raw path in that case.
function relativizePath(filePath: string, projectDir: string): string {
  if (!path.isAbsolute(filePath)) return filePath
  const rel = path.relative(projectDir, filePath)
  if (!rel || rel.startsWith('..')) return filePath
  return rel
}


export function formatError(
  error: CompilerError,
  source?: string,
  options?: { projectDir?: string },
): string {
  // Lowercase severity matches the prose convention in
  // `docs/core/advanced/error-codes.md` (`error[BF001]:`) — that doc IS the
  // rendering contract referenced by `bf guide advanced/error-codes`, so
  // keep the wire format aligned with the reference rather than the
  // function's old uppercase shape.
  const severityLabel = error.severity
  const lines: string[] = []

  // Strip the project root so the `--> file:line:col` row stays terse
  // in CLI output — absolute paths blow past 80 columns on most
  // checkouts and obscure the line/column at the tail. The compiler
  // itself can't know the project root (it sees one file at a time),
  // so the CLI/preview passes it in here.
  const displayFile = options?.projectDir
    ? relativizePath(error.loc.file, options.projectDir)
    : error.loc.file

  lines.push(`${severityLabel}[${error.code}]: ${error.message}`)
  lines.push('')
  lines.push(
    `  --> ${displayFile}:${error.loc.start.line}:${error.loc.start.column}`
  )

  if (source) {
    lines.push('   |')
    const frame = generateCodeFrame(source, error.loc)
    lines.push(
      frame
        .split('\n')
        .map((l) => `   ${l}`)
        .join('\n')
    )
    lines.push('   |')
  }

  if (error.suggestion) {
    lines.push(`   = help: ${error.suggestion.message}`)
    if (error.suggestion.replacement) {
      lines.push('')
      lines.push(`   ${error.suggestion.replacement}`)
    }
  }

  return lines.join('\n')
}

// =============================================================================
// Internal Invariants
// =============================================================================

/**
 * Throws when an internal compiler contract is violated. Use for AST shapes
 * the TypeScript parser already rules out — if the branch fires, an upstream
 * producer (codemod, AST transformer, malformed-source path) handed us a node
 * that should not exist. Distinct from user-facing diagnostics (BF0xx) so a
 * thrown stack points at the broken caller instead of being swallowed into a
 * misleading per-source error message.
 */
export class InternalInvariantError extends Error {
  constructor(message: string) {
    super(`barefoot internal invariant: ${message}`)
    this.name = 'InternalInvariantError'
  }
}

export function internalInvariant(
  cond: unknown,
  message: string,
): asserts cond {
  if (!cond) {
    throw new InternalInvariantError(message)
  }
}

// =============================================================================
// Source Location Helpers
// =============================================================================

export function createLocation(
  file: string,
  startLine: number,
  startColumn: number,
  endLine: number,
  endColumn: number
): SourceLocation {
  return {
    file,
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
  }
}

export function mergeLocations(
  start: SourceLocation,
  end: SourceLocation
): SourceLocation {
  return {
    file: start.file,
    start: start.start,
    end: end.end,
  }
}
