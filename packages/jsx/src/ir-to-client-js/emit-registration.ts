/**
 * Constants resolution, template generation, and hydration registration.
 * Handles inlinable constants analysis, signal/memo maps for CSR,
 * and the final hydrate() call emission.
 */

import { clientPropsAlias } from '../generated-name-spellings.ts'
import type { ComponentIR, ConstantInfo, IRNode, ReferencesGraph, SignalInfo } from '../types.ts'
import type { ClientJsContext } from './types.ts'
import { PROPS_PARAM, componentDefScopeFlags, initFunctionName, templateParams } from './utils.ts'
import { collectReactiveGetterNames } from '../analyzer-context.ts'
import { computeInlinability, toLegacyInlinability } from './compute-inlinability.ts'
import { canGenerateStaticTemplate, irToComponentTemplate, generateCsrTemplate } from './html-template.ts'
import { templateBindingPlan } from './template-const-bindings.ts'
import { csrSubstitute, type CsrEnv } from './csr-substitute.ts'
import { markupSlotIdsOf } from './markup-slots.ts'
import { nameForRegistryRef } from './component-scope.ts'
import { resolveRestSpreadNames } from './prop-handling.ts'
import { writesAnyBinding } from '../props-binding.ts'
import { stringifyRenderLiteral } from '../static-literal.ts'

function csrTemplateConstant(constant: ConstantInfo): ConstantInfo {
  const parsed = constant.renderValue
  // Ordinary expressions such as `void 0` already run as JS in CSR.
  if (!parsed || parsed.kind === 'unsupported') return constant
  if (!constant.containsArrow && constant.parsed?.kind !== 'call') return constant
  const value = stringifyRenderLiteral(parsed)
  return { ...constant, parsed, value, templateValue: value, containsArrow: false, freeIdentifiers: new Set() }
}

/**
 * Resolve chained references within a constants map.
 * If constant A references constant B, replace B's name in A's value with
 * B's resolved value. The substitution runs on the expression tree
 * (`csrSubstitute`), so a constant's name inside a string or template
 * literal, a member name, or a binding that shadows it is never replaced,
 * and an object-literal shorthand expands to `name: (value)` (#3535).
 *
 * When `freeIdsMap` is supplied, it is updated in place to the free
 * identifiers of each resolved value, so downstream callers
 * (`toLegacyInlinability` unsafe-ref check, #1267) can read a
 * transitively-closed free-id map without re-scanning the resolved string.
 * A constant whose recorded free ids name no other constant is skipped.
 */
export function resolveChainedRefs(constants: Map<string, string>, freeIdsMap?: Map<string, Set<string>>): void {
  for (const [constName, constValue] of constants) {
    const freeIds = freeIdsMap?.get(constName)
    if (freeIds && ![...freeIds].some(id => id !== constName && constants.has(id))) continue
    // Every other constant, not only the recorded free ids: a substituted
    // value can bring in a name the original value did not mention.
    const env: CsrEnv = { substitutions: new Map(), propsObjectName: null }
    for (const [otherName, otherValue] of constants) {
      if (otherName === constName) continue
      env.substitutions.set(otherName, { kind: 'identifier', replacement: otherValue, freeIdentifiers: new Set() })
    }
    const { rewritten, freeIdentifiers } = csrSubstitute(constValue, env)
    if (rewritten === constValue) continue
    constants.set(constName, rewritten)
    if (freeIds) {
      freeIds.clear()
      for (const id of freeIdentifiers) freeIds.add(id)
    }
  }
}

/**
 * Build the inlinable constants map and unsafe local names set from a context.
 *
 * Thin adapter over `computeInlinability` — the tagged-union classifier
 * lives in `compute-inlinability.ts`; this function reconstructs the
 * legacy Map/Set shape for the template pipeline.
 */
export function buildInlinableConstants(
  ctx: ClientJsContext,
  graph: ReferencesGraph,
  irRoot: IRNode,
): {
  inlinableConstants: Map<string, string>
  unsafeLocalNames: Set<string>
} {
  const templateContext = { ...ctx, localConstants: ctx.localConstants.map(csrTemplateConstant) }
  const analysis = computeInlinability(templateContext, graph, irRoot)
  return toLegacyInlinability(analysis, resolveChainedRefs, templateContext)
}

/**
 * Materialise the CSR-inlining map from the context's `csrInlinable`
 * side map (populated by `populateCsrInlinable` during
 * `compute-inlinability`, #1277). Replaces `buildCsrInlinableConstants`
 * — the AST substitution + chain resolution now lives upstream.
 *
 * Excludes constants whose entry is `null` (unsafe to inline) — those
 * are also folded into the unsafe set `generateCsrTemplate` uses
 * internally (see `mergeCsrNullUnsafe` in html-template.ts, #2106), so
 * every caller of `generateCsrTemplate` gets a consistent
 * substitute-or-fallback decision with no extra wiring required here.
 */
export function csrInlinableConstantsFromCtx(ctx: ClientJsContext): Map<string, string> {
  const out = new Map<string, string>()
  for (const [name, entry] of ctx.csrInlinable) {
    if (entry) out.set(name, entry.rewrittenValue)
  }
  return out
}

/**
 * Build the `template:` ComponentDef entry text for a generated
 * `templateHtml` string.
 *
 * When the component holds one or more env signals (`createSearchParams()`,
 * #2057), the template lambda destructures its own copy of each getter in
 * a block-body prelude before returning the template literal:
 *
 *     template: (_p) => { const [sp] = createSearchParams(); return `...` }
 *
 * instead of the plain expression-body form:
 *
 *     template: (_p) => `...`
 *
 * The template lambda runs at module scope (`render()` / `renderChild()`),
 * but an env-signal getter is otherwise only ever destructured inside
 * `init...` — so a template that calls the getter directly (`sp()`,
 * `searchParams()`) ReferenceErrors the moment it runs (#2654). Before
 * #2057, `searchParams` was a bare module-scope import and the same
 * template-body call worked by accident; #2057 moved it behind
 * `const [sp] = createSearchParams()` without updating template emission.
 *
 * The prelude is emitted whenever the component HAS an env signal —
 * never gated on whether `templateHtml` textually mentions the getter.
 * Scanning already-emitted template HTML for a getter name would be a
 * string/regex parse of emitted JS, which CLAUDE.md's parse rule forbids.
 * Unconditional emission is safe because `createSearchParams()`
 * (`packages/client/src/reactive.ts`) only returns the shared
 * `searchParamsTuple` module singleton — no side effect — so declaring it
 * in a prelude the template body doesn't end up using costs nothing.
 *
 * `envFactory` is expected to always be set alongside `envReader` (the
 * analyzer sets both together, #2057) — the `undefined` branch is a
 * defensive fallback: if it's ever missing, skip that signal's prelude
 * line entirely rather than guessing a canonical factory name, leaving
 * that one signal's template reference exactly as unsound as before this
 * fix (never worse).
 */
export function buildTemplateDefPart(
  ctx: ClientJsContext, templateHtml: string, params: string, signals = ctx.signals,
): string {
  const envDecls = signals
    .filter((s): s is SignalInfo & { envFactory: string } => Boolean(s.envReader) && Boolean(s.envFactory))
    .map((s) => `const [${s.getter}] = ${s.envFactory}()`)
  const propsAlias = clientPropsAlias(ctx.generatedNameSpellings)
  if (propsAlias) envDecls.unshift(`const ${propsAlias} = ${PROPS_PARAM}`)
  if (envDecls.length === 0) {
    return `template: (${params}) => \`${templateHtml}\``
  }
  return `template: (${params}) => { ${envDecls.join('; ')}; return \`${templateHtml}\` }`
}

/** Emit hydrate() call that registers component, template, and hydrates. */
/**
 * Generate the closing brace for the init function and the hydrate() call.
 * Returns the hydrate line separately so it can be appended after props renaming,
 * preventing double-replacement of props references in template expressions.
 */
export function emitRegistrationAndHydration(
  lines: string[],
  ctx: ClientJsContext,
  _ir: ComponentIR,
  graph: ReferencesGraph,
  /**
   * Precomputed inlinability. `buildInlinableConstants` is side-effectful
   * (pushes BF060/BF061 diagnostics into `ctx.warnings`); the caller in
   * `generate-init.ts` runs it once and forwards it here so phases that
   * also need `unsafeLocalNames` can share the result without surfacing
   * duplicate warnings (#1247).
   */
  inlinability?: { inlinableConstants: Map<string, string>; unsafeLocalNames: Set<string> },
): string {
  const name = ctx.componentName

  lines.push(`}`)
  lines.push('')

  const reactiveGetterNames = collectReactiveGetterNames(ctx.signals, ctx.memos)
  const { inlinableConstants, unsafeLocalNames } = inlinability ?? buildInlinableConstants(ctx, graph, _ir.root)

  // Build rest spread names: these are rest/props spreads handled by
  // applyRestAttrs, not spreadAttrs — #2723: includes any `const x__alias
  // = x` hop onto the rest/props binding (see `resolveRestSpreadNames`'s
  // docstring in prop-handling.ts).
  const restSpreadNames = resolveRestSpreadNames(ctx)

  // Two distinct shapes share the `comment: true` (proxy-scoped) def flag,
  // but need OPPOSITE runtime treatment of the def's own scope id
  // (component.ts's `materializeComponent`, #2722):
  //   - `root.type === 'fragment'`: a genuine fragment root. Its rendered
  //     markup carries NO scope id of its own (SSR moves it into the
  //     wrapping `<!--bf-scope:-->` comment, `wrapWithScopeComment` in
  //     hono-adapter.ts) — CSR mount must generate one just the same, or
  //     every nested `renderChild()` call loses the parent-prefixed naming
  //     `_parentScopeId` provides and falls back to a random per-child id
  //     (#1627's fallback), diverging from SSR/hydrate.
  //   - `root.type === 'component'`: the render-prop / "root is a single
  //     child call" case (#2649). The child's OWN markup already carries
  //     ITS OWN real scope id — the wrapping comment marks a scope with no
  //     DOM presence of its own, and `materializeComponent` must leave
  //     `scopeId` null so it doesn't stamp over (or duplicate) the child's.
  // Both flags come from `componentDefScopeFlags` (utils.ts), shared with
  // the template-only registration path (`generateTemplateOnlyMount`).

  // Build ComponentDef object for hydrate()
  const defParts: string[] = [`init: ${initFunctionName(name)}`]
  // A component that writes a binding (`writesAnyBinding`) always takes the
  // CSR template below: only that emitter checks each expression for a
  // write (`csrSubstitute`'s `writes`) and leaves it to init, so no template
  // path can carry `++start` into module scope, where `start` does not exist.
  if (!writesAnyBinding(ctx) && canGenerateStaticTemplate(_ir.root, reactiveGetterNames, inlinableConstants, unsafeLocalNames)) {
    const markupSlotIds = markupSlotIdsOf(ctx)
    const templateHtml = irToComponentTemplate(_ir.root, inlinableConstants, restSpreadNames, ctx.propsObjectName, markupSlotIds, ctx.restPropsName, templateBindingPlan(ctx), unsafeLocalNames)
    if (templateHtml) {
      defParts.push(buildTemplateDefPart(ctx, templateHtml, templateParams(_ir.root, ctx.generatedNameSpellings)))
    }
  } else {
    // CSR fallback: emit for all components that can't generate static templates.
    // Components may be imported and used in conditional branches in other files,
    // where renderChild() needs a registered template to render HTML correctly.
    // Substitution data (signal initial values, memo bodies, chain-resolved
    // const inlines) is read directly from `ctx.csrInlinable` (CSR-internal
    // side map) / `SignalInfo.initialFreeIdentifiers` /
    // `MemoInfo.computationFreeIdentifiers` — no post-hoc string
    // transformation runs at this layer (#1277).
    const csrInlinableConstants = csrInlinableConstantsFromCtx(ctx)
    const templateHtml = generateCsrTemplate(
      _ir.root, csrInlinableConstants, ctx, restSpreadNames, ctx.propsObjectName, unsafeLocalNames, ctx.deferredChildSlots
    )
    if (templateHtml) {
      defParts.push(buildTemplateDefPart(ctx, templateHtml, templateParams(_ir.root, ctx.generatedNameSpellings)))
    }
  }
  // No else: top-level-only components skip template entirely (save bytes)
  defParts.push(...componentDefScopeFlags(_ir.root))

  const registryKey = nameForRegistryRef(name)
  // When the registry key was file-scoped (`Name__<8hex>`, for a
  // non-exported component — see `component-scope.ts`), carry the plain
  // name in the def so the runtime has something to build scope IDs from.
  // The key is an internal disambiguator; `bf-s` is a documented contract
  // (`Name_abc123`) that the SSR adapters honour, and without this the CSR
  // path stamps the hashed key into the attribute instead (#2518).
  if (registryKey !== name) {
    defParts.push(`name: '${name}'`)
  }
  const hydrateLine = `hydrate('${registryKey}', { ${defParts.join(', ')} })`

  // Emit a callable shim with the original component name so consumers
  // can use the component as a *value* — e.g. `<Flow renderNode={Bridge}>`
  // or any other higher-order pattern where a JSX-defined `'use client'`
  // component is passed around and later invoked as a function.
  //
  // Without the shim, the CLI compiles `function Bridge(props) {...}` to
  // `function initBridge(__scope, _p) {...}` + `hydrate('Bridge', ...)`,
  // and the bare `Bridge` reference becomes a free variable (silent
  // ReferenceError when the holding closure runs). Holders that read it
  // synchronously (Flow's reactive children getter, called from
  // `setNodes` updates) crash.
  //
  // The shim delegates to `createComponent`, which:
  //   - looks up the registered template + init for `${registryKey}`
  //   - generates a fresh DOM element
  //   - sets `currentScope` so `provideContext` / `useContext` inside
  //     the init resolve relative to *this* element (i.e. inside the
  //     calling parent's reactive scope, not at the top level)
  //   - wires the props through and calls init
  //
  // Net effect: `renderNode={Bridge}` works for both the static SSR
  // path (parent renders the bridge as children of NodeWrapper) and the
  // runtime reactive path (mapArray → renderNode getter → real call).
  const shimLine = `export function ${name}(${PROPS_PARAM}, __bfKey) { return createComponent('${registryKey}', ${PROPS_PARAM}, __bfKey) }`

  return `${hydrateLine}\n${shimLine}`
}
