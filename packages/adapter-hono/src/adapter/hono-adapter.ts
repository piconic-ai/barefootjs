/**
 * BarefootJS Hono Adapter
 *
 * Generates Hono JSX from Pure IR.
 */

import {
  type ComponentIR,
  type IRNode,
  type IRElement,
  type IRAttribute,
  type IRText,
  type IRExpression,
  type IRConditional,
  type IRLoop,
  type IRComponent,
  type IRFragment,
  type IRIfStatement,
  type IRProvider,
  type IRAsync,
  type IRSlot,
  type AttrValue,
  type IRTemplatePart,
  type ParamInfo,
  type AdapterGenerateOptions,
  type AdapterOutput,
  type TemplateSections,
  type JsxAdapterConfig,
  type IRNodeEmitter,
  type EmitIRNode,
  type AttrValueEmitter,
  JsxAdapter,
  codeSafeStringLiteral,
  isBooleanAttr,
  rewriteImportsForTemplate,
  rewriteDynamicImportsInSource,
  emitIRNode,
  emitAttrValue,
  buildLoopChainExpr,
  propsDestructureBinding,
  isHydrationPayloadPropName,
  isServerComponent,
  rawTextChildError,
  unitOpenedByElement,
  unitOpenedByCall,
  containsComponentCall,
  refuseUnsafeRenderReferences,
  type IRScopeUnit,
} from '@barefootjs/jsx'

/**
 * Hono adapter's IRNode render context: which surrounding render
 * state matters when lowering a node. The `IRNodeEmitter` dispatcher
 * threads this `Ctx` unchanged into per-kind methods; per-method
 * documentation below records which flags each kind consults.
 */
type HonoRenderCtx = {
  isRootOfClientComponent?: boolean
  isLoopItemRoot?: boolean
}
import { BF_SCOPE, BF_HOST, BF_AT, BF_CALL, BF_ROOT, BF_PROPS, BF_REGION, BF_PORTAL_OWNER, BF_KEY, SPREAD_KEY_ATTR_NAMES, escapeHtml, isRawTextTag, jsxAttrKey, type RawTextTag } from '@barefootjs/shared'

/**
 * True when an author attribute on a `.map()` row root has the same name as
 * the row-key attribute the compiler synthesizes for it (`element.keyAttr`,
 * #2753 mechanism 1) — e.g. `<rect key={b.key} data-key={props.dataKey} />`.
 *
 * Emitting both would put the same JSX attribute on the element twice, which
 * TypeScript rejects (TS17001, the ui corpus gate's `chart` entry, #2573).
 * At runtime Hono's props object keeps the LAST duplicate — the synthesized
 * key, which `renderElement` appends after the author attributes — so the
 * author value never reached the SSR HTML. Dropping it here makes that
 * existing precedence explicit without changing what renders; the client
 * still applies the author binding after hydration exactly as before.
 *
 * Mechanism 2 (a render root relaying its caller's key) is left alone: it
 * emits a conditional spread, which is not a duplicate attribute and only
 * overrides the author value when the caller actually supplied a key.
 */
function isShadowedByRowKey(element: IRElement, attrName: string): boolean {
  return element.keyAttr?.value !== undefined && element.keyAttr.name === attrName
}

/**
 * The synthetic hydration props every generated component accepts, as one
 * list rendered two ways: the inline `HYDRATION_PROPS_TYPE` annotation and
 * the named `${Name}PropsWithHydration` alias `generateTypes` emits. They
 * used to be two hand-kept copies that had to be edited in lockstep.
 */
const HYDRATION_PROP_DECLS = [
  '__instanceId?: string',
  '__bfScope?: string',
  '__bfChild?: boolean',
  '__bfNoSerialize?: boolean',
  '__bfParentProps?: string',
  '__bfParent?: string',
  '__bfMount?: string',
  '__bfRow?: string',
  '__bfUnit?: string',
  '__bfServerParent?: string',
  '__bfServerMount?: string',
  '__bfUnsendable?: Record<string, string>',
  '"data-key"?: string | number',
] as const

/**
 * How a component takes the link its server host passed (`__bfServerParent`,
 * `__bfServerMount`, #4100) out of its props: a server component names it (it
 * mints from it), a client one ignores it.
 */
function serverLinkAliasesOf(interactive: boolean): string {
  return interactive
    ? '__bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount'
    : '__bfServerParent, __bfServerMount'
}

/**
 * Inline form of `HYDRATION_PROP_DECLS`, intersected with the user's own
 * props type. Needed because Hono's JSX types otherwise reject the
 * hydration props the emitted SSR template passes to a component without an
 * explicit Props type. See onboarding round 5 / PR #1450.
 */
const HYDRATION_PROPS_TYPE = `{ ${HYDRATION_PROP_DECLS.join('; ')} }`

/** `__hydrateProps[key] = value` unless `value` is a rendered JSX element (it can't be JSON serialized). */
/**
 * The declaration of a rest binding a component-body destructure of the
 * props object binds (`const { label, ...rest } = props`,
 * `IRMetadata.restPropsOmittedKeys`). The analyzer records the destructure's
 * other bindings as consts and the rest element as the component's rest
 * props, so the body this adapter rebuilds declares the rest binding itself,
 * from the props object without the keys the destructure takes, as a line
 * to append to the props extraction. Empty when the rest binding is the
 * signature's.
 */
function bodyRestDeclaration(restName: string | null, omittedKeys: readonly string[] | null | undefined, propsObjectName: string): string {
  if (!restName || !omittedKeys) return ''
  const omitted = omittedKeys.map((key, i) => `${codeSafeStringLiteral(key)}: _bfOmit${i}, `).join('')
  return `\n  const { ${omitted}...${restName} } = ${propsObjectName}`
}

function hydratePropAssignment(key: string, value: string): string {
  return `    if (!(typeof ${value} === 'object' && ${value} !== null && 'isEscaped' in ${value})) __hydrateProps[${key}] = ${value}`
}

/**
 * The statements that fill `__hydrateProps`, the `bf-p` payload: every key
 * the component's client code reads (`clientAnalysis`). Empty when the
 * client reads none.
 */
function hydrationPayloadAssignments(ir: ComponentIR, clientUsedProps: ReadonlySet<string>): string[] {
  const { propsObjectName, restPropsName } = ir.metadata
  const analysis = ir.metadata.clientAnalysis
  const lines: string[] = []
  // #3845: a spread of a whole caller bag (props object or rest binding)
  // makes the client read every key of it off `_p`. The bag goes first: the
  // SSR destructure already took the hydration plumbing out of it, and the
  // named props below write the same keys again.
  const callerBag = analysis?.readsCallerBag ? (propsObjectName ?? restPropsName) : null
  if (callerBag) {
    lines.push(`    for (const [__k, __v] of Object.entries(${callerBag})) if (!(typeof __v === 'object' && __v !== null && 'isEscaped' in __v)) __hydrateProps[__k] = __v`)
  }
  // #3845: a closed-type rest key the client reads as `_p.<key>`.
  for (const key of restPropsName ? (analysis?.usedRestKeys ?? []) : []) {
    lines.push(hydratePropAssignment(codeSafeStringLiteral(key), `${restPropsName}[${codeSafeStringLiteral(key)}]`))
  }
  for (const p of ir.metadata.propsParams) {
    // Skip event-handler-shaped and internal props (`isHydrationPayloadPropName`).
    if (!isHydrationPayloadPropName(p.name) || !clientUsedProps.has(p.name)) continue
    // A function value deliberately is NOT skipped here: dropping it
    // silently is the bug Move C fixes — `serializeHydrationProps` decides,
    // via `liveOnlyProps`, whether the client actually needed it.
    // Use propsObjectName.sourceKey for SolidJS-style, direct propName
    // for destructured. `sourceName ?? p.name` matters for props-object
    // mode specifically (#2943): a body-destructure-with-default rename
    // (`const { label: text = 'none' } = props`) adds a `text` entry
    // whose real property on `props` is `label`, not `text` — `props`
    // has no `text` key. The parameter-destructured form needs no such
    // fallback: that mode already binds a real local under the RENAMED
    // name at the destructure itself, so `p.name` (the local) is
    // correct there.
    const propAccess = propsObjectName ? `${propsObjectName}.${p.sourceName ?? p.name}` : p.name
    // The `bf-p` blob key is always the caller-facing name (#2524 CSR
    // half) — every non-Hono `_p` producer/consumer keys the same way,
    // so a renaming destructure (`{ n: count }`) must serialize under
    // `n`, not the local binding `count`.
    lines.push(hydratePropAssignment(`'${p.sourceName ?? p.name}'`, propAccess))
  }
  return lines
}

export interface HonoAdapterOptions {
  /**
   * Base path for client JS files (e.g., '/static/components/')
   * Used to generate script src attributes.
   */
  clientJsBasePath?: string

  /**
   * Path to barefoot.js runtime (e.g., '/static/components/barefoot.js')
   */
  barefootJsPath?: string

  /**
   * Client JS filename (without path). When set, all components use this filename.
   * When not set, uses `{componentName}.client.js`.
   * Useful for files with multiple components that share a single client JS file.
   */
  clientJsFilename?: string

  /**
   * Display name surfaced through `JsxAdapter.name`. Defaults to `'hono'`.
   * (CSR mode no longer reuses `HonoAdapter` under the hood — see
   * `@barefootjs/client/csr-adapter`'s own in-package `CSRAdapter` — so
   * this option has no CSR-specific caller today.)
   */
  name?: string
}

/**
 * Mirror `IRLoop.sortComparator` / `IRLoop.filterPredicate` chaining
 * into the JSX expression that backs the Hono `.map()` call.
 * Delegates to the shared `buildLoopChainExpr` so the chain shape
 * stays byte-equal with the client-template emit
 * (`html-template.ts:applyLoopChain`) and the control-flow plans
 * (`utils.ts:buildChainedArrayExpr`) — drift between the three
 * would silently produce different sorted orders depending on
 * which path consumed the IR. Always uses `.toSorted`
 * (non-mutating) so shared prop arrays aren't reordered in place
 * across renders.
 */
function applyHonoLoopChain(loop: IRLoop): string {
  return buildLoopChainExpr({
    base: loop.array,
    sortComparator: loop.sortComparator,
    filterPredicate: loop.filterPredicate,
    chainOrder: loop.chainOrder,
  })
}

/**
 * The `HonoAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.1.0
 * @stability alpha
 */
export class HonoAdapter extends JsxAdapter implements IRNodeEmitter<HonoRenderCtx> {
  name = 'hono'
  extension = '.tsx'
  clientShimSource = '@barefootjs/hono/client-shim'
  /** A no-directive component is server output only; its client children are their own roots (#4100). */
  serverComponentsStayOnServer = true

  /**
   * `hono/jsx` renames all eight `SPREAD_KEY_ATTR_NAMES` bag keys
   * (`crossOrigin` -> `crossorigin`) and writes every other key with the
   * bag's spelling (`tabIndex`), so a literal before a spread is guarded
   * against each key a browser takes for its attribute
   * (`IRAttribute.spreadAliasOverriders`).
   */
  spreadKeyRenames: ReadonlySet<string> = new Set(Object.keys(SPREAD_KEY_ATTR_NAMES))
  spreadKeysVerbatim = true

  // The Hono SSR runtime is JavaScript (Node / Bun / CF Workers), so any
  // synchronous JS call the user writes can be rendered as-is at template
  // scope — there is no language-level subset to enumerate. Broad
  // acceptance is the contract.
  //
  // What this delegates to the user: Hono accepts the call; whether that
  // call actually works at SSR is the user's responsibility. A function
  // that touches `window` / `document` / `localStorage` will throw a clear
  // ReferenceError at build time rather than silently rendering as
  // `undefined`. The fix is to wrap the offending JSX expression with
  // `/* @client */` so the call is deferred to hydrate.
  //
  // Component-internal bindings (signals, memos, init-locals, destructured
  // props) are still correctly rejected by the shadow guard inside
  // `isCallAcceptedByAdapter` (relocate.ts), regardless of what this
  // predicate returns — those identifiers carry a non-`global`/`module-*`
  // BindingKind, so the guard short-circuits before the predicate runs.
  acceptsTemplateCall = (): boolean => true

  protected jsxConfig: JsxAdapterConfig = { preserveTypes: true }

  private options: HonoAdapterOptions
  private isClientComponent: boolean = false
  private hasClientInteractivity: boolean = false
  private currentComponentHasProps: boolean = false
  /** The component being generated has root branches that open different units (`scopeUnits.rootVaries`). */
  private currentRootVaries: boolean = false
  /**
   * Per-call relative-import rewriter supplied by the build pipeline so
   * source-authored relative paths resolve correctly from the emitted
   * file's on-disk position (#1453). Stashed for the duration of one
   * `generate()` call so `generateImports` can apply it; cleared on exit
   * so a singleton adapter instance does not leak state between
   * components.
   */
  private rewriteRelativeImport?: (importPath: string) => string
  /**
   * Per-call `AdapterGenerateOptions.scriptAssets`, stashed for the
   * duration of one `generate()` call (same lifecycle as
   * `rewriteRelativeImport`) so `generateImports`/`generateComponent`/
   * `renderIfStatement` can all see it without threading it through every
   * method signature. `undefined` means "the caller didn't resolve
   * scriptAssets", so no script-registration codegen is emitted; `[]`
   * means "resolved, and empty" (a server-only file, or a client file
   * whose bundle isn't in the manifest yet); a non-empty array means
   * "bake exactly these URLs in". See `AdapterGenerateOptions.
   * scriptAssets`'s docstring for the full precedence contract this
   * mirrors from `GoTemplateAdapter`.
   */
  private scriptAssets?: string[]
  /**
   * Per-call `AdapterGenerateOptions.preloadAssets`, same stash-for-the-
   * duration-of-one-`generate()`-call lifecycle as `scriptAssets`. Only
   * consulted when `hasScriptAssets()` is also true — see
   * `AdapterGenerateOptions.preloadAssets`'s docstring: preloads are only
   * meaningful alongside a non-empty `scriptAssets`.
   */
  private preloadAssets?: string[]

  constructor(options: HonoAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
      clientJsFilename: options.clientJsFilename,
    }
    if (options.name) this.name = options.name
  }

  generate(ir: ComponentIR, options?: AdapterGenerateOptions): AdapterOutput {
    // SSR runs the original declarations. Client registration has its own
    // call to the shared guard because its template substitutes const values.
    refuseUnsafeRenderReferences(ir, ir.errors, 'writes')
    this.componentName = ir.metadata.componentName
    this.isClientComponent = ir.metadata.isClientComponent
    this.rewriteRelativeImport = options?.rewriteRelativeImport
    // `skipScriptRegistration` wins over `scriptAssets`/`preloadAssets`
    // unconditionally — see both fields' docstrings on
    // `AdapterGenerateOptions`. Stashing `undefined` for both here (rather
    // than gating each call site individually) makes every downstream
    // `hasScriptAssets()`/`hasPreloadAssets()` check "just work" without
    // its own skip check.
    if (options?.skipScriptRegistration) {
      this.scriptAssets = undefined
      this.preloadAssets = undefined
    } else {
      this.scriptAssets = options?.scriptAssets
      this.preloadAssets = options?.preloadAssets
    }

    // Generate component body FIRST so we can scan it for used imports.
    // Module-scope declarations stay at module scope (#2570) — see
    // `generateModuleScopeDeclarations`; they join the scan text so a
    // helper referenced only from a hoisted declaration still pulls its
    // import.
    // Re-anchor relative specifiers that ride along INSIDE emitted source
    // text — dynamic `import('./x')` and `typeof import('./x')` — which
    // never reach `metadata.templateImports` and so are invisible to
    // `rewriteImportsForTemplate` below (#2588). Applied to every section
    // that can carry verbatim source: module-scope declarations, the
    // component body's local handlers, and type declarations.
    const reanchor = this.rewriteRelativeImport
    const withRewrittenDynamicImports = <T extends string | null>(text: T): T =>
      reanchor && text ? (rewriteDynamicImportsInSource(text, reanchor) as T) : text

    const component = withRewrittenDynamicImports(this.generateComponent(ir))
    const types = withRewrittenDynamicImports(this.generateTypes(ir))
    const moduleConstants = withRewrittenDynamicImports(this.generateModuleScopeDeclarations(ir))
    const componentCode = [moduleConstants, types, component].filter(Boolean).join('\n')
    const imports = this.generateImports(ir, componentCode)

    const defaultExport = ir.metadata.hasDefaultExport
      ? `\nexport default ${this.componentName}`
      : ''

    const sections: TemplateSections = {
      imports,
      types: types || '',
      component,
      defaultExport,
      moduleConstants,
      moduleConstantsIncludeExports: true,
    }

    // Assemble template for backward compat (external consumers using output.template)
    const template = [imports, moduleConstants, types, component].filter(Boolean).join('\n\n') + defaultExport

    const result: AdapterOutput = {
      template,
      sections,
      types: types || undefined,
      extension: this.extension,
    }
    this.rewriteRelativeImport = undefined
    this.scriptAssets = undefined
    this.preloadAssets = undefined
    return result
  }

  /**
   * True when `options.scriptAssets` was resolved AND non-empty for this
   * `generate()` call — the single guard `generateImports`/
   * `generateComponent`/`renderIfStatement` all consult before emitting
   * script-registration codegen. See `scriptAssets`'s field docstring for
   * why `undefined` and `[]` are both "no" here.
   */
  private hasScriptAssets(): boolean {
    return !!this.scriptAssets && this.scriptAssets.length > 0
  }

  /**
   * True when `options.preloadAssets` was resolved AND non-empty for this
   * `generate()` call, AND `hasScriptAssets()` also holds — see
   * `AdapterGenerateOptions.preloadAssets`'s docstring: preloads are only
   * meaningful alongside a non-empty `scriptAssets`. Consulted by
   * `generateImports`/`generateComponent`/`renderIfStatement` alongside
   * `hasScriptAssets()` before emitting preload-registration codegen.
   */
  private hasPreloadAssets(): boolean {
    return this.hasScriptAssets() && !!this.preloadAssets && this.preloadAssets.length > 0
  }

  // ===========================================================================
  // Imports Generation
  // ===========================================================================

  /** The import of the scope-id runtime helpers `componentCode` uses (scope-ids.ts). */
  private scopeRuntimeImport(componentCode: string): string[] {
    const used = ['bfScope', 'bfRow', 'bfRegionUnit', 'bfPermanentUnit', 'BfUnit', 'BfDomain', 'BfRootAt']
      .filter(name => new RegExp(`\\b${name}\\b`).test(componentCode))
    return used.length > 0 ? [`import { ${used.join(', ')} } from '@barefootjs/hono/scope-ids'`] : []
  }

  private generateImports(ir: ComponentIR, componentCode: string): string {
    const lines: string[] = []

    // Only import bfComment/bfText/bfTextEnd/serializeHydrationProps utilities
    // that are actually used
    const utilImports: string[] = []
    for (const util of ['bfComment', 'escapeCommentKey', 'escapeCommentJson', 'bfText', 'bfTextEnd', 'bfRawText', 'serializeHydrationProps']) {
      if (new RegExp(`\\b${util}\\b`).test(componentCode)) {
        utilImports.push(util)
      }
    }
    if (utilImports.length > 0) {
      lines.push(`import { ${utilImports.join(', ')} } from '@barefootjs/hono/utils'`)
    }

    lines.push(...this.scopeRuntimeImport(componentCode))

    // Only imported when this call's `scriptAssets` (see the field
    // docstring, and `generateComponent`) actually resolved to a non-empty
    // URL list, so a server-only file emits no dead import.
    // `registerComponentPreloads` is imported alongside them only when
    // `preloadAssets` also resolved non-empty (`hasPreloadAssets()`).
    if (this.hasScriptAssets()) {
      const names = this.hasPreloadAssets()
        ? ['registerComponentScripts', 'registerComponentPreloads', 'wrapWithInlineScripts']
        : ['registerComponentScripts', 'wrapWithInlineScripts']
      lines.push(`import { ${names.join(', ')} } from '@barefootjs/hono/scripts'`)
    }

    // Import Suspense / ErrorBoundary when async boundaries are used. Both
    // are imported under `__Bf`-prefixed aliases (and emitted as such by
    // `renderAsync`) so the generated tags can never collide with a user
    // component literally named `Suspense` or `ErrorBoundary` — a bare-name
    // import would otherwise duplicate the user's own import binding (#1375).
    if (componentCode.includes('<__BfSuspense')) {
      lines.push(`import { Suspense as __BfSuspense } from 'hono/jsx/streaming'`)
    }
    if (componentCode.includes('<__BfErrorBoundary')) {
      lines.push(`import { ErrorBoundary as __BfErrorBoundary } from 'hono/jsx'`)
    }

    // Re-emit template imports, rewriting `@barefootjs/client` to this
    // adapter's SSR shim AND re-anchoring relative paths from the emit
    // location when the caller supplied a `rewriteRelativeImport` hook
    // (#1453). Adapters own both rewrites; the compiler hands us the
    // raw import list.
    const templateImports = rewriteImportsForTemplate(
      ir.metadata.templateImports,
      this.clientShimSource,
      this.rewriteRelativeImport,
    )
    for (const imp of templateImports) {
      if (imp.specifiers.length === 0) {
        if (!imp.isTypeOnly) {
          lines.push(`import '${imp.source}'`)
        }
        continue
      }
      if (imp.isTypeOnly) {
        lines.push(`import type ${this.formatImportSpecifiers(imp.specifiers)} from '${imp.source}'`)
      } else {
        lines.push(`import ${this.formatImportSpecifiers(imp.specifiers)} from '${imp.source}'`)
      }
    }

    // Provider IR rendering emits `provideContextSSR(...)` calls. Emit the
    // import on its own line so multi-component files dedupe it cleanly via
    // the compiler's per-line import merging.
    if (/\bprovideContextSSR\(/.test(componentCode)) {
      lines.push(`import { provideContextSSR } from '@barefootjs/hono/client-shim'`)
    }

    // #3059: `renderElement` emits `collectSsrPortalElement(...)` for an
    // element carrying `ssrPortalOwnerScope` — only when the component
    // actually has one.
    if (/\bcollectSsrPortalElement\(/.test(componentCode)) {
      lines.push(`import { collectSsrPortalElement } from '@barefootjs/hono/portals'`)
    }

    return lines.join('\n')
  }

  // ===========================================================================
  // Types Generation
  // ===========================================================================

  /**
   * Per-component synthesized types only. The source module's own type
   * declarations are NOT emitted here — `generateModuleScopeDeclarations`
   * carries them once, file-wide, in the module-constants section (#2570).
   * The per-component reachability scan that used to live here (#1453) is
   * gone with them: pruning per component both duplicated shared types
   * across components' sections (TS2300 — the compiler dedups sections by
   * whole string) and dropped exported types no component referenced
   * (TS2305 for any consumer's `import type`).
   */
  generateTypes(ir: ComponentIR): string | null {
    const lines: string[] = []

    // Generate hydration props type (only when destructured-props pattern uses it;
    // SolidJS-style props use inline type annotation instead)
    const propsTypeName = this.getPropsTypeName(ir)
    if (propsTypeName && !ir.metadata.propsObjectName) {
      lines.push(`type ${this.componentName}PropsWithHydration = ${propsTypeName} & {`)
      for (const decl of HYDRATION_PROP_DECLS) lines.push(`  ${decl}`)
      lines.push('}')
    }

    return lines.length > 0 ? lines.join('\n') : null
  }

  private getPropsTypeName(ir: ComponentIR): string | null {
    if (ir.metadata.propsType?.raw) {
      return ir.metadata.propsType.raw
    }
    return null
  }

  // ===========================================================================
  // Component Generation
  // ===========================================================================

  /**
   * A JSX-expression-container child (`{expr}`) is only valid syntax
   * INSIDE a JSX element's children — `renderElement`'s
   * `{collectSsrPortalElement(…)}` for an `ssrPortalOwnerScope` element
   * (#3059) is exactly that shape. Most element roots render as a
   * literal `<tag>…</tag>` (already a valid bare return expression), but
   * a portal-marked element CAN be its own component's root, or an
   * if-statement branch's root (`DialogOverlay`/`DialogContent`/
   * `PopoverContent`/`DropdownMenuContent` each return their portaled
   * div directly) — `return ({expr})` there is a syntax error (`{` right
   * after `(` parses as an object literal). Wrapping in an empty
   * Fragment makes the SAME `{expr}` a valid children position again,
   * with no runtime effect (Fragment emits no wrapper markup). Shared by
   * every call site that splices a rendered node's text directly into a
   * `return (...)`: this function's own tail return, and
   * `renderIfStatement`'s consequent/alternate branches.
   */
  private wrapReturnExpr(body: string): string {
    return body.trimStart().startsWith('{') ? `<>${body}</>` : body
  }

  private generateComponent(ir: ComponentIR): string {
    const name = ir.metadata.componentName
    const propsTypeName = this.getPropsTypeName(ir)

    // Validate: only reactive primitives (signals, memos, effects, onMounts) require "use client"
    // Env signals (`createSearchParams()`, #2057) are exempt — reading the
    // request query is SSR-safe and needs no hydration, so a component that only
    // reads an env signal stays a plain SSR component (as `searchParams()` did
    // before it became a structural signal).
    const hasReactivePrimitives =
      ir.metadata.signals.some(s => !s.envReader) ||
      ir.metadata.memos.length > 0 ||
      ir.metadata.effects.length > 0 ||
      ir.metadata.onMounts.length > 0

    if (hasReactivePrimitives && isServerComponent(ir)) {
      throw new Error(
        `Component "${name}" has reactive primitives (signals, memos, effects, or onMounts) ` +
        `but is not marked as a client component. Add "use client" directive at the top of the file.`
      )
    }

    // A "use client" component hydrates: it serializes its props, marks its
    // root, and drives its children through `initChild`. A server component
    // does none of that — its code never runs in the browser, so the only
    // data that leaves the server is what it passes to a client component
    // (#4100). It still renders its scope id and slot markers; they carry no
    // data.
    const hasClientInteractivity = !isServerComponent(ir)
    this.hasClientInteractivity = hasClientInteractivity

    // Check if component uses props object pattern (SolidJS-style)
    const propsObjectName = ir.metadata.propsObjectName

    // Build props parameter based on pattern
    let fullPropsDestructure: string
    let typeAnnotation: string
    let propsExtraction: string | null = null

    if (propsObjectName) {
      // SolidJS-style: function Component(props: Props)
      // Accept all props as a single object, then destructure hydration props out
      fullPropsDestructure = `__allProps`
      typeAnnotation = propsTypeName
        ? `: ${propsTypeName} & ${HYDRATION_PROPS_TYPE}`
        : `: Record<string, unknown> & ${HYDRATION_PROPS_TYPE}`
      // propsExtraction is rebuilt after jsxBody generation with unused-aware aliases
    } else {
      // Destructured props pattern — fullPropsDestructure rebuilt after jsxBody with unused-aware aliases
      fullPropsDestructure = '' // placeholder, rebuilt below
      typeAnnotation = propsTypeName
        ? `: ${name}PropsWithHydration`
        : `: ${HYDRATION_PROPS_TYPE}`
    }

    // Generate props serialization for hydration (for components with props)
    // Only serialize props that the client JS init function actually reads
    const needsInit = ir.metadata.clientAnalysis?.needsInit ?? false
    // Live-only props (Move C): props whose declared type is a function this
    // component's client code calls. Unlike `on*`/`__*` they are NOT dropped
    // from the payload (`hydrationPayloadAssignments`) — whether the value is
    // actually unreachable is a runtime fact (`__bfChild`), so the map is threaded into
    // `serializeHydrationProps` (utils.ts), which throws only on a real root
    // mount carrying a real function value.
    const liveOnlyProps = ir.metadata.clientAnalysis?.liveOnlyProps ?? {}
    const hydrationPayloadLines = hydrationPayloadAssignments(ir, new Set(ir.metadata.clientAnalysis?.usedProps ?? []))
    const hasPropsToSerialize = hydrationPayloadLines.length > 0 && hasClientInteractivity && needsInit

    // Check if root is an if-statement (early return pattern)
    const isIfStatement = ir.root.type === 'if-statement'

    // Generate JSX body (for non-if-statement roots)
    // Pass isRootOfClientComponent flag when the root is a component and this is a client component
    // This ensures the child component receives __instanceId instead of __bfScope
    const isRootComponent = ir.root.type === 'component'

    // currentComponentHasProps: true when we need to emit bf-p on the root element.
    // This is needed when: (1) the component has its own props to serialize, OR
    // (2) the component's root is a component and it's a client component (namespaced props pass-through)
    this.currentComponentHasProps = hasPropsToSerialize || (hasClientInteractivity && isRootComponent)
    this.currentRootVaries = ir.metadata.scopeUnits?.rootVaries === true
    let jsxBody = isIfStatement ? '' : this.renderNode(ir.root, {
      isRootOfClientComponent: hasClientInteractivity && isRootComponent
    })

    // Component roots of client components need comment-based scope markers.
    // Unlike element roots (which get bf-s directly), the root component is
    // a plain function whose output has no hydration markers. #3141: read
    // the shared IR flag (`decideComponentRootScopeComment`,
    // `packages/jsx/src/component-root-scope-comment.ts`) instead of
    // re-deriving `hasClientInteractivity && isRootComponent` locally — it's
    // computed with this exact formula, so this stays behavior-preserving
    // for Hono while giving the eight DSL adapters the same answer to read.
    if (!isIfStatement && isRootComponent && (ir.root as IRComponent).needsScopeComment) {
      jsxBody = this.wrapWithScopeComment(jsxBody)
    }

    // For if-statement roots, render branches early so they're included in reference analysis
    const ifCode = isIfStatement
      ? this.renderIfStatement(ir.root as IRIfStatement, { isRootOfClientComponent: hasClientInteractivity })
      : ''

    // Generate signal initializers with unused-aware prefixing (needs jsxBody for reference analysis)
    const fullBodyText = jsxBody + '\n' + ifCode
    const signalInits = this.generateSignalInitializers(ir, fullBodyText)

    // Determine which hydration params are actually used in the generated body
    // Include scopeId line content for accurate reference checking
    const scopeIdLine = this.scopeMintCall(name, ir, hasClientInteractivity, hasPropsToSerialize, isRootComponent)
    const bodyRefText = [
      fullBodyText,
      signalInits,
      scopeIdLine,
      // Props serialization references __bfParentProps
      (hasPropsToSerialize || (hasClientInteractivity && isRootComponent)) ? '__bfParentProps' : '',
      // Props serialization is gated `if (!__bfChild && !__bfNoSerialize)`.
      hasPropsToSerialize ? '__bfChild' : '',
      hasPropsToSerialize ? '__bfNoSerialize' : '',
    ].join('\n')

    // Rebuild hydration props with _ prefix for unused ones
    const bfScopeAlias = /\b__bfScope\b/.test(bodyRefText) ? '__bfScope' : '__bfScope: _bfScope'
    const bfChildAlias = /\b__bfChild\b/.test(bodyRefText) ? '__bfChild' : '__bfChild: _bfChild'
    // __bfNoSerialize: "skip your own bf-p, your props always arrive live".
    // Deliberately NOT folded into __bfChild — see the `isRootOfClientComponent`
    // branch of `renderComponent`, the one place that passes it.
    const bfNoSerializeAlias = /\b__bfNoSerialize\b/.test(bodyRefText) ? '__bfNoSerialize' : '__bfNoSerialize: _bfNoSerialize'
    const bfParentPropsAlias = /\b__bfParentProps\b/.test(bodyRefText) ? '__bfParentProps' : '__bfParentProps: _bfParentProps'
    const bfParentAlias = /\b__bfParent\b/.test(bodyRefText) ? '__bfParent' : '__bfParent: _bfParent'
    const bfMountAlias = /\b__bfMount\b/.test(bodyRefText) ? '__bfMount' : '__bfMount: _bfMount'
    const dataKeyAlias = /\b__dataKey\b/.test(bodyRefText) ? '"data-key": __dataKey' : '"data-key": _dataKey'
    const serverLinkAliases = serverLinkAliasesOf(hasClientInteractivity)

    if (propsObjectName) {
      propsExtraction = `  const { __instanceId, ${bfScopeAlias}, ${bfChildAlias}, ${bfNoSerializeAlias}, ${bfParentPropsAlias}, ${bfParentAlias}, ${bfMountAlias}, __bfRow: __bfRowIn, __bfUnit, ${serverLinkAliases}, __bfUnsendable, ${dataKeyAlias}, ...${propsObjectName} } = __allProps`
        + bodyRestDeclaration(ir.metadata.restPropsName, ir.metadata.restPropsOmittedKeys, propsObjectName)
    } else {
      const hydrationProps = `__instanceId, ${bfScopeAlias}, ${bfChildAlias}, ${bfNoSerializeAlias}, ${bfParentPropsAlias}, ${bfParentAlias}, ${bfMountAlias}, __bfRow: __bfRowIn, __bfUnit, ${serverLinkAliases}, __bfUnsendable, ${dataKeyAlias}`
      const parts: string[] = []
      // Rename-aware `key: local` bindings (b4f5075), shared with
      // TestAdapter via `propsDestructureBinding` — see its docstring for
      // the `class` → `className` reserved-word rationale.
      const propsParams = ir.metadata.propsParams
        .map((p: ParamInfo) => propsDestructureBinding(p))
        .join(', ')
      if (propsParams) {
        parts.push(propsParams)
      }
      parts.push(hydrationProps)
      const restPropsName = ir.metadata.restPropsName
      if (restPropsName) {
        parts.push(`...${restPropsName}`)
      }
      fullPropsDestructure = `{ ${parts.join(', ')} }`
    }

    // Default the props param to `{}` when the component has no required
    // props, so a bare no-arg call (`Foo()`) doesn't crash on destructuring
    // `undefined`. This makes a JSX-returning arrow hoisted from an
    // object-literal value (e.g. `THEME_LOGOS[id]()`) renderable at SSR
    // (#1663). `hasRequiredProps` ignores props that carry a destructuring
    // default, but the declared props type may still mark that field
    // required — so a bare `= {}` would fail `tsc`. Assert the default to the
    // param's own annotated type (`{} as T`); the destructuring defaults
    // supply the values at runtime. The SolidJS-style (`propsObjectName`)
    // branch opts in whenever the annotation is satisfiable by `{} as T`.
    const hasRequiredProps = ir.metadata.propsParams.some(
      (p: ParamInfo) => !p.optional && p.defaultValue === undefined && !p.isRest,
    )
    const wantsNoArgDefault = propsObjectName ? !propsTypeName : !hasRequiredProps
    const propsTypeExpr = typeAnnotation.replace(/^:\s*/, '')
    const noArgDefault = wantsNoArgDefault ? ` = {} as ${propsTypeExpr}` : ''

    const lines: string[] = []
    // Module-export keyword belongs to the adapter: it knows the target language
    // and whether the source declared the component as exported.
    const exportPrefix = ir.metadata.isExported === false ? '' : 'export '
    // A generic component's props type (and often its body) keeps
    // referencing the source's type parameter names verbatim — the
    // function's own declaration must carry them too, or those references
    // are unresolved names in the emitted `.tsx` (TS2304, xyflow's `Flow`).
    const typeParameters = ir.metadata.typeParameters ?? ''
    lines.push(`${exportPrefix}function ${name}${typeParameters}(${fullPropsDestructure}${typeAnnotation}${noArgDefault}) {`)

    // Vite-pipeline script registration (see `scriptAssets`'s field
    // docstring): register this call's resolved URLs against the request
    // context right away, independent of props — `__bfInlineScripts` is
    // then threaded through every `return (...)` this function can reach
    // (the plain tail return below, and both branches of an if-statement
    // root via `renderIfStatement`) so a component rendered after
    // `<BfScripts />` (e.g. inside Suspense) ships its scripts inline
    // instead of silently dropping them from the already-flushed collector.
    // `__bfInlinePreloads` (registered FIRST, so preloads flush ahead of
    // scripts wherever `<BfScripts />` renders them) follows the exact
    // same pattern for `preloadAssets` — see `AdapterGenerateOptions.
    // preloadAssets` and `hasPreloadAssets()`.
    if (this.hasPreloadAssets()) {
      lines.push(`  const __bfInlinePreloads = registerComponentPreloads(${JSON.stringify(this.preloadAssets)})`)
    }
    if (this.hasScriptAssets()) {
      lines.push(`  const __bfInlineScripts = registerComponentScripts(${JSON.stringify(this.scriptAssets)})`)
    }

    // Add props extraction for SolidJS-style pattern
    if (propsExtraction) {
      lines.push(propsExtraction)
    }

    if (signalInits) {
      lines.push(signalInits)
    }

    // The scope id (spec/scope-ids.md): minted by `bfScope` from the position
    // this instance is rendered at, so nothing random is emitted. It comes
    // after the body's own declarations because the unit its root element
    // opens may be named by one of them (`data-bf-permanent={key}`).
    lines.push(`  const __bf = ${scopeIdLine}`)
    lines.push('  const __scopeId = __bf.id')
    lines.push('  // The loops around a call extend this path; see renderLoop.')
    lines.push('  const __bfRow = __bf.row')

    // Generate props serialization code (flat format)
    // Only the outermost component reads bf-p via hydrate(); children get props via initChild().
    // An independent root (`__bf.link` is empty) is no host's child: it serializes its own.
    if (hasPropsToSerialize || (hasClientInteractivity && isRootComponent)) {
      lines.push('')
      lines.push(...this.propsJsonLines(name, hasPropsToSerialize, hydrationPayloadLines, liveOnlyProps))
    }

    lines.push('')

    // Handle if-statement roots (early return pattern)
    if (isIfStatement) {
      lines.push(ifCode)
      lines.push(`}`)
      return lines.join('\n')
    }

    const returnBody = this.wrapReturnExpr(jsxBody)

    if (this.hasScriptAssets()) {
      lines.push(`  return wrapWithInlineScripts((`)
      lines.push(`    ${returnBody}`)
      lines.push(
        this.hasPreloadAssets()
          ? `  ), __bfInlineScripts, __bfInlinePreloads)`
          : `  ), __bfInlineScripts)`,
      )
    } else {
      lines.push(`  return (`)
      lines.push(`    ${returnBody}`)
      lines.push(`  )`)
    }
    lines.push(`}`)

    return lines.join('\n')
  }

  /**
   * The lines that declare `__bfPropsJson`, the `bf-p` payload this instance
   * carries: its parent's when it was handed one, else its own props
   * serialized. The decision reads the host link of the minted scope
   * (`__bf.link`), which is empty for an independent root, so such an
   * instance serializes whatever its parent passed it as a live value.
   *
   * A component whose root branches open different units mints again in the
   * unit of the branch that renders (`BfRootAt`), and that scope decides
   * ownership, so the payload is a function of the scope there
   * (`__bfPropsOf`), evaluated for the context-unit mint here and again by
   * each branch.
   */
  private propsJsonLines(
    name: string,
    serialize: boolean,
    payload: readonly string[],
    liveOnlyProps: Record<string, string>,
  ): string[] {
    const body: string[] = serialize
      ? [
          `  // Serialize props for client hydration — root mounts only. A child's bf-p`,
          `  // is never read (it gets props live via initChild), and noSerialize`,
          `  // says the same for a component that is its parent's entire JSX body, so`,
          `  // neither one pays for — or can fail SSR on — a value nothing will read.`,
          `  let __bfPropsJson = __bf.link.parentProps`,
          `  if (!__bf.link.child && !__bf.link.noSerialize) {`,
          `    const __hydrateProps: Record<string, unknown> = {}`,
          ...payload,
          `    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, '${name}', ${JSON.stringify(liveOnlyProps)})`,
          `  }`,
        ]
      : [`  const __bfPropsJson = __bf.link.parentProps`]
    if (!this.currentRootVaries) return body
    const lines = serialize ? body : [`  let __bfPropsJson = __bf.link.parentProps`]
    return [
      `  const __bfPropsOf = (__bf: ReturnType<typeof bfScope>) => {`,
      ...lines.map(line => `  ${line}`),
      `    return __bfPropsJson`,
      `  }`,
      `  const __bfPropsJson = __bfPropsOf(__bf)`,
    ]
  }

  // ===========================================================================
  // Node Rendering
  // ===========================================================================

  /**
   * Public entry point for node rendering. Delegates to the shared
   * `IRNodeEmitter` dispatcher (#1290 step 1); per-kind logic lives in
   * the `IRNodeEmitter` methods below.
   */
  renderNode(node: IRNode, ctx?: HonoRenderCtx): string {
    return emitIRNode<HonoRenderCtx>(node, this, ctx ?? {})
  }

  // ===========================================================================
  // IRNodeEmitter implementation (Hono JSX)
  // ===========================================================================

  emitElement(node: IRElement, ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderElement(node, ctx)
  }

  emitText(node: IRText): string {
    return this.renderText(node)
  }

  emitExpression(node: IRExpression): string {
    return this.renderExpression(node)
  }

  emitConditional(node: IRConditional, ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderConditional(node, ctx)
  }

  emitLoop(node: IRLoop, _ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderLoop(node)
  }

  emitComponent(node: IRComponent, ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderComponent(node, ctx)
  }

  emitFragment(node: IRFragment, _ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderFragment(node)
  }

  emitSlot(_node: IRSlot): string {
    return '{children}'
  }

  emitIfStatement(_node: IRIfStatement, _ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    // If-statements are rendered at the component level (early-return pattern),
    // never inline. This arm is unreachable in practice but is required by
    // the IRNodeEmitter exhaustiveness contract.
    return ''
  }

  emitProvider(node: IRProvider, _ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    const children = this.renderChildren(node.children)
    // Quote literal values; expression / template / spread variants emit
    // their JS source verbatim into the Hono JSX output.
    const valueExpr = (() => {
      const v = node.valueProp.value
      switch (v.kind) {
        case 'literal': return codeSafeStringLiteral(v.value)
        case 'expression': return this.expressionValueToJs(v)
        case 'spread': return v.expr
        case 'template': return this.renderTemplateLiteralParts(v.parts)
        case 'boolean-attr':
        case 'boolean-shorthand': return 'true'
        case 'jsx-children': return 'undefined'
      }
    })()
    // Bridge BarefootJS Context to Hono's per-render context stack so
    // descendants that call useContext() at SSR see the provided value.
    // `provideContextSSR` is a helper exported from the client shim
    // (`@barefootjs/hono/client-shim`); generateImports auto-injects the
    // import when this expression is present in the rendered output.
    // The outer fragment makes the form valid JSX whether the provider
    // appears as the component root or nested inside JSX siblings.
    return `<>{provideContextSSR(${node.contextName}, ${valueExpr}, <>${children}</>)}</>`
  }

  emitAsync(node: IRAsync, _ctx: HonoRenderCtx, _emit: EmitIRNode<HonoRenderCtx>): string {
    return this.renderAsync(node)
  }

  /**
   * The whole text of a `<style>` / `<script>` (`IRElement.rawTextContent`,
   * #3934) as ONE `bfRawText` call over every part. Hono's own text escape
   * would put `&quot;` / `&lt;` into the CSS / JS, which the parser does not
   * decode there; `bfRawText` joins the parts and rewrites each `<`
   * that could begin markup, which is only sound over the whole text (an
   * end tag can be spelled across parts: `{'<'}{v}`).
   */
  private renderRawTextContent(tag: RawTextTag, parts: readonly (IRText | IRExpression)[]): string {
    const values = parts.map(part => (part.type === 'text' ? codeSafeStringLiteral(part.value) : `(${part.expr})`))
    return `{bfRawText("${tag}", [${values.join(', ')}])}`
  }

  renderElement(element: IRElement, ctx?: { isLoopItemRoot?: boolean }): string {
    return this.atRootUnit(element, this.renderElementIn(element, ctx))
  }

  /**
   * A root element that opens a unit, in a component whose roots disagree on
   * the unit they open: the instance is minted when this branch renders
   * (`BfRootAt`), so its id, the ids of what it hosts and the row path they
   * continue are the ones of this root.
   */
  private atRootUnit(element: IRElement, rendered: string): string {
    const unit = this.currentRootVaries && element.needsScope ? unitOpenedByElement(element) : null
    if (!unit) return rendered
    const props = this.currentComponentHasProps ? ' const __bfPropsJson = __bfPropsOf(__bf);' : ''
    return `<BfRootAt from={__bf} unit={${this.unitJs(unit)}} render={(__bf) => { const __scopeId = __bf.id; const __bfRow = __bf.row;${props} return (${rendered}) }} />`
  }

  private renderElementIn(element: IRElement, ctx?: { isLoopItemRoot?: boolean }): string {
    const tag = element.tag
    const attrs = this.renderAttributes(element)
    // A region or permanent node: what renders inside belongs to its unit.
    const children = this.inUnit(unitOpenedByElement(element), element.rawTextContent && isRawTextTag(tag)
      ? this.renderRawTextContent(tag, element.rawTextContent)
      : this.renderChildren(element.children))

    // Add hydration markers
    let hydrationAttrs = ''
    if (element.needsScope) {
      // Hydration markers (see spec/compiler.md "Slot identity"):
      //   bf-s = addressable scope id
      //   bf-h / bf-m = slot identity of a child scope
      //   bf-r = root-of-client-component marker
      //   bf-p = serialized props (root only; children receive props via initChild)
      hydrationAttrs += ` ${BF_SCOPE}={__scopeId}`
      const { host, mount } = this.hostLinkNames()
      hydrationAttrs += ` {...(${host} ? { "${BF_HOST}": ${host} } : {})}`
      hydrationAttrs += ` {...(${mount} ? { "${BF_AT}": ${mount} } : {})}`
      if (this.hasClientInteractivity) {
        hydrationAttrs += ` {...(__bf.callSite ? { "${BF_CALL}": __bf.callSite } : {})}`
        hydrationAttrs += ` {...(!__bf.link.child ? { "${BF_ROOT}": "" } : {})}`
      }
      if (this.currentComponentHasProps) {
        hydrationAttrs += ` {...(!__bf.link.child && __bfPropsJson ? { "${BF_PROPS}": __bfPropsJson } : {})}`
      }
    }
    // #2753: `element.keyAttr` is the ONE IR-resolved decision for this
    // row's key attribute — name AND value already worked out once in
    // `jsx-to-ir.ts`, replacing this adapter's own `loopKeyStack` (a mutated
    // stack of "how deep am I" the client runtime had no matching concept
    // of at all) and the separate `carriesDataKey` boolean.
    if (element.keyAttr) {
      if (element.keyAttr.value !== undefined) {
        // Mechanism 1: this element is directly a `.map()` row root compiled
        // inline here — the key is a concrete expression, spliced verbatim
        // exactly like `loopKeyStack`'s old `${loop.key}` did (it is already
        // valid TS source text, lifted straight from the JSX `key={}` attr).
        hydrationAttrs += ` ${element.keyAttr.name}={String(${element.keyAttr.value})}`
      } else {
        // Mechanism 2: this element is one of THIS component's own render
        // roots, relaying a key its OWN caller supplies at runtime (when
        // this component is itself invoked as a caller's keyed loop row) —
        // `__dataKey` is destructured from `__allProps` at the top of every
        // component for exactly this. Fragment-root scope (#2732): the other
        // four hydration markers live on the wrapping `<!--bf-scope:...-->`
        // comment (`wrapWithScopeComment` below) since `needsScope` is false
        // for every child of a fragment root — but `data-key` still needs to
        // land on an element, because the client runtime's `mapArray` adopt
        // loop reads it as a DOM attribute (`primaryEl.dataset.key`,
        // map-array.ts), not out of the comment.
        hydrationAttrs += ` {...(__dataKey !== undefined ? { "${element.keyAttr.name}": __dataKey } : {})}`
      }
    }
    if (element.slotId) {
      hydrationAttrs += ` bf="${element.slotId}"`
    }
    if (element.regionId) {
      hydrationAttrs += ` ${BF_REGION}="${element.regionId}"`
    }
    // #3059: the recognized `ref`-callback SSR-portal pattern. Stamp
    // `bf-po` directly on this element's own tag — matching exactly what
    // the client `createPortal(el, document.body, { ownerScope })` stamps
    // onto the SAME element at hydrate time (see `portal.ts`) — then route
    // the whole element through `collectSsrPortalElement` instead of
    // returning it for inline placement, so it renders at the `<BfPortals
    // />` outlet (see that function's docstring in `../portals.tsx`).
    if (element.ssrPortalOwnerScope) {
      hydrationAttrs += ` ${BF_PORTAL_OWNER}={__scopeId}`
    }

    const rendered = children
      ? `<${tag}${attrs}${hydrationAttrs}>${children}</${tag}>`
      : `<${tag}${attrs}${hydrationAttrs} />`

    if (element.ssrPortalOwnerScope) {
      return `{collectSsrPortalElement(__scopeId, ${rendered})}`
    }
    return rendered
  }

  private renderText(text: IRText): string {
    // IRText carries the entity-DECODED value (Phase 1 decodes JSX
    // character references). Re-encode for JSX SOURCE text: the shared
    // HTML escape covers `< > & "` (the JSX parser decodes them right
    // back; raw `'` is legal JSX text), and `{`/`}` — JSX expression delimiters with no named
    // entity — go numeric. Rendering then re-escapes with Hono's own
    // set, so output bytes match the pre-decode pipeline.
    // A `<style>` / `<script>` text child prints only as part of the whole
    // text (`renderRawTextContent`, #3934).
    if (text.rawText) throw rawTextChildError()
    return escapeHtml(text.value).replace(/\{/g, '&#123;').replace(/\}/g, '&#125;')
  }

  renderExpression(expr: IRExpression): string {
    // Keep null as 'null' for proper JSX rendering
    if (expr.expr === 'null' || expr.expr === 'undefined') {
      return 'null'
    }
    if (expr.rawText) throw rawTextChildError()
    // Handle @client directive - render an ordinary claimed 'text' slot pair
    // (slot unification A3, spec/slot-unification.md §5-A3). The expression
    // can't be evaluated server-side, so the range is EMPTY at SSR — the
    // client's claim creates the missing Text node on first write (A2's
    // `textNodeAfterComment`/`tAfter` create-if-absent semantics), same as
    // any other reactive text slot whose SSR value happens to be ''. This
    // replaces the old unpaired `<!--bf-client:sN-->` marker, which nothing
    // ever adopted — the one SSR byte change Step A allows.
    if (expr.clientOnly && expr.slotId) {
      // Slot unification Step B: see the Go adapter's identical comment —
      // `client-only-elision.ts` already proved `elidedPath` alone is
      // enough for the claim plan, so drop the marker pair entirely.
      if (expr.markerless) return ''
      return `{bfText("${expr.slotId}")}{bfTextEnd()}`
    }
    // Mark expressions with slotId using comment nodes for client JS to find.
    // This includes reactive expressions AND loop-param-dependent expressions
    // (which become reactive via per-item signals on the client).
    if (expr.slotId) {
      return `{bfText("${expr.slotId}")}{${expr.expr}}{bfTextEnd()}`
    }
    return `{${expr.expr}}`
  }

  renderConditional(cond: IRConditional, ctx?: HonoRenderCtx): string {
    // Handle @client directive - render comment markers for client-side evaluation
    if (cond.clientOnly && cond.slotId) {
      return `{bfComment("cond-start:${cond.slotId}")}{bfComment("cond-end:${cond.slotId}")}`
    }

    return `{${this.renderConditionalBody(cond, ctx)}}`
  }

  /**
   * The bare ternary text for `cond` — everything `renderConditional` would
   * wrap in `{…}`, minus that wrapping. `renderConditional` is the ONLY
   * place that should add the enclosing braces for a JSX-child position.
   *
   * The two branches below need genuinely different embedding rules, not
   * just a brace/no-brace toggle:
   *
   * - Non-reactive (`cond.slotId` is null): the whole thing collapses to a
   *   FLAT `cond ? whenTrue : whenFalse` — one JS expression, wrapped in
   *   `{…}` exactly once by whichever caller owns that position (either
   *   `renderConditional` for a JSX-child position, or an ENCLOSING
   *   ternary's own bare-branch splice when this conditional is itself
   *   nested — see `renderBareBranch`). So whenTrue/whenFalse must stay
   *   bare all the way down: a nested conditional branch renders through
   *   `renderConditionalBody` again (bare), never through the generic
   *   `renderNode`/`emitConditional` dispatch, which would re-brace it and
   *   break the .tsx parse where only a plain expression is legal (#2470).
   *
   * - Reactive (`cond.slotId` set): each branch is spliced through
   *   `wrapWithCondMarker`, which expects a self-contained renderable
   *   chunk — an HTML-element string it can tag with `bf-c`, or otherwise
   *   text/JSX content it splices directly as JSX CHILDREN inside a
   *   `<>…</>` fragment. A nested conditional branch here must keep going
   *   through the ordinary `renderNode`/`emitConditional` dispatch (via
   *   `renderNodeRawCtx`, unchanged) so it comes back as a complete,
   *   already-`{…}`-wrapped JSX expression container — valid as fragment
   *   children, which bare ternary text would not be.
   */
  private renderConditionalBody(cond: IRConditional, ctx?: HonoRenderCtx): string {
    // A conditional that is itself a loop item root (#1665 whole-item
    // conditional: `arr.map(t => cond && <li/>)`) makes its branch element the
    // loop item's root, so the `data-key` that reconciliation/hydration expect
    // belongs on that element — exactly like a non-conditional loop root. Pass
    // the flag through so `renderElement` emits `data-key`, matching the Go /
    // CSR adapters' generic `key`→`data-key` rewrite.
    const branchCtx: HonoRenderCtx | undefined = ctx?.isLoopItemRoot ? { isLoopItemRoot: true } : undefined

    if (!cond.slotId) {
      const whenTrue = this.renderBareBranch(cond.whenTrue, branchCtx)
      let whenFalse = this.renderBareBranch(cond.whenFalse, branchCtx)
      if (!whenFalse || whenFalse === '' || whenFalse === 'null') {
        whenFalse = 'null'
      }
      return `${cond.condition} ? ${whenTrue} : ${whenFalse}`
    }

    const whenTrue = this.renderNodeRawCtx(cond.whenTrue, branchCtx)
    let whenFalse = this.renderNodeRawCtx(cond.whenFalse, branchCtx)
    if (!whenFalse || whenFalse === '' || whenFalse === 'null') {
      whenFalse = 'null'
    }

    const trueWithMarker = this.wrapWithCondMarker(cond.whenTrue, whenTrue, cond.slotId)
    // For null false branch, render comment markers so client can insert content later
    const falseWithMarker = cond.whenFalse.type === 'expression' && cond.whenFalse.expr === 'null'
      ? `<>{bfComment("cond-start:${cond.slotId}")}{bfComment("cond-end:${cond.slotId}")}</>`
      : this.wrapWithCondMarker(cond.whenFalse, whenFalse, cond.slotId)

    return `${cond.condition} ? ${trueWithMarker} : ${falseWithMarker}`
  }

  /**
   * Like the base `renderNodeRaw`, but threads a render ctx through to
   * `renderNode` so a conditional branch can mark its element as a loop item
   * root (#1665). The `null` / `undefined` expression branch carries no
   * element, so it short-circuits exactly as the base helper does.
   */
  private renderNodeRawCtx(node: IRNode, ctx?: HonoRenderCtx): string {
    if (node.type === 'expression') {
      if (node.expr === 'null' || node.expr === 'undefined') return 'null'
      return node.expr
    }
    return this.renderNode(node, ctx)
  }

  /**
   * A branch of a NON-reactive conditional's flat ternary (#2470) — the
   * value must be a bare JS expression, since it's spliced directly into
   * `cond ? whenTrue : whenFalse`. Mirrors `renderNodeRawCtx`'s existing
   * `null`/`undefined` special case, extended to a nested conditional: that
   * branch renders through `renderConditionalBody` itself (bare), instead
   * of falling through to `renderNode`/`emitConditional`, which would wrap
   * it in its own `{…}` and break the .tsx parse in this brace-free
   * position. The `@client`-directive combination is excluded — its
   * rendering is a pair of independent marker expressions, not a single JS
   * expression, so it can't be spliced bare into a ternary branch either
   * way; that shape falls through to the pre-existing (unrelated) behavior.
   */
  private renderBareBranch(node: IRNode, ctx?: HonoRenderCtx): string {
    if (node.type === 'expression') {
      if (node.expr === 'null' || node.expr === 'undefined') return 'null'
      return node.expr
    }
    if (node.type === 'conditional' && !(node.clientOnly && node.slotId)) {
      return this.renderConditionalBody(node, ctx)
    }
    return this.renderNode(node, ctx)
  }

  private wrapWithCondMarker(node: IRNode, content: string, condId: string): string {
    // Components don't reliably forward bf-c to their root element.
    // Use comment markers so insert() can find them via TreeWalker.
    // This matches the client-side template behavior (renderChild returns
    // ${...} expressions which also get comment-wrapped by addCondAttrToTemplate).
    if (node.type === 'component') {
      return `<>{bfComment("cond-start:${condId}")}${content}{bfComment("cond-end:${condId}")}</>`
    }

    // If content is a single raw HTML element, add bf-c attribute.
    // For fragments (multiple sibling elements), use comment markers.
    if (content.startsWith('<') && node.type !== 'fragment') {
      const match = content.match(/^<(\w+)/)
      if (match) {
        return content.replace(`<${match[1]}`, `<${match[1]} bf-c="${condId}"`)
      }
    }

    // Expression node: wrap in braces for valid JSX. A bare-expression
    // branch that reads the loop item (`refsLoopParam`) is allocated its
    // OWN slotId (loop-branch-stale-text fix) so a per-item update effect
    // can claim and rewrite it without the outer conditional re-evaluating
    // (#1250 phase 3 marker conformance). That inner slot needs its own
    // `bfText`/`bfTextEnd` marker pair nested INSIDE the outer cond-start/
    // cond-end pair — matching erb (`bf.text_start`/`bf.text_end`), jinja,
    // go-template (`bfTextStart`/`bfTextEnd`), and mojolicious byte-for-byte
    // in marker structure. A branch with no slotId (e.g. a plain string
    // literal — see conditional-wrapping-loop.ts) must gain no inner marker.
    if (node.type === 'expression') {
      const exprSlotId = (node as IRExpression).slotId
      const inner = exprSlotId ? `{bfText("${exprSlotId}")}{${content}}{bfTextEnd()}` : `{${content}}`
      return `<>{bfComment("cond-start:${condId}")}${inner}{bfComment("cond-end:${condId}")}</>`
    }

    // Text node or other: output as text
    return `<>{bfComment("cond-start:${condId}")}${content}{bfComment("cond-end:${condId}")}</>`
  }

  /**
   * What a loop needs for the row path of the components in a row
   * (spec/scope-ids.md "Positions"): the expression of the row's key (its
   * index when the loop has no key), and an index parameter of the loop's own
   * when it binds none. `key` is null for a row with no component call in it,
   * which has nothing to pass the path to.
   */
  private rowKeyPlan(loop: IRLoop): { key: string | null; syntheticParam: string } {
    if (!loop.children.some(containsComponentCall)) return { key: null, syntheticParam: '' }
    if (loop.key && loop.key.trim()) return { key: loop.key, syntheticParam: '' }
    // The `keys()` / `Object.keys()` / `Object.values()` shapes bind no index.
    const bindsIndex = !!loop.index && loop.iterationShape !== 'keys' && loop.objectIteration !== 'keys' && loop.objectIteration !== 'values'
    if (bindsIndex) return { key: loop.index, syntheticParam: '' }
    const index = `__bfI${loop.markerId}`
    return { key: index, syntheticParam: `, ${index}` }
  }

  /**
   * `rows` evaluated with the path of the row it renders: the key expression
   * is evaluated in the callback's own scope and rebound as `__bfRow`, so an
   * inner loop extends the row it is in and no name the callback binds can hide
   * a key.
   */
  private withRowPath(rows: string, key: string | null): string {
    return key === null ? rows : `((__bfRow) => ${rows})(bfRow(__bfRow, ${key}))`
  }

  renderLoop(loop: IRLoop): string {
    // clientOnly loops must not render items at SSR time, but must still emit
    // <!--bf-loop:<id>--><!--bf-/loop:<id>--> boundary markers so that mapArray()
    // on the client can locate the correct anchor node when inserting items.
    // Without the markers, mapArray() resolves anchor = null and appends new
    // elements after sibling markers (e.g. <!--bf-cond-start-->). (#872)
    // The marker id disambiguates sibling `.map()` calls under the same
    // parent (#1087).
    if (loop.clientOnly) {
      return `{bfComment('loop:${loop.markerId}')}{bfComment('/loop:${loop.markerId}')}`
    }

    // Preserve type annotations for loop params in .tsx output
    const paramAnnotation = loop.paramType ? `: ${loop.paramType}` : ''
    const indexAnnotation = loop.indexType ? `: ${loop.indexType}` : ''
    const row = this.rowKeyPlan(loop)
    const syntheticParam = row.syntheticParam
    const indexParam = loop.index ? `, ${loop.index}${indexAnnotation}` : syntheticParam
    // Render children with isLoopItemRoot so a DIRECT component member gets
    // its own randomized scope id (matching `IRComponent.loopItemRoot`,
    // #2444) rather than deriving from parent scope + slot like an
    // ordinarily-slotted child. The row's own `data-key`/`data-key-N`
    // attribute is no longer tracked here at all — `jsx-to-ir.ts` already
    // resolved it onto the row-root element's `keyAttr` (#2753).
    const children = this.renderChildrenInLoop(loop.children)

    let mapExpr: string
    // Raw TSX preamble text (types + JSX intact) for the JSX-runtime output
    const preamble = loop.preamble?.ssrText
    // When the rendered children are a JSX expression-container (e.g. a single
    // ternary `{cond ? <A/> : <B/>}` from renderConditional), they cannot be
    // used directly as an arrow body — `(x) => {…}` is parsed as a block
    // statement and the function returns undefined. Wrap with a fragment so
    // the body is unambiguously a JSX expression.
    let safeChildren = children.startsWith('{') ? `<>${children}</>` : children
    // Multi-root Fragment items (#1212): prepend a per-item start marker so
    // mapArray can pair each key with all of its DOM nodes. Wrap the body
    // in a Fragment so the prefix and the existing children share an arrow
    // expression body.
    if (loop.bodyIsMultiRoot) {
      // Per-item start marker: BF_LOOP_ITEM ('bf-loop-i'). `bfComment(k)`
      // emits `<!--bf-${k}-->`, so the argument here is `'loop-i'`, not
      // `'bf-loop-i'` (which would double the prefix to `<!--bf-bf-loop-i-->`
      // — a genuine SSR-emission bug this fixed, caught by #2763's fixture
      // being the first `bodyIsMultiRoot` case exercised on this adapter).
      safeChildren = `<>{bfComment('loop-i')}${children}</>`
    } else if (loop.bodyIsItemConditional && loop.key) {
      // Whole-item conditional (#1665): a per-item `<!--bf-loop-i:KEY-->`
      // anchor that is ALWAYS present (even when the item's conditional
      // renders nothing), carrying the key so the client's
      // `mapArrayAnchored` can hydrate every SSR-rendered item by its anchor.
      // `bfComment(k)` emits `<!--bf-${k}-->`, so the `loop-i:` argument
      // yields `<!--bf-loop-i:KEY-->`. `escapeCommentKey` (#2795 follow-up)
      // neutralizes `-` so a key can't spell `-->` and close the comment
      // early — see its docstring in `utils.ts`.
      safeChildren = `<>{bfComment('loop-i:' + escapeCommentKey(${loop.key}))}${children}</>`
    }
    // Apply chained `.sort()` / `.filter()` extracted to
    // `loop.sortComparator` / `loop.filterPredicate` (#1448 Tier B).
    // Pre-Tier-B this used `loop.array` directly — fine when an
    // SSR-side adapter (Go's `bf_sort`) applied the sort separately,
    // broken on Hono where the emitted JSX is the source of truth
    // for both SSR (runtime-eval) and CSR (template fallback).
    // `.toSorted` (non-mutating) preserves shared prop arrays across
    // renders — `.sort()` here would reorder `_p.items` in place.
    let chainedArray = applyHonoLoopChain(loop)
    const iterMethod = loop.method ?? 'map'

    safeChildren = this.withRowPath(safeChildren, row.key)

    // Re-emit `.entries()` / `.keys()` / `.values()` for Hono's runtime
    // JS evaluation. The IR stripped the iterator call and synthesised
    // param/index, so we reconstruct proper JS: `[...arr.entries()]`
    // (spread into an array so `.map()` works).
    let callbackParam: string
    if (loop.iterationShape === 'entries') {
      // Without `index` the row is bound whole (`pair => …`): the param is
      // the `[index, value]` pair itself.
      chainedArray = `[...${chainedArray}.entries()]`
      callbackParam = loop.index
        ? `([${loop.index}${indexAnnotation}, ${loop.param}${paramAnnotation}])`
        : `(${loop.param}${paramAnnotation}${indexParam})`
    } else if (loop.iterationShape === 'keys') {
      chainedArray = `[...${chainedArray}.keys()]`
      callbackParam = `(${loop.param}${paramAnnotation}${syntheticParam})`
    } else if (loop.objectIteration === 'entries') {
      // `objectIteration` (#2168 object-entries-map): reconstruct the
      // STATIC `Object.entries(x)` call the IR stripped off (`x` is
      // `chainedArray` here — a plain object, not an array). Unlike the
      // array `iterationShape === 'entries'` case above, this does NOT
      // require `loop.index` to be truthy: an elided/nested destructure
      // (`([, cfg]) => …`) leaves `index` null and falls to the generic
      // `paramAnnotation`/`loop.param` fallback below, where `loop.param`
      // is already the raw (valid) destructure-pattern text — only the
      // ARRAY needs wrapping in that case, matching the analogous split
      // in `applyIterationShape` (`ir-to-client-js/html-template.ts`).
      chainedArray = `Object.entries(${chainedArray})`
      callbackParam = loop.index
        ? `([${loop.index}${indexAnnotation}, ${loop.param}${paramAnnotation}])`
        : `(${loop.param}${paramAnnotation}${indexParam})`
    } else if (loop.objectIteration === 'keys') {
      chainedArray = `Object.keys(${chainedArray})`
      callbackParam = `(${loop.param}${paramAnnotation}${syntheticParam})`
    } else if (loop.objectIteration === 'values') {
      chainedArray = `Object.values(${chainedArray})`
      callbackParam = `(${loop.param}${paramAnnotation}${syntheticParam})`
    } else {
      callbackParam = `(${loop.param}${paramAnnotation}${indexParam})`
    }

    if (loop.flatMapCallback) {
      // Complex flatMap: use the original raw callback body (preserves JSX
      // for Hono's runtime JSX evaluation).
      mapExpr = `{${chainedArray}.flatMap(${loop.flatMapCallback.params} => ${loop.flatMapCallback.rawBody})}`
    } else if (preamble) {
      mapExpr = `{${chainedArray}.${iterMethod}(${callbackParam} => { ${preamble} return ${safeChildren} })}`
    } else {
      mapExpr = `{${chainedArray}.${iterMethod}(${callbackParam} => ${safeChildren})}`
    }
    // Wrap with loop boundary markers so reconciliation doesn't affect siblings.
    // bfComment('loop:<id>') → <!--bf-loop:<id>-->. The marker id is unique
    // per loop call site so sibling `.map()` calls under the same parent
    // get their own reconciliation range (#1087).
    return `{bfComment('loop:${loop.markerId}')}${mapExpr}{bfComment('/loop:${loop.markerId}')}`
  }

  private renderChildrenInLoop(children: IRNode[]): string {
    return children.map((child) => this.renderNode(child, { isLoopItemRoot: true })).join('')
  }

  /**
   * Render an if-statement chain as function-level code.
   * This is used for components with early return patterns.
   */
  renderIfStatement(ifStmt: IRIfStatement, ctx?: { isRootOfClientComponent?: boolean }): string {
    const lines: string[] = []

    // Generate scope variables declared in this if block. The Hono SSR
    // template is a `.tsx` file checked by tsc, so prefer the typed
    // initializer when present to keep `as <T>` casts intact — without
    // them, an emitted `const Tag = children.tag` (cast lost) raises
    // TS2604 at `<Tag/>` because `unknown` has no call signature. See
    // IRIfStatement.scopeVariables.typedInitializer docstring (#1453).
    for (const v of ifStmt.scopeVariables) {
      const init = (this.jsxConfig.preserveTypes && v.typedInitializer) || v.initializer
      lines.push(`    const ${v.name} = ${init}`)
    }

    // Render the consequent (then branch) JSX. Wrapped the same way the
    // tail return is (see `wrapReturnExpr`'s docstring) — a portal-marked
    // element (#3059) can be this branch's own root, and this splices
    // straight into `return (...)` below with no element wrapper.
    const consequent = this.wrapReturnExpr(this.renderNode(ifStmt.consequent, ctx))

    // Every early-return branch below wraps with `wrapWithInlineScripts`
    // when this call's `scriptAssets` resolved non-empty — same
    // `__bfInlineScripts` binding `generateComponent` declares at the top
    // of the function, reused across every branch this if-chain can take.
    // `__bfInlinePreloads` (same declare-once-reuse-every-branch pattern)
    // is threaded in as a third argument when `preloadAssets` also
    // resolved non-empty.
    const wrap = this.hasScriptAssets()
    const wrapPreload = this.hasPreloadAssets()
    const openReturn = wrap ? '    return wrapWithInlineScripts((' : '    return ('
    const closeReturn = wrap
      ? wrapPreload
        ? '    ), __bfInlineScripts, __bfInlinePreloads)'
        : '    ), __bfInlineScripts)'
      : '    )'

    // Build the if statement
    lines.unshift(`  if (${ifStmt.condition}) {`)
    lines.push(openReturn)
    lines.push(`      ${consequent}`)
    lines.push(closeReturn)
    lines.push(`  }`)

    // Handle the alternate (else branch)
    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'if-statement') {
        // else if chain - recursively render
        const elseIfCode = this.renderIfStatement(ifStmt.alternate as IRIfStatement, ctx)
        // Replace the leading 'if' with 'else if'
        lines.push(elseIfCode.replace(/^\s*if/, '  else if'))
      } else {
        // Final else branch with regular JSX — same wrap as the consequent.
        const alternate = this.wrapReturnExpr(this.renderNode(ifStmt.alternate, ctx))
        lines.push(wrap ? '  return wrapWithInlineScripts((' : '  return (')
        lines.push(`    ${alternate}`)
        lines.push(
          wrap
            ? wrapPreload
              ? '  ), __bfInlineScripts, __bfInlinePreloads)'
              : '  ), __bfInlineScripts)'
            : '  )',
        )
      }
    } else {
      // No alternate: the component renders nothing, as an empty scope pair
      // (spec/compiler.md "Empty scopes").
      lines.push(wrap ? '  return wrapWithInlineScripts((' : '  return (')
      lines.push(`    ${this.wrapWithScopeComment('{bfComment("empty")}')}`)
      lines.push(closeReturn.slice(2))
    }

    return lines.join('\n')
  }

  override renderAsync(node: IRAsync): string {
    const fallback = this.renderNode(node.fallback)
    const children = this.renderChildren(node.children)
    // Wrap the streaming body in an ErrorBoundary so a synchronous throw or
    // a rejected Promise during async resolution falls back to the same
    // `fallback` instead of aborting the stream / leaking an unhandled
    // rejection. Mirrors the runtime `BfAsync` component (#1375).
    //
    // Both tags use `__Bf`-prefixed aliases (see the import injection above)
    // so they can't collide with a user component named `Suspense` /
    // `ErrorBoundary` in the same module.
    //
    // `BfDomain` makes the boundary an async domain of its own for scope ids
    // (scope-ids.ts), as the runtime `BfAsync` does.
    return (
      `<BfDomain><__BfErrorBoundary fallback={<>${fallback}</>}>` +
      `<__BfSuspense fallback={<>${fallback}</>}>${children}</__BfSuspense>` +
      `</__BfErrorBoundary></BfDomain>`
    )
  }

  renderComponent(comp: IRComponent, ctx?: { isRootOfClientComponent?: boolean; isLoopItemRoot?: boolean }): string {
    const props = this.renderComponentProps(comp)
    const children = this.renderChildren(comp.children)

    // Determine how to pass scope to child component
    let scopeAttr: string
    // Mark child components with slotId for parent-first hydration
    // Add __bfChild when parent has client interactivity (will call initChild)
    const bfChildAttr = (comp.slotId && this.hasClientInteractivity) ? ' __bfChild={true}' : ''
    // Pass parent scope + slot id to the child so it can stamp bf-h / bf-m
    // for upsertChild's (bf-h, bf-m) primary lookup (#1249).
    const bfMountAttr = comp.slotId ? ` __bfParent={__scopeId} __bfMount={'${comp.slotId}'}` : ''
    if (!this.hasClientInteractivity) {
      // A server component's child is on its own (#4100). No `__bfChild`,
      // `__bfParent` or `__bfMount`: nothing will call `initChild` for it,
      // and `bf-h` would make the hydration walk skip it. The scope goes
      // down as `__bfScope`, which a client child ignores (it takes its own
      // `Name_xxxxxx` id, the one the walk resolves its init by) and a
      // server child inherits.
      //
      // When this component is itself linked to a host, its scope id starts
      // with a client component's name, and so does the id a server child
      // inherits. That child needs a link too, or the walk would run the
      // client component's init on it. `__bfServerParent` /
      // `__bfServerMount` carry it: a server child reads them, a client
      // child does not.
      const serverLink = ` {...(__bf.link.host ? { __bfServerParent: __scopeId, __bfServerMount: '${comp.slotId}' } : {})}`
      scopeAttr = comp.slotId ? ` __bfScope={\`\${__scopeId}_${comp.slotId}\`}${serverLink}` : ' __bfScope={__scopeId}'
    } else if (ctx?.isRootOfClientComponent) {
      // Root component: if it has a slotId, include it so client JS can find it
      // with [bf-s$="_sX"] selector. Otherwise pass parent's scope directly.
      //
      // This branch is the pass-through wrapper: a "use client" component
      // whose entire JSX body is this one nested component call, with no
      // wrapper DOM element between them. Two questions look like one here
      // and are not, which is why there are two flags:
      //
      //   markers (bf-r/bf-h/bf-m) — must reflect this mount's OWN status,
      //     so NO __bfChild. bf-r is a locator, not a serialization gate
      //     (BF_ROOT's docstring, packages/shared/src/markers.ts), and e2e
      //     specs match `[bf-s^="FooDemo_"][bf-r]` on exactly this shape.
      //   serialization — always skipped, so __bfNoSerialize regardless of
      //     __bfChild. The enclosing component's init always drives this one
      //     through a live upsertChild/initChild call, whether or not the
      //     enclosing component is itself a root, so its bf-p is dead weight
      //     that can still throw on an unserializable prop.
      //
      // A genuinely-root wrapper needs "no" to the first and "yes" to the
      // second at the same mount, so one boolean cannot carry both.
      //
      // Pass __bfParentProps so child component can use parent's serialized props
      const propsPassAttr = this.currentComponentHasProps ? ' __bfParentProps={__bfPropsJson}' : ''
      // Gated on the enclosing component actually having client JS, since that
      // init call is what makes the skip safe. `generateComponent`'s
      // if-statement-root path enters this branch with
      // `isRootOfClientComponent: true` hardcoded, so without the gate a
      // static component's interactive child would lose its bf-p with nothing
      // live to replace it.
      const bfNoSerializePassAttr = this.hasClientInteractivity ? ' __bfNoSerialize={true}' : ''
      if (comp.slotId) {
        scopeAttr = ` __instanceId={\`\${__scopeId}_${comp.slotId}\`}${propsPassAttr}${bfNoSerializePassAttr}${bfMountAttr}`
      } else {
        scopeAttr = ` __instanceId={__scopeId}${propsPassAttr}${bfNoSerializePassAttr}`
      }
      // Also pass bf-s for asChild/Slot patterns where the component
      // forwards props to a DOM element via {...props}.
      scopeAttr += ` ${BF_SCOPE}={__scopeId}`
    } else if (comp.loopItemRoot) {
      // A component that is the DIRECT root of a loop row owns its own
      // per-row identity — generate a unique scope id rather than deriving
      // from parent scope + slot (#2444). Pass __bfScope so it uses it as
      // fallback but still generates a unique id per iteration.
      if (comp.slotId) {
        scopeAttr = ` __bfScope={\`\${__scopeId}_${comp.slotId}\`}${bfChildAttr}${bfMountAttr}`
      } else {
        scopeAttr = ' __bfScope={__scopeId}'
      }
    } else if (comp.slotId) {
      // Components with slotId need unique scope with slot suffix
      // Format: ParentName_slotX for client JS matching
      scopeAttr = ` __instanceId={\`\${__scopeId}_${comp.slotId}\`}${bfChildAttr}${bfMountAttr}`
    } else {
      // Non-interactive components inherit parent's scope
      scopeAttr = ' __instanceId={__scopeId}'
    }

    // Where this call sits, for the callee's id (spec/scope-ids.md "Positions"):
    // the loops around it since this instance minted, and this instance's unit.
    scopeAttr += ' __bfRow={__bfRow} __bfUnit={__bf.unit}'
    // A call that may cross a unit tells its callee which props the compiler found
    // cannot be serialized; the callee refuses them if the call does cross (scope-ids.ts).
    if (comp.unsendableProps?.length) {
      const props = comp.unsendableProps.map(p => `${codeSafeStringLiteral(p.name)}: ${codeSafeStringLiteral(p.why)}`)
      scopeAttr += ` __bfUnsendable={{ ${props.join(', ')} }}`
    }

    const call = children
      ? `<${comp.name}${props}${scopeAttr}>${children}</${comp.name}>`
      : `<${comp.name}${props}${scopeAttr} />`
    // `data-bf-permanent` on the call opens a unit that the callee's instance
    // belongs to.
    return this.inUnit(unitOpenedByCall(comp), call)
  }

  /** `rendered` inside `unit` (nothing to wrap when the node opens none, or renders nothing). */
  private inUnit(unit: IRScopeUnit | null | undefined, rendered: string): string {
    return unit && rendered ? `<BfUnit unit={${this.unitJs(unit)}}>${rendered}</BfUnit>` : rendered
  }

  /**
   * The runtime value of a unit a node opens (`bfRegionUnit` /
   * `bfPermanentUnit`, scope-ids.ts). A key computed at render is evaluated
   * here, where the node is written, and falls back to the node's `id` the
   * way the router reads it; the runtime returns no unit when both come out
   * empty.
   */
  private unitJs(unit: IRScopeUnit): string {
    if (unit.kind === 'region') return `bfRegionUnit(${codeSafeStringLiteral(unit.id)})`
    const { key } = unit
    if (key.kind === 'literal') return `bfPermanentUnit(${codeSafeStringLiteral(key.value)})`
    const fallback = key.fallback ? `, ${this.attrValueToJsExpr(key.fallback)}` : ''
    return `bfPermanentUnit(${this.attrValueToJsExpr(key.value)}${fallback})`
  }

  /**
   * The `bfScope` call that mints this component's id. A non-interactive
   * component takes its host's scope (`hostScope`); one whose rendered roots
   * agree on a unit their root element opens (`IRMetadata.scopeUnits.root`)
   * belongs to that unit. When the roots disagree (`rootVaries`) which unit
   * applies is known only to the branch that renders, so the instance is
   * minted in the unit around the call.
   */
  private scopeMintCall(
    name: string,
    ir: ComponentIR,
    interactive: boolean,
    serializes: boolean,
    rootIsComponent: boolean,
  ): string {
    const root = ir.metadata.scopeUnits?.root
    const own = root ? `, own: ${this.unitJs(root)}` : ''
    const host = interactive ? '' : ', hostScope: true'
    // The link the parent passed is the minted scope's to keep or drop
    // (`MintedScope.link`, scope-ids.ts): across a unit the instance is an
    // independent root and keeps none of it.
    const link = interactive
      ? [
          'child: __bfChild',
          ...(serializes ? ['noSerialize: __bfNoSerialize'] : []),
          ...(serializes || rootIsComponent ? ['parentProps: __bfParentProps'] : []),
          'host: __bfParent',
          'mount: __bfMount',
        ].join(', ')
      : 'host: __bfParent || __bfServerParent, mount: __bfMount || __bfServerMount'
    // Whether a call crosses a unit is known where it renders, and what crosses is
    // what the caller passed, not what the compiler read off the call: a handler
    // name can hold `undefined`, and a spread can carry a function no mark names.
    // `arguments[0]` is the props as the caller passed them, before any default.
    const received = interactive ? 'arguments[0] ?? {}' : ''
    return `bfScope('${name}', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit${own}${host}, link: { ${link} }, unsendable: __bfUnsendable${received ? `, received: ${received}` : ''} })`
  }

  private renderFragment(fragment: IRFragment): string {
    const children = this.renderChildren(fragment.children)
    if (fragment.needsScopeComment) {
      return this.wrapWithScopeComment(children)
    }
    return `<>${children}</>`
  }

  /**
   * Wrap `body` in a fragment-rooted scope comment pair.
   * Shape (matches `hydrate.ts::hydrateCommentScope` / `scope.ts::getCommentScopeBoundary`):
   *   root:  <!--bf-scope:<scopeId>|<propsJson>-->…<!--bf-/scope:<scopeId>-->
   *   child: <!--bf-scope:<scopeId>|h=<host>|m=<slot>|<propsJson>-->…<!--bf-/scope:<scopeId>-->
   * `<scopeId>` stays at the front and the `h=` / `m=` segments come right
   * after it, so child detection reads them by position and never looks
   * inside the JSON, which is written with `<` and `>` escaped
   * (`escapeCommentJson`) so that no value can end the comment.
   * A server component's fragment root keeps the pair with the scope id
   * alone, as its element root keeps `bf-s`: no props, and no hydration (no
   * component is registered under its name).
   * The end marker bounds the scope's sibling range — without it, queries
   * from the fragment scope leak onto later siblings owned by the parent
   * (#2289).
   */
  /**
   * The names a component's template reads its host link by: the minted
   * scope's link (`__bf.link`), which holds nothing for an independent root.
   * A client component reads the link its parent passed it (`__bfParent` /
   * `__bfMount`); a server component's is the one its own host passed, if it
   * was linked (#4100: a server component's scope id starts with the client
   * component's name, and the link is what keeps the hydration walk from taking
   * it for an instance of that component).
   */
  private hostLinkNames(): { host: string; mount: string } {
    return { host: '__bf.link.host', mount: '__bf.link.mount' }
  }

  private wrapWithScopeComment(body: string): string {
    const { host, mount } = this.hostLinkNames()
    const hostExpr = `\${${host} ? \`|h=\${${host}}|m=\${${mount}}\` : ""}`
    const propsExpr = this.currentComponentHasProps
      ? '${__bfPropsJson ? `|${escapeCommentJson(__bfPropsJson)}` : ""}'
      : ''
    return `<>{bfComment(\`scope:\${__scopeId}${hostExpr}${propsExpr}\`)}${body}{bfComment(\`/scope:\${__scopeId}\`)}</>`
  }

  // ===========================================================================
  // Attribute Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for intrinsic-element attributes (Hono JSX).
   * Per-kind logic that used to live in a `switch (v.kind)` inside
   * `renderAttributes`; routed through the shared dispatcher so a new
   * AttrValue kind becomes a TS compile error here (#1290 step 2).
   */
  private readonly elementAttrEmitter: AttrValueEmitter = {
    // The decoded static value re-encodes for the JSX attr string (the
    // JSX parser decodes entities in quoted attribute values, so the
    // runtime sees the decoded string and escapes it on render).
    emitLiteral: (value, name) => `${name}="${escapeHtml(value.value)}"`,
    emitExpression: (value, name) => {
      const expr = this.expressionValueToJs(value)
      // Boolean attrs / presence-folded expressions: pass `undefined` when
      // falsy so Hono omits the attribute. Wrap in parens to keep `??`
      // operators inside `expr` from breaking the surrounding `|| undefined`.
      if (isBooleanAttr(name) || value.presenceOrUndefined) {
        return `${name}={(${expr}) || undefined}`
      }
      return `${name}={${expr}}`
    },
    emitBooleanAttr: (_value, name) => name,
    emitBooleanShorthand: () => '',
    emitTemplate: (value, name) => `${name}={${this.renderTemplateLiteralParts(value.parts)}}`,
    emitSpread: (value) => `{...${value.expr}}`,
    // Neither boolean-shorthand nor jsx-children is legal on intrinsic
    // elements. Returning empty string drops the entry silently — matches
    // pre-#1290 behavior.
    emitJsxChildren: () => '',
  }

  /**
   * AttrValue lowering for component-invocation props (Hono JSX).
   * Component props differ from intrinsic attrs in several places —
   * `jsx-children` is rendered as `<>…</>`, `expression` skips the
   * boolean-attr fold, etc. Kept as a separate emitter so each method
   * does one thing.
   */
  private readonly componentPropEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) =>
      // IR-authoritative string literal: `<X fill="var(--c)" />`.
      // Emitting as a plain JSX attr string (not a JS expression) is what
      // distinguishes a CSS-shaped value (`var(...)`, `url(...)`,
      // `calc(...)`) from a JS expression. The decoded value re-encodes
      // so the JSX parser hands the component the same decoded string.
      `${name}="${escapeHtml(value.value)}"`,
    emitExpression: (value, name) => `${name}={${this.expressionValueToJs(value)}}`,
    emitBooleanAttr: (_value, name) => name,
    emitBooleanShorthand: (_value, name) => name,
    emitTemplate: (value, name) => `${name}={${this.renderTemplateLiteralParts(value.parts)}}`,
    emitSpread: (value) => `{...${value.expr}}`,
    emitJsxChildren: (value, name) => {
      const rendered = value.children.map((c) => this.renderNode(c)).join('')
      return `${name}={<>${rendered}</>}`
    },
  }

  private renderAttributes(element: IRElement): string {
    const parts: string[] = []

    for (const attr of element.attrs) {
      // `/* @client */` attribute bindings are deferred to hydrate: the
      // client runtime sets/patches the attribute in a mount effect (the
      // CSR template omits it; ir-to-client-js emits the setAttribute
      // effect). Skip SSR emission so the server omits the attribute,
      // matching the client-deferred shape and avoiding a hydration
      // mismatch where the server renders an attribute the client would
      // re-derive on mount. #1966
      if (attr.clientOnly) continue
      if (isShadowedByRowKey(element, attr.name)) continue
      // The IR carries the canonical HTML attribute name (#2172:
      // `processAttributes` normalizes `className`→`class`, `htmlFor`→
      // `for`, camelCase aliases → lowercase). This adapter's target
      // language is JSX typed against `@barefootjs/jsx` html-types,
      // whose vocabulary is those same lowercase HTML names with ONE
      // JSX-ism: `className` (`class?: never`, #773). Map it back at
      // emit — the JSX-language equivalent of Go emitting `{{.X}}`.
      const jsxName = jsxAttrKey(attr.name)
      const guarded = this.renderAliasGuardedAttr(attr, jsxName)
      const lowered = guarded ?? emitAttrValue(attr.value, this.elementAttrEmitter, jsxName)
      if (lowered) parts.push(lowered)
      // An earlier spread's bag may hold this attribute under another key of
      // the props object (`htmlFor` beside `for`): clear it, so the attribute
      // renders once, with this later write (`IRAttribute.spreadAliasShadows`).
      // `void 0`, not `undefined`: the author's scope may bind that name
      // (`rows.map(undefined => …)`).
      if (lowered && attr.spreadAliasShadows) {
        parts.push(`{...{ ${attr.spreadAliasShadows.map(key => `${codeSafeStringLiteral(key)}: void 0`).join(', ')} }}`)
      }
    }

    // Add event handlers (as no-op for SSR)
    for (const event of element.events) {
      const handlerName = event.originalAttr ?? `on${event.name.charAt(0).toUpperCase()}${event.name.slice(1)}`
      parts.push(`${handlerName}={() => {}}`)
    }

    return parts.length > 0 ? ' ' + parts.join(' ') : ''
  }

  /**
   * A literal a later open spread may write under another key
   * (`IRAttribute.spreadAliasOverriders`: `tabIndex` beside `tabindex`,
   * `htmlFor` beside `for`): rendered only when every such bag lacks every
   * such key, so the attribute appears once, with the spread's value. A key
   * spelled as `jsxName` needs no guard: the props object merges it. Each
   * bag is read through a cast to a record, so a bag typed without the key
   * still type-checks, and nullish-safe, as JSX spreads a nullish bag as
   * nothing. Null when no spread may.
   */
  private renderAliasGuardedAttr(attr: IRAttribute, jsxName: string): string | null {
    const overriders = attr.spreadAliasOverriders
    if (!overriders || overriders.length === 0) return null
    const value = attr.value
    // The cast is TypeScript only: the read adds no name to the author's
    // scope, where a binding could shadow a global (`rows.map(Object => …)`).
    const tests = overriders.flatMap(({ bag, keys }) =>
      keys.map(key => `(${bag} as unknown as Record<string, unknown> | null | undefined)?.[${codeSafeStringLiteral(key)}] == null`)).join(' && ')
    if (value.kind === 'literal' || value.kind === 'boolean-attr') {
      return `${jsxName}={${tests} ? ${this.attrValueToJsExpr(value)} : undefined}`
    }
    // A closed rest key carrying an earlier write as its fallback: a later
    // bag that writes the attribute replaces the rest's value and the fallback.
    if (value.kind === 'expression' && attr.restRead !== undefined) {
      return `${jsxName}={${tests} ? (${this.expressionValueToJs(value)}) : undefined}`
    }
    return null
  }

  private renderComponentProps(comp: IRComponent): string {
    const parts: string[] = []
    let keyValue: string | null = null
    // A keyed invocation forwards its row key as the `data-key` prop below;
    // an author `data-key` prop beside it would be a duplicate JSX attribute
    // (TS17001) that the object-literal props lose anyway — same precedence
    // as `isShadowedByRowKey` for intrinsic elements (#2573).
    const hasRowKey = comp.props.some((p) => p.name === 'key')

    for (const prop of comp.props) {
      if (hasRowKey && prop.name === BF_KEY) continue
      if (prop.name === 'key') {
        // JSX key → data-key only. Hono JSX strips `key` from HTML output
        // (delete props["key"]), so emitting key={} is a no-op. We only need
        // data-key which the BarefootJS client runtime uses for reconciliation.
        keyValue = this.attrValueToJsExpr(prop.value)
        continue
      }
      const lowered = emitAttrValue(prop.value, this.componentPropEmitter, prop.name)
      if (lowered) parts.push(lowered)
    }

    // Add data-key prop when key is present for client-side reconciliation
    // This allows the child component to add data-key attribute to its root element
    if (keyValue) {
      parts.push(`data-key={${keyValue}}`)
    }

    return parts.length > 0 ? ' ' + parts.join(' ') : ''
  }

  private attrValueToJsExpr(value: AttrValue): string {
    switch (value.kind) {
      case 'literal': return codeSafeStringLiteral(value.value)
      case 'expression': return this.expressionValueToJs(value)
      case 'spread': return value.expr
      case 'template': return this.renderTemplateLiteralParts(value.parts)
      case 'boolean-shorthand':
      case 'boolean-attr': return 'true'
      case 'jsx-children': return 'undefined'
    }
  }

  /**
   * Hono runs JS at SSR time, so a structured template can be
   * re-materialised as the equivalent runtime JS — a `${MAP[KEY]}` lookup
   * becomes an indexed access against the resolved cases, runtime-identical
   * to the client emit path. Delegates to the single renderer shared with
   * that path and with the IR-time component-prop collapse, which also adds
   * the `preserveTypes` index annotation for this .tsx output (#2565).
   *
   * The parts' RAW keys/conditions are used (not their `templateX`
   * projections) because this output runs inside the destructured-prop
   * scope of the emitted component.
   */
  private renderTemplateLiteralParts(parts: IRTemplatePart[]): string {
    return this.renderTemplatePartsAsJs(parts)
  }

}

// Export singleton instance for convenience
export const honoAdapter = new HonoAdapter()
