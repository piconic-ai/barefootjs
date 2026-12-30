/**
 * BarefootJS Compiler - Client JS Generator
 *
 * Generates client-side JavaScript from Pure IR for hydration.
 */

import { collectPlainTextSlots } from './plain-text-slots.ts'
import type { AttrValue, ClientAnalysis, ClientInitDeclaration, ComponentIR, IRNode } from '../types.ts'
import { walkIR } from './walker.ts'
import type { ClientJsContext } from './types.ts'
import type {
  TemplatePrimitiveRegistry,
  TemplateCallAcceptor,
} from '../adapters/interface.ts'
import { collectElements, computeLoopSiblingOffsets } from './collect-elements.ts'
import { withObjectEntriesRows } from './object-entries-rows.ts'
import { generateInitFunction } from './generate-init.ts'
import { buildReferencesGraph, graphUsedIdentifiers } from './build-references.ts'
import { extractedChildrenProp, writtenPropLocals } from './phases/props-extraction.ts'
import { addConstantPropRefsToSet, classifyLocalDeclarations, orderInitDeclarations } from './init-declarations.ts'
import { referencedIdentifiers } from './declaration-sort.ts'
import { canGenerateStaticTemplate, irToComponentTemplate, generateCsrTemplate } from './html-template.ts'
import { templateBindingPlan } from './template-const-bindings.ts'
import { markupSlotIdsOf } from './markup-slots.ts'
import { PROPS_PARAM, initFunctionName, componentDefScopeFlags, isTransparentFragmentRoot, templateParams } from './utils.ts'
import { collectReactiveGetterNames } from '../analyzer-context.ts'
import { buildInlinableConstants, buildTemplateDefPart, csrInlinableConstantsFromCtx } from './emit-registration.ts'
import { buildEnvFromCtx } from './compute-inlinability.ts'
import { nameForRegistryRef, buildImportAliasMap, setActiveImportAliases } from './component-scope.ts'
import { resolveRestSpreadNames } from './prop-handling.ts'
import { IMPORT_PLACEHOLDER, runtimeNameCollisions } from './imports.ts'
import { isInlinableInTemplate } from '../relocate.ts'
import { moduleScopeView } from '../module-scope.ts'
import { emitModuleLevelDeclarations, emitModuleScopeReplica, resolveFinalImports } from './emit-module-level.ts'
import { buildSourceMapFromIR, type SourceMapV3 } from './source-map.ts'
import { resolvePropDeclaredType, baseTypeName } from '../rich-type-evidence.ts'
import { isHydrationPayloadPropName } from '../event-handler-name.ts'
import { refuseUnsafeRenderReferences } from '../ssr-seed-settlement.ts'
import type { TemplatePosition } from '../template-position-walk.ts'

export interface ClientJsResult {
  code: string
  sourceMap?: SourceMapV3
}

/**
 * Adapter capabilities consulted by relocate's inline-safety check
 * (#1187 phase 3). Threaded through the client-JS pipeline so that
 * `compute-inlinability` / `emit-registration` see the same registry
 * the adapter declares. Optional — empty caps reproduces pre-#1187
 * behaviour.
 */
export interface AdapterCapabilities {
  templatePrimitives?: TemplatePrimitiveRegistry
  acceptsTemplateCall?: TemplateCallAcceptor
}

/**
 * Optional component-name scope info. When supplied, the generator
 * disambiguates non-exported siblings by rewriting their registry key
 * to `${name}__${fileScope}` so private helpers can't collide across
 * files. See component-scope.ts for the full rationale.
 */
export interface ScopeInfo {
  fileScope: string
  nonExportedSiblings: Set<string>
}

/** Public entry point: IR → client JS string. Returns '' if no client JS is needed. */
export function generateClientJs(
  ir: ComponentIR,
  siblingComponents?: string[],
  localImportPrefixes?: string[],
  scope?: ScopeInfo,
  adapterCapabilities?: AdapterCapabilities,
  profile?: boolean,
): string {
  return generateClientJsWithSourceMap(
    ir,
    siblingComponents,
    localImportPrefixes,
    undefined,
    scope,
    adapterCapabilities,
    profile,
  ).code
}

/**
 * Generate client JS with optional source map.
 * When sourceMaps is true, returns both the JS code and a V3 source map.
 */
export function generateClientJsWithSourceMap(
  ir: ComponentIR,
  siblingComponents?: string[],
  localImportPrefixes?: string[],
  options?: { sourceMaps?: boolean; generatedFileName?: string },
  scope?: ScopeInfo,
  adapterCapabilities?: AdapterCapabilities,
  profile?: boolean,
): ClientJsResult {
  ir = withObjectEntriesRows(ir)
  // #2777 — installed for the whole body (not just via `compiler.ts`'s
  // `setActiveComponentScope`) because this function is also called
  // directly, bypassing `compiler.ts` entirely: the CSR-conformance
  // harness (`csr-render.ts`) and `analyzeClientNeeds` both do. Cleared
  // in `finally` so a thrown error never leaks the alias map into an
  // unrelated later compile.
  const outerAliases = setActiveImportAliases(buildImportAliasMap(ir.metadata.imports))
  try {
    collectPlainTextSlots(ir)
    const ctx = createContext(ir, scope, adapterCapabilities, profile)
    const siblingOffsets = computeLoopSiblingOffsets(ir.root)
    collectElements(ir.root, ctx, siblingOffsets)
    refuseUnsafeRenderReferences(ir, ir.errors, 'references', position => needsReferenceBeforeInit(position, ctx))

    // Both `generateTemplateOnlyMount` and `generateInitFunction` run inline
    // analysis passes (buildInlinableConstants → computeInlinability) that
    // can add to `ctx.warnings` — most notably the BF060/BF061 stage-violation
    // diagnostics. Flush warnings to `ir.errors` AFTER those passes so the
    // diagnostics survive to the caller.
    if (!needsClientJs(ctx)) {
      const code = generateTemplateOnlyMount(ir, ctx, localImportPrefixes)
      ir.errors.push(...ctx.warnings)
      return { code }
    }

    const code = generateInitFunction(ir, ctx, siblingComponents, localImportPrefixes)
    ir.errors.push(...ctx.warnings)

    if (options?.sourceMaps && code) {
      const fileName = options.generatedFileName ?? `${ir.metadata.componentName}.client.js`
      const sourceMap = buildSourceMapFromIR(code, ir, fileName)
      const codeWithUrl = code + `\n//# sourceMappingURL=${fileName}.map`
      return { code: codeWithUrl, sourceMap }
    }

    return { code }
  } finally {
    setActiveImportAliases(outerAliases)
  }
}

function needsReferenceBeforeInit({ host }: TemplatePosition, ctx: ClientJsContext): boolean {
  if (host?.kind !== 'condition' || host.node.type !== 'conditional') return true
  const { slotId, whenTrue, whenFalse } = host.node
  // Init runs the original getter for registered conditional slots during
  // mount. Literal branches can be replaced without initializing a child.
  return !isLiteralBranch(whenTrue) || !isLiteralBranch(whenFalse) ||
    !ctx.conditionalElements.some(conditional => conditional.slotId === slotId)
}

function isLiteralBranch(node: IRNode): boolean {
  return node.type === 'text' || (node.type === 'expression' && node.parsed?.kind === 'literal')
}

/**
 * Props the component's own client code needs LIVE rather than JSON-shaped:
 * declared type resolves to a function (`() => number`, or object-form
 * `Function`). Keyed by CALLER-FACING name (`sourceName ?? name`) to match
 * the `bf-p` blob key a renaming destructure serializes under
 * (`hono-adapter.ts`'s `callerKey`), valued by the declared type's printable
 * text so a hydration-boundary error can name the real shape.
 *
 * Classification only. Whether it matters depends on how a given mount is
 * used, which is a runtime fact (`__bfChild`) invisible here — a
 * function-typed prop is perfectly fine for a component that is always a
 * compiled child. That is why this is not BF049
 * (`checkRichTypePropSerialization`), which must answer at declaration time.
 *
 * Known conservative miss: an ALIASED function type
 * (`type Filter = (s: string) => boolean`) resolves to `kind: 'interface'`
 * with no member walk, so it is not classified and falls back to the old
 * silent drop. Same limitation BF049 has for aliased rich types.
 */
function computeLiveOnlyProps(ir: ComponentIR, neededProps: ReadonlySet<string>): Record<string, string> {
  const liveOnlyProps: Record<string, string> = {}
  for (const param of ir.metadata.propsParams) {
    // Same exclusions `propsToSerialize` (hono-adapter.ts) applies
    // (`isHydrationPayloadPropName`): an `on[A-Z]` handler is wired through
    // the listener path rather than prop serialization, and `__*` is
    // hydration plumbing that never round-trips through `bf-p`.
    if (param.isRest || !isHydrationPayloadPropName(param.name)) continue
    if (!neededProps.has(param.name)) continue
    const declared = resolvePropDeclaredType(param.sourceName ?? param.name, ir.metadata)
    const isFunctionTyped =
      declared?.kind === 'function' ||
      (declared?.kind === 'interface' && baseTypeName(declared.raw) === 'Function')
    if (!isFunctionTyped) continue
    const callerKey = param.sourceName ?? param.name
    liveOnlyProps[callerKey] = declared!.raw
  }
  return liveOnlyProps
}

/**
 * Pre-pass analysis: determine whether a component needs a client JS init function,
 * and which props the init function actually reads. This runs BEFORE the adapter
 * so the adapter can use the results to optimize bf-p serialization.
 */
export function analyzeClientNeeds(ir: ComponentIR): ClientAnalysis {
  const ctx = createContext(ir, undefined)
  const siblingOffsets = computeLoopSiblingOffsets(ir.root)
  collectElements(ir.root, ctx, siblingOffsets)

  if (!needsClientJs(ctx)) {
    return { needsInit: false, usedProps: [], usedRestKeys: [], readsCallerBag: false, liveOnlyProps: {} }
  }

  // Use the shared reference graph instead of replicating the extraction
  // passes. Byte-identical to the old three-call composition (issue #1021).
  const graph = buildReferencesGraph(ctx, ir.root)
  const usedIdentifiers = graphUsedIdentifiers(graph)

  const neededProps = new Set<string>()

  // Transitive props via constants — for each reachable, non-system-construct
  // constant, pull any prop refs from its initializer into `neededProps`.
  for (const constant of ctx.localConstants) {
    if (!usedIdentifiers.has(constant.name)) continue
    if (!constant.value) continue
    if (constant.systemConstructKind) continue
    addConstantPropRefsToSet(constant, ctx, graph, neededProps)
  }

  // Direct identifier matches
  for (const id of usedIdentifiers) {
    if (ctx.propsParams.some(p => p.name === id)) {
      neededProps.add(id)
    }
  }

  return {
    needsInit: true,
    ...(ir.metadata.destructureDefaultWrites?.length && {
      defaultWriteInit: defaultWriteInitOrder(ctx, graph, usedIdentifiers),
    }),
    usedProps: [...neededProps],
    usedRestKeys: usedRestKeys(ir, usedIdentifiers),
    readsCallerBag: spreadsCallerBag(ir.root),
    liveOnlyProps: computeLiveOnlyProps(ir, neededProps),
  }
}

function defaultWriteInitOrder(
  ctx: ClientJsContext, graph: ReturnType<typeof buildReferencesGraph>,
  usedNames: ReadonlySet<string>,
): NonNullable<ClientAnalysis['defaultWriteInit']> {
  const classification = classifyLocalDeclarations(ctx, graph)
  const declarations = new Map<string, ClientInitDeclaration>()
  const order = writtenPropLocals(ctx).map(p => p.name)
  const children = extractedChildrenProp(ctx, classification.neededProps)
  if (children) order.push(children.name)
  for (const decl of orderInitDeclarations(ctx, classification, graph)) {
    const name = decl.kind === 'signal' ? decl.info.getter : decl.info.name
    order.push(name)
    const callable = decl.kind === 'function' || (decl.kind === 'constant' && decl.info.isFunctionValue === true)
    const references = referencedIdentifiers(decl, graph)
    const uses = decl.kind === 'constant' && !callable ? decl.info.valueUses : undefined
    const eagerReferences = uses && new Set([...uses].filter(([, kinds]) =>
      kinds.size > 1 || !kinds.has('deferred'),
    ).map(([name]) => name))
    declarations.set(name, { callable, references, eagerReferences })
  }
  return { order, declarations, usedNames }
}

/**
 * The closed-type rest keys (`restPropsExpandedKeys`) the client reads (#3845).
 * A `{...rest}` spread of a closed rest type unrolls into one `rest.<key>`
 * read per key, which the client reads live as `_p.<key>`. Matched the way
 * `usedProps` matches a prop: by name among the identifiers the client code
 * references (member names included), alongside the rest binding itself.
 */
function usedRestKeys(ir: ComponentIR, usedIdentifiers: ReadonlySet<string>): string[] {
  const restName = ir.metadata.restPropsName
  if (!restName || !usedIdentifiers.has(restName)) return []
  return ir.metadata.restPropsExpandedKeys.filter(key => usedIdentifiers.has(key) && isHydrationPayloadPropName(key))
}

/**
 * Whether the component spreads one of the caller's prop bags whole
 * (`SpreadAttr.callerBag`, decided in Phase 1) onto an element or a child
 * component. The client reads every key of that bag off `_p`
 * (`applyRestAttrs` / `forwardProps`), keys the component never names.
 */
function spreadsCallerBag(root: IRNode): boolean {
  let found = false
  const isBagSpread = (value: AttrValue): boolean => value.kind === 'spread' && value.callerBag !== undefined
  walkIR<null>(root, null, {
    element: ({ node, descend }) => {
      if (node.attrs.some(attr => isBagSpread(attr.value))) found = true
      descend()
    },
    component: ({ node, descend, descendJsxChildren }) => {
      if (node.props.some(prop => isBagSpread(prop.value))) found = true
      descend()
      descendJsxChildren()
    },
  })
  return found
}

/** Initialize an empty ClientJsContext from component IR metadata. */
function createContext(
  ir: ComponentIR,
  scope?: ScopeInfo,
  adapterCapabilities?: AdapterCapabilities,
  profile?: boolean,
): ClientJsContext {
  // The component scope's view of the file's constants (#3739): a module
  // const the component hides is not in it, and one whose value depends on
  // a name the component binds reads the module-scope replica.
  const view = moduleScopeView(ir.metadata, `__bf_module_${nameForRegistryRef(ir.metadata.componentName)}`)
  return {
    componentName: ir.metadata.componentName,
    fileScope: scope?.fileScope ?? '',
    nonExportedSiblings: scope?.nonExportedSiblings ?? new Set(),
    profile: profile ?? false,
    signals: ir.metadata.signals,
    memos: ir.metadata.memos,
    effects: ir.metadata.effects,
    onMounts: ir.metadata.onMounts,
    initStatements: ir.metadata.initStatements ?? [],
    destructureDefaultWrites: ir.metadata.destructureDefaultWrites,
    localFunctions: view.localFunctions,
    localConstants: view.localConstants,
    moduleScopeReplica: view.replica,
    imports: ir.metadata.imports,
    propsParams: ir.metadata.propsParams,
    propsObjectName: ir.metadata.propsObjectName,
    restPropsName: ir.metadata.restPropsName,
    sourceFacts: ir.metadata.sourceFacts,
    generatedNameSpellings: new Set(ir.metadata.generatedNameSpellings ?? []),
    propsType: ir.metadata.propsType,
    typeDefinitions: ir.metadata.typeDefinitions,

    interactiveElements: [],
    dynamicElements: [],
    conditionalElements: [],
    loopElements: [],
    refElements: [],
    childInits: [],
    deferredChildSlots: new Set(),
    // Mirrors `emit-registration.ts`'s `isCommentScope` component-root
    // disjunct (not the fragment disjunct — that case is disambiguated at
    // runtime by `commentScopeRegistry`, not by this slot-id shortcut).
    commentScopeRootSlotId: ir.root.type === 'component' ? ir.root.slotId : null,
    reactiveProps: [],
    reactiveChildProps: [],
    reactiveAttrs: [],
    clientOnlyElements: [],
    clientOnlyConditionals: [],
    providerSetups: [],
    restAttrElements: [],
    warnings: [],
    templatePrimitives: adapterCapabilities?.templatePrimitives,
    acceptsTemplateCall: adapterCapabilities?.acceptsTemplateCall,
    csrInlinable: new Map(),
  }
}

/** Return true if the context has any elements that require client-side hydration. */
function needsClientJs(ctx: ClientJsContext): boolean {
  if (
    ctx.signals.length > 0 ||
    ctx.memos.length > 0 ||
    ctx.effects.length > 0 ||
    ctx.onMounts.length > 0 ||
    ctx.initStatements.length > 0 ||
    ctx.interactiveElements.length > 0 ||
    ctx.dynamicElements.length > 0 ||
    ctx.conditionalElements.length > 0 ||
    ctx.loopElements.length > 0 ||
    ctx.refElements.length > 0 ||
    // An element forwarding the caller's leftover props needs `init` to
    // run `applyRestAttrs` against it — that call is the ONLY thing that
    // applies those attributes on a pure CSR mount, since neither template
    // can carry a bag whose keys are unknown at compile time (#2754).
    ctx.restAttrElements.length > 0 ||
    ctx.childInits.length > 0 ||
    ctx.reactiveAttrs.length > 0 ||
    ctx.clientOnlyElements.length > 0 ||
    ctx.clientOnlyConditionals.length > 0 ||
    ctx.providerSetups.length > 0
  ) return true
  // A constant whose value can't be safely relocated into template
  // scope (per `isInlinableInTemplate`) needs init scope: the const
  // must be declared in the init body so the value is computed there
  // and so user imports referenced by the value survive the
  // import-collection pass. This is the same canonical decision the
  // inline classifier asks; reuse it instead of inventing a separate
  // heuristic (the failure mode behind the #1133 import drop).
  return hasInitScopeOnlyConstant(ctx)
}

function hasInitScopeOnlyConstant(ctx: ClientJsContext): boolean {
  if (ctx.localConstants.length === 0) return false
  const env = buildEnvFromCtx(ctx)
  for (const c of ctx.localConstants) {
    if (c.isModule || c.isJsx || c.containsArrow || c.systemConstructKind) continue
    if (!c.value) continue
    // A mutated binding's value is a pre-mutation snapshot (#2910) —
    // `isInlinableInTemplate` would happily pass a value like `{}` that
    // looks safe on its own, but the mutating statement that gives it its
    // real value only runs in init scope, so the const needs init scope
    // exactly as if the value itself had failed the check.
    if (c.mutatedAfterDeclaration) return true
    if (!isInlinableInTemplate(c.value, env).ok) return true
  }
  return false
}

/**
 * Generate minimal client JS for stateless components that only need
 * template registration. This allows renderChild() to find and render
 * the component's template when it appears in conditional branches (#435).
 *
 * Returns '' if a static template cannot be generated.
 */
function generateTemplateOnlyMount(ir: ComponentIR, ctx: ClientJsContext, localImportPrefixes?: string[]): string {
  const reactiveGetterNames = collectReactiveGetterNames(ctx.signals, ctx.memos)
  const graph = buildReferencesGraph(ctx, ir.root)
  const { inlinableConstants, unsafeLocalNames } = buildInlinableConstants(ctx, graph, ir.root)

  // Build rest spread names: these are rest/props spreads handled by
  // applyRestAttrs, not spreadAttrs — #2723: includes any `const x__alias
  // = x` hop onto the rest/props binding (see `resolveRestSpreadNames`'s
  // docstring in prop-handling.ts).
  const restSpreadNames = resolveRestSpreadNames(ctx)

  let templateHtml: string | undefined

  if (canGenerateStaticTemplate(ir.root, reactiveGetterNames, inlinableConstants, unsafeLocalNames)) {
    // `ctx.dynamicElements` is always empty on this template-only path
    // (`needsClientJs(ctx)` gates it) — derived through the shared function
    // anyway rather than special-casing "no markup slots here" (#2651).
    const markupSlotIds = markupSlotIdsOf(ctx)
    templateHtml = irToComponentTemplate(ir.root, inlinableConstants, restSpreadNames, ctx.propsObjectName, markupSlotIds, ctx.restPropsName, templateBindingPlan(ctx), unsafeLocalNames)
  }

  // CSR fallback: when static template generation fails (e.g., components with
  // nested child components or loops), try generateCsrTemplate() (#536).
  if (!templateHtml) {
    const csrInlinableConstants = csrInlinableConstantsFromCtx(ctx)
    templateHtml = generateCsrTemplate(
      ir.root, csrInlinableConstants, ctx, restSpreadNames, ctx.propsObjectName, unsafeLocalNames
    )
  }

  if (!templateHtml) {
    return ''
  }

  const name = ctx.componentName
  const registryKey = nameForRegistryRef(name)
  const lines: string[] = []

  lines.push(IMPORT_PLACEHOLDER)
  lines.push('')
  // The module-level helpers the template reaches are declared here as the
  // init path declares them: an inlined const initializer that calls one
  // (`const B = mk()` read as `{B.k}`) puts `mk()` into the template, and
  // the same scope classification routes `mk` to module level (#3952).
  // They precede the replica, in the init path's order.
  const { moduleLevelConstants, moduleLevelFunctions } = classifyLocalDeclarations(ctx, graph)
  const moduleCode = emitModuleLevelDeclarations(moduleLevelConstants, moduleLevelFunctions)
  if (moduleCode) lines.push(moduleCode)
  // The template reads a module-scope replica member by name, so the
  // replica is declared here as it is on the init path (#3739).
  const replicaCode = emitModuleScopeReplica(ctx.moduleScopeReplica, graphUsedIdentifiers(graph))
  if (replicaCode) lines.push(replicaCode)
  const initName = initFunctionName(name)
  lines.push(`function ${initName}() {}`)
  lines.push('')
  // `name: '...'` only when the key was file-scoped — same reason as in
  // `emitRegistrationAndHydration`: the hashed key must not reach `bf-s`
  // (#2518).
  const nameField = registryKey !== name ? `, name: '${name}'` : ''
  // Scope-shape flags from the same helper `emitRegistrationAndHydration`
  // uses — a fragment-rooted stateless child must declare `comment` /
  // `fragmentRoot` too, or `renderChild()` stamps `bf-s` onto its first
  // element while SSR scopes it with a comment pair.
  // A stateless transparent root (`<>{children}</>`) owns no scope at all —
  // SSR renders the caller's content unmarked — so `renderChild()` must not
  // stamp one either (#3355). Only the template-only path declares it: a
  // stateful child still needs a scope for its init to bind against.
  const transparentFlag = isTransparentFragmentRoot(ir.root) ? ['transparent: true'] : []
  const scopeFlags = [...componentDefScopeFlags(ir.root), ...transparentFlag].map((f) => `, ${f}`).join('')
  const template = buildTemplateDefPart(ctx, templateHtml, templateParams(ir.root, ctx.generatedNameSpellings), [])
  lines.push(`hydrate('${registryKey}', { init: ${initName}, ${template}${scopeFlags}${nameField} })`)
  // See `emitRegistrationAndHydration` (./emit-registration.ts) for the
  // rationale on why the component is also emitted as a callable
  // shim. The same applies for template-only components since they
  // can still be referenced as values (e.g. `<Parent slot={Comp}>`).
  lines.push(`export function ${name}(${PROPS_PARAM}, __bfKey) { return createComponent('${registryKey}', ${PROPS_PARAM}, __bfKey) }`)

  const generatedCode = lines.join('\n')
  ctx.warnings.push(
    ...runtimeNameCollisions([...moduleLevelConstants, ...moduleLevelFunctions], ir.metadata.imports, generatedCode),
  )
  // The init path's import resolution (`resolveFinalImports`): the runtime
  // helpers the code calls, the user's own runtime imports with their
  // aliases (a module helper may call `untrack` imported as `read`, #3952),
  // and the external imports the code reads — including those a constant
  // inlined into the template needs (`useYjs(_p.x)`, #1138 / #1133).
  const allImports = resolveFinalImports(generatedCode, ir, localImportPrefixes)

  return generatedCode.replace(IMPORT_PLACEHOLDER, () => allImports)
}
