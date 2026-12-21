/**
 * CSR test renderer
 *
 * Uses lower-level compiler APIs (analyzeComponent, jsxToIR, generateClientJs)
 * to produce client JS with forced CSR template generation.
 * No adapter is needed — only the client JS template function is evaluated.
 */

import {
  analyzeComponent,
  buildMetadata,
  jsxToIR,
  createRegionIdState,
  generateClientJs,
  analyzeClientNeeds,
  listComponentFunctions,
  decideClientOnlyElision,
  checkStatementWrites,
  siblingChildInputReadFilter,
  checkRichTypeMethodCalls,
  refuseUnsafeRenderReferences,
  type ComponentIR,
} from '@barefootjs/jsx'
import { CSRAdapter } from '@barefootjs/client/csr-adapter'
import { createComponent } from '@barefootjs/client/runtime'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compileFixtureJSX, harnessProgramFor } from './harness-program'

// The CSR runtime is a JS engine, so — like Hono / any `JsxAdapter` — it runs
// an off-subset callback body (`filter`/`sort` predicate the compiler can't
// lower) verbatim. Model that capability here so the CSR harness compiles such
// a predicate instead of tripping the DSL-only BF021. See
// `spec/callback-fidelity.md`.
const csrAcceptsCallbackBody = () => true

const CSR_TEMP_DIR = resolve(import.meta.dir, '../.csr-render-temp')

export interface CsrRenderOptions {
  /** JSX source code */
  source: string
  /** Props to inject (optional) */
  props?: Record<string, unknown>
  /** Additional component files (filename → source) */
  components?: Record<string, string>
  /**
   * The component to mount when `source` declares several (a fixture's
   * `componentName`). Without it the harness mounts the LAST component
   * `hydrate()` registered — source order — which is the wrong one as soon
   * as a same-file child is declared after its parent
   * (`composite-row-child-rest-bag-prop-hoisted`).
   */
  componentName?: string
}

/**
 * Compile JSX source to client JS with CSR template via lower-level APIs.
 * Forces template generation by adding the component name to usedAsChild.
 */
function throwIfErrors(ctx: { errors: Array<{ code: string; severity: string; message: string }> }, filePath: string): void {
  const errors = ctx.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compilation errors in ${filePath}:\n${errors.map(e => `${e.code} ${e.message}`).join('\n')}`)
  }
}

/**
 * Mirror `compiler.ts`'s refusal checks that run after the IR is built: this
 * harness bypasses `compileJSX`, so without them a component the production
 * pipeline refuses would compile here. `checkStatementWrites` covers a body
 * statement's write the client reads too early; `checkRichTypeMethodCalls`
 * covers a host rich-type method call with no lowering (BF021), which
 * otherwise reaches the client JS verbatim and throws on the JSON-revived
 * value (`r.at.getUTCFullYear()` on a loop row's ISO string).
 */
function throwIfProductionRefusals(
  componentIR: ComponentIR, filePath: string, timing: Parameters<typeof checkStatementWrites>[2],
  readsChildInput?: Parameters<typeof checkStatementWrites>[3],
): void {
  const errors: Parameters<typeof checkStatementWrites>[1] = []
  checkRichTypeMethodCalls(componentIR.root, componentIR.metadata, errors)
  checkStatementWrites(componentIR, errors, timing, readsChildInput)
  refuseUnsafeRenderReferences(componentIR, errors)
  throwIfErrors({ errors }, filePath)
}

function compileToClientJs(source: string, filePath: string): string {
  // Compile every component declared in the source file, mirroring the
  // production `compileMultipleComponents` flow (`packages/jsx/src/compiler.ts`).
  // A single-component compile would miss sibling components defined in the
  // same file — including module-scope declarations such as
  // `const Ctx = createContext(...)` that only the Provider-owning sibling
  // emits at module level. The CSR harness needs the full set so the
  // template lambdas can resolve cross-component module references (#1295).
  const componentNames = listComponentFunctions(source, filePath)
  const program = harnessProgramFor(source, filePath)
  if (componentNames.length === 0) {
    // Fall back to default-export resolution (preserves prior behaviour for
    // sources where `listComponentFunctions` returns nothing).
    const ctx = analyzeComponent(source, filePath, undefined, program, csrAcceptsCallbackBody)
    if (!ctx.jsxReturn) {
      throwIfErrors(ctx, filePath)
      return ''
    }
    const ir = jsxToIR(ctx)
    if (!ir) return ''
    throwIfErrors(ctx, filePath)
    // Slot unification Step B: mirror `compiler.ts`'s call before
    // `generateClientJs` — this harness bypasses `compileJSX` entirely, so
    // without this the CSR output here would never match the elision the
    // production pipeline (and this same fixture's SSR adapter output)
    // applies, a false byte-parity divergence.
    decideClientOnlyElision(ir)
    const componentIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(ctx),
      root: ir,
      errors: [],
    }
    componentIR.metadata.clientAnalysis = analyzeClientNeeds(componentIR)
    throwIfProductionRefusals(componentIR, filePath, ctx.reassignmentDiagnostics)
    return generateClientJs(componentIR)
  }

  const entries: { componentIR: ComponentIR; timing: Parameters<typeof checkStatementWrites>[2] }[] = []
  // As `compileJSX`: the file's `<Region>` ids are numbered across components.
  const regions = createRegionIdState()
  for (const componentName of componentNames) {
    const ctx = analyzeComponent(source, filePath, componentName, program, csrAcceptsCallbackBody)
    if (!ctx.jsxReturn) {
      throwIfErrors(ctx, filePath)
      continue
    }
    const ir = jsxToIR(ctx, regions)
    if (!ir) continue
    throwIfErrors(ctx, filePath)
    // Slot unification Step B — see the fallback branch above for why.
    decideClientOnlyElision(ir)
    const componentIR: ComponentIR = {
      version: '0.1',
      metadata: buildMetadata(ctx),
      root: ir,
      errors: [],
    }
    componentIR.metadata.clientAnalysis = analyzeClientNeeds(componentIR)
    entries.push({ componentIR, timing: ctx.reassignmentDiagnostics })
  }
  const readsChildInput = siblingChildInputReadFilter(entries.map(e => e.componentIR))
  const outputs: string[] = []
  for (const { componentIR, timing } of entries) {
    throwIfProductionRefusals(componentIR, filePath, timing, readsChildInput)
    const js = generateClientJs(componentIR, componentNames)
    if (js) outputs.push(js)
  }
  return outputs.join('\n')
}

export async function renderCsrComponent(options: CsrRenderOptions): Promise<string> {
  const { source, props = {}, components, componentName } = options

  // Compile child components first and collect their client JS
  const childClientJsList: string[] = []
  if (components) {
    for (const [filename, childSource] of Object.entries(components)) {
      const clientJs = compileToClientJs(childSource, filename)
      if (clientJs) childClientJsList.push(clientJs)
    }
  }

  // Compile main component
  const clientJs = compileToClientJs(source, 'component.tsx')
  if (!clientJs) throw new Error('No client JS generated')

  // Build evaluation module
  const allClientJs = [...childClientJsList, clientJs].join('\n')
  const code = buildCsrEvalModule(allClientJs, props, componentName)

  await mkdir(CSR_TEMP_DIR, { recursive: true })
  const tempFile = resolve(
    CSR_TEMP_DIR,
    `csr-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`,
  )
  await Bun.write(tempFile, code)

  try {
    const mod = await import(tempFile)
    return mod.default ?? ''
  } finally {
    await rm(tempFile, { force: true }).catch(() => {})
  }
}

/** Mount the emitted module with its fixture-local imports and the DOM runtime. */
export async function renderMountedCsrComponent(options: CsrRenderOptions): Promise<string> {
  const { source, props = {}, components, componentName } = options
  const result = compileFixtureJSX(source, 'component.tsx', { adapter: new CSRAdapter() })
  throwIfErrors(result, 'component.tsx')
  const clientJs = result.files.find(file => file.type === 'clientJs')
  const name = componentName ?? listComponentFunctions(source, 'component.tsx').at(-1)
  if (!clientJs || !name) throw new Error('CSR mount requires a compiled component')

  await mkdir(CSR_TEMP_DIR, { recursive: true })
  const dir = await mkdtemp(resolve(CSR_TEMP_DIR, 'mount-'))
  const registerDom = typeof document === 'undefined'
  if (registerDom) GlobalRegistrator.register()
  const host = document.createElement('div')
  const placeholder = host.appendChild(document.createElement('div'))
  document.body.append(host)
  try {
    for (const [filename, content] of Object.entries(components ?? {})) {
      await Bun.write(resolve(dir, filename), content)
    }
    const entry = resolve(dir, 'entry.mjs')
    await Bun.write(entry, clientJs.content)
    await import(entry)
    const { __instanceId, ...componentProps } = props
    const root = createComponent(name, componentProps, undefined, undefined, placeholder)
    if (root.hasAttribute('bf-s')) root.setAttribute('bf-s', typeof __instanceId === 'string' ? __instanceId : 'test')
    return host.innerHTML
  } finally {
    host.remove()
    if (registerDom) await GlobalRegistrator.unregister()
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Remove every top-level `import` declaration from generated client JS
 * (named, default, namespace and bare side-effect forms), leaving the
 * rest of the module byte-for-byte. A walk over the TypeScript AST's
 * top-level statements, so an import-looking line inside a string,
 * template literal or comment is content and stays put.
 */
export function stripTopLevelImports(code: string): string {
  const statements = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS).statements
  let out = code
  for (const statement of [...statements].reverse()) {
    if (!ts.isImportDeclaration(statement)) continue
    out = out.slice(0, statement.getStart()) + out.slice(statement.end)
  }
  return out
}

/**
 * The local bindings an aliased runtime import declares (`import { untrack
 * as read } from '@barefootjs/client/runtime'` → `const read = untrack`).
 * `stripTopLevelImports` drops every import and the mock runtime below
 * stands in for each runtime export under its own name, so an aliased one
 * needs this line to reach the mock (#3952). Read off the TypeScript AST's
 * top-level import declarations, as `stripTopLevelImports` does.
 */
export function runtimeImportAliasBindings(code: string): string {
  const runtimeSources = new Set(['@barefootjs/client/runtime', '@barefootjs/client'])
  const statements = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS).statements
  // One line per binding: the harness joins several components' modules,
  // which may each import the same alias.
  const lines = new Set<string>()
  for (const statement of statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (!runtimeSources.has(statement.moduleSpecifier.text)) continue
    const bindings = statement.importClause?.namedBindings
    if (!bindings || !ts.isNamedImports(bindings)) continue
    for (const spec of bindings.elements) {
      if (spec.propertyName) lines.add(`const ${spec.name.text} = ${spec.propertyName.text}`)
    }
  }
  return [...lines].join('\n')
}

/**
 * Build a self-contained ES module that evaluates CSR template functions.
 *
 * Strategy:
 * 1. Define mock runtime functions (hydrate registers templates, renderChild renders them)
 * 2. Execute client JS code (stripped of imports) which calls hydrate() for each component
 * 3. The last component registered is the main one — evaluate its template with props
 */
function buildCsrEvalModule(clientJs: string, props: Record<string, unknown>, componentName?: string): string {
  // The evaluation module supplies the runtime bindings used by the template.
  const strippedCode = stripTopLevelImports(clientJs)
  const aliasBindings = runtimeImportAliasBindings(clientJs)

  // Root scope id for the rendered tree. Shared / UI fixtures pass a
  // deterministic `__instanceId` (`<ComponentName>_test`) so the CSR
  // output's root `bf-s` canonicalises to `<ComponentName>_*` under
  // `normalizeHTML`, matching the SSR snapshot (#1467 Phase 2a). Other
  // fixtures carry no `__instanceId`; they fall back to the legacy
  // hardcoded `test`, so their output is unchanged.
  const rootScope =
    typeof props.__instanceId === 'string' && props.__instanceId
      ? props.__instanceId
      : 'test'

  // `__instanceId` only pins the root scope above. Production's `_p` never
  // carries it, and an element spread of the caller's props (`{...props}`)
  // would print it as an attribute, so the template and init see the rest.
  const { __instanceId: _instanceId, ...componentProps } = props

  return `
// Use the runtime serializer so merged attributes keep the same SVG names.
import { spreadAttrs } from '@barefootjs/client/runtime'

// --- Mock runtime ---
const __rootScope = ${JSON.stringify(rootScope)}
const __templates = new Map()
const __inits = new Map()
// Mirrors production's \`ComponentDef.comment\` (@barefootjs/client/runtime,
// component.ts): \`comment: true\` marks a synthesized inline-JSX-callback
// wrapper (#1211) whose render is transparent — the wrapper's own \`bf-s\` is
// never stamped because the parsed firstChild IS the inner component's root.
// Recorded here so the root bf-s injection below can skip it the same way.
const __comments = new Map()
// Mirrors production's \`ComponentDef.fragmentRoot\` (@barefootjs/client/runtime,
// component.ts): a genuine JSX-fragment-rooted component (\`return <>...</>\`)
// carries its scope identity on a wrapping \`<!--bf-scope:-->\` comment pair
// instead of a \`bf-s\` element attribute — recorded here so \`renderChild\`
// below can render that shape instead of splicing an attribute onto an
// element that, structurally, owns none of the parent-scope markers (#2732).
const __fragmentRoots = new Map()
// Mirrors production's \`ComponentDef.transparent\` (#3355): a stateless
// transparent-fragment child (\`<>{children}</>\`) owns no scope, so
// \`renderChild\` emits its markup as-is.
const __transparent = new Map()
// Mirrors production's \`ComponentDef.keyRelay\` (#4054): the template takes
// the row key and renders it itself, so \`renderChild\` does not stamp it.
const __keyRelay = new Map()
let __lastComponent = null

function hydrate(name, def) {
  if (def.template) __templates.set(name, def.template)
  if (def.init) __inits.set(name, def.init)
  __comments.set(name, !!def.comment)
  __fragmentRoots.set(name, !!def.fragmentRoot)
  __transparent.set(name, !!def.transparent)
  __keyRelay.set(name, !!def.keyRelay)
  __lastComponent = name
}

// Minimal stub scope so init bodies that read \`__scope.getAttribute\`
// don't throw. Real CSR runs init against the live DOM root; this mock
// substitutes a no-op object since template-eval doesn't depend on the
// scope's identity, only on what init writes to module-level state
// (e.g. provideContext for context-provider fixtures).
const __stubScope = { getAttribute: () => 'test', querySelectorAll: () => [], children: [] }
function __runInit(name, props) {
  const init = __inits.get(name)
  if (init) {
    try { init(__stubScope, props ?? {}) } catch {}
  }
}

// Tracks the scope id a nested renderChild() call should derive from —
// mirrors production's \`_parentScopeId\` (@barefootjs/client/runtime,
// component.ts). Starts at \`__rootScope\` (the fixture root).
let __parentScope = __rootScope

function renderChild(name, props, key, suffix, loopItemRoot) {
  const template = __templates.get(name)
  // Mirrors production's \`renderChild\` (@barefootjs/client/runtime,
  // component.ts, #2833): a loop item root keeps (bf-h, bf-m) slot
  // identity (\`hasSlot\`) but does NOT derive its scope id from the
  // parent slot — it gets its own \`Name_<random>\` id, same as a child
  // with no suffix at all.
  const hasSlot = !!suffix
  const derivesFromParent = hasSlot && !loopItemRoot
  const scopeId = derivesFromParent
    ? __parentScope + '_' + suffix
    : '~' + name + '_' + Math.random().toString(36).slice(2, 8)
  const relaysKey = !!__keyRelay.get(name)
  const templateKey = relaysKey ? key : undefined
  const stampedKeyAttr = key !== undefined && !relaysKey ? ' data-key="' + key + '"' : ''
  const isFragmentRoot = !!__fragmentRoots.get(name)
  // A stateless transparent-root child adds no scope (#3355): render its
  // markup as-is, resolve the hoisted-children placeholder against the
  // caller's scope, and keep only \`data-key\` on the first element —
  // mirrors production's renderChild.
  if (template && __transparent.get(name)) {
    const html = template(props, templateKey).trim()
      .replace(/\\s+bf-s="__BF_PARENT_SCOPE__"/g, ' bf-s="' + __parentScope + '"')
    if (!stampedKeyAttr) return html
    const m = html.match(/<([a-zA-Z][^\\s/>]*)/)
    if (!m) return html
    return html.slice(0, m.index) + html.slice(m.index).replace(/^(<[a-zA-Z][^\\s/>]*)/, '$1' + stampedKeyAttr)
  }
  // Slot-relationship markers (bf-h/bf-m) — mirrors the production
  // runtime renderChild in @barefootjs/client/runtime so CSR conformance
  // output asserts the same shape SSR emits. Stamped regardless of
  // \`loopItemRoot\` — see \`hasSlot\` above.
  const slotAttrs = hasSlot ? ' bf-h="' + __parentScope + '" bf-m="' + suffix + '"' : ''
  if (!template) {
    // A fragment-root child with no registered template still gets its
    // comment pair instead of bf-s, matching production's empty-shell
    // fallback (component.ts's \`renderChild\`).
    return isFragmentRoot
      ? '<!--bf-scope:' + scopeId + '--><div></div><!--bf-/scope:' + scopeId + '-->'
      : '<div bf-s="' + scopeId + '"' + slotAttrs + (key !== undefined ? ' data-key="' + key + '"' : '') + '>[' + name + ']</div>'
  }
  // Push \`__parentScope\` to this child's own derived scope while
  // \`template\` evaluates — mirrors production's renderChild
  // (@barefootjs/client/runtime, component.ts, its \`_parentScopeId\` push
  // around \`templateFn(props)\`, #2649) so a grandchild rendered inside
  // this child derives its scope from THIS scope rather than the
  // caller's, matching SSR (\`test_s0_s0\` instead of collapsing onto
  // \`test_s0\`).
  const __prevParentScope = __parentScope
  __parentScope = scopeId
  let __rawHtml
  try {
    __rawHtml = template(props, templateKey)
  } finally {
    __parentScope = __prevParentScope
  }
  // #1320: substitute the hoisted-children placeholder with the CALLER's
  // scope (\`__parentScope\`, restored by the \`finally\` above before this
  // line runs). Mirrors the production renderChild in @barefootjs/client/runtime.
  // Anchored to the exact attribute shape so user text containing the
  // sentinel is left alone.
  const html = __rawHtml.trim()
    .replace(/\\s+bf-s="__BF_PARENT_SCOPE__"/g, ' bf-s="' + __parentScope + '"')

  // A genuine fragment-root child (#2722) carries no bf-s/bf-h/bf-m element
  // attributes at all — wrap its markup in the same comment-boundary shape
  // SSR/hydrate use instead of splicing attrs into an element that owns
  // none of them. #2732: \`data-key\` still lands on the fragment's own
  // first element (mirrors production's \`spliceAttrsAfterFirstTag\`),
  // since \`mapArray\`'s adopt loop reads it as a DOM attribute, not out of
  // the comment.
  if (isFragmentRoot) {
    const hostSuffix = hasSlot ? '|h=' + __parentScope + '|m=' + suffix : ''
    // Search for the first tag anywhere (not anchored at index 0) —
    // templates may open with a comment marker (e.g.
    // \`<!--bf-cond-start:...-->\`) before the first real element, exactly
    // like production's \`spliceAttrsAfterFirstTag\` (component.ts).
    // The tag-name class is \`[a-zA-Z][^\\s/>]*\`, not \`\\w+\`: a custom
    // element must contain a hyphen, and \`\\w+\` spliced the attribute
    // into the middle of the name (\`<my data-key="1"-widget>\`), which
    // the parser then drops. Mirrors production's \`TAG_HEAD_PATTERN\`.
    let keyedHtml = html
    if (stampedKeyAttr) {
      const __m = html.match(/<([a-zA-Z][^\\s/>]*)/)
      if (__m) {
        const __pos = __m.index
        keyedHtml = html.slice(0, __pos) + html.slice(__pos).replace(/^(<[a-zA-Z][^\\s/>]*)/, '$1' + stampedKeyAttr)
      }
    }
    return '<!--bf-scope:' + scopeId + hostSuffix + '-->' + keyedHtml + '<!--bf-/scope:' + scopeId + '-->'
  }

  const bfsAttr = ' bf-s="' + scopeId + '"'
  const extraAttrs = slotAttrs + stampedKeyAttr
  // Dedupe bf-s only when the child template already carries one
  // (it was itself a renderChild call). slotAttrs / keyAttr still inject —
  // dropping them would regress list reconciliation. (#1320)
  const childRootHasBfs = /^<[a-zA-Z][^\\s/>]*[^>]*\\sbf-s="/.test(html)
  const childAttrs = childRootHasBfs ? extraAttrs : bfsAttr + extraAttrs
  if (childRootHasBfs && !extraAttrs) return html
  if (html.match(/^<[a-zA-Z][^\\s/>]*[^>]* bf="/)) {
    return html.replace(/ bf="/, childAttrs + ' bf="')
  }
  if (html.match(/^<[a-zA-Z][^\\s/>]*\\s[^>]*>/)) {
    return html.replace(/^(<[a-zA-Z][^\\s/>]*\\s[^>]*?)(\\s*\\/?>)/, '$1' + childAttrs + '$2')
  }
  return html.replace(/^(<[a-zA-Z][^\\s/>]*)/, '$1' + childAttrs)
}

// Noop stubs for init-phase functions (not needed for template evaluation)
const $ = (...args) => new Array(args.length - 1).fill(null)
const $t = (...args) => new Array(args.length - 1).fill(null)
const $c = (...args) => new Array(args.length - 1).fill(null)
const createSignal = (v) => [() => v, () => {}]
const createEffect = () => {}
const createMemo = (fn) => fn
// Env signal (router v0.5): mirrors @barefootjs/client's \`createSearchParams\`
// import surface — production returns a \`createSignal\`-shaped
// \`[getter, setter]\` tuple (reactive.ts's \`searchParamsTuple\`), so the mock
// matches that shape. The harness has no real request, so the getter
// resolves to an empty query (matching the SSR conformance default).
//
// Deliberately NOT also providing a bare module-scope \`searchParams\`
// binding: generated client JS destructures the getter out of
// \`createSearchParams()\` inside \`init...\` only — the template lambda
// references that destructured name directly. Emitted templates now
// carry their own env-signal prelude (\`const [sp] = createSearchParams()\`,
// the #2654 fix), which resolves against this stub. A bare
// \`searchParams\` stub here would silently paper over that
// ReferenceError instead of reproducing it, which is exactly how the
// bug stayed hidden until a fixture aliased the getter to \`sp\`.
// Shared tuple constant, not a fresh pair per call: production's
// \`createSearchParams()\` returns the stable request/document-scoped
// \`searchParamsTuple\` singleton, so per-call identity must match too.
const __searchParamsTuple = [() => new URLSearchParams(), () => {}]
const createSearchParams = () => __searchParamsTuple
const onMount = () => {}
const onCleanup = () => {}
const insert = () => {}
// Claim-plan interpreter stubs (slot unification A2/A3): \`lazySlots\`/
// \`claimSlots\` are called at init time (not deferred inside \`createEffect\`),
// so — like \`$\`/\`$t\`/\`$c\` above — they must at least return a benign no-op
// writer rather than throw, even though this harness never executes an
// actual DOM claim.
const lazySlots = () => () => {}
const claimSlots = () => ({ write: () => {} })
const initChild = (name, _scope, props) => { __runInit(name, props) }
const createComponent = () => null
const createPortal = () => {}
const applyRestAttrs = () => {}
// Mirror @barefootjs/client's \`forwardProps\` (forward-props.ts): the
// overrides, plus every source key not excluded, each read through a
// getter. A registration template spreads a \`{...rest}\` bag onto a child
// as \`...forwardProps(_p, {}, [<destructured keys>])\` (#3714).
function forwardProps(source, overrides, excludeKeys) {
  const result = {}
  const descs = Object.getOwnPropertyDescriptors(overrides)
  for (const key of Object.keys(descs)) {
    Object.defineProperty(result, key, { ...descs[key], enumerable: true, configurable: true })
  }
  for (const key of Object.keys(source)) {
    if (excludeKeys.includes(key) || key in result) continue
    Object.defineProperty(result, key, { get: () => source[key], enumerable: true, configurable: true })
  }
  return result
}
// Mirror @barefootjs/client/runtime escapeAttr: HTML-escape an
// interpolated attribute value (Hono's set: & " ' < >) so CSR template
// output matches the SSR-escaped reference. The harness strips the
// runtime import, so the template's escapeAttr(...) calls need this stub.
const escapeAttr = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
// Mirror @barefootjs/client/runtime escapeText: text-content escaping uses
// the same set as attributes (Hono escapes text identically). A nullish
// value renders as empty text (JSX/Solid semantics; #2137) — otherwise a
// bare \`{props.x}\` on an absent prop would surface literal "undefined".
// A boolean child renders no text either (#3824 step 5).
// An array child renders its items one after another (\`childText\`).
const childText = (value) => value == null || typeof value === 'boolean' ? '' : Array.isArray(value) ? value.map(childText).join('') : String(value)
const escapeText = (value) => value == null || typeof value === 'boolean' ? '' : escapeAttr(Array.isArray(value) ? childText(value) : value)
// Mirror @barefootjs/client/runtime escapeRawTextContent (#3934): the text of
// a \`<style>\` / \`<script>\` is not HTML-escaped; each \`<\` that could begin
// markup and each \`&\` that could begin a character reference is rewritten
// over the WHOLE joined text (\`escapeRawText\`, @barefootjs/shared).
const RAW_TEXT_ESCAPES = {
  style: { '<': '\\\\3c ', '&': '\\\\26 ' },
  script: { '<': '\\\\u003c', '&': '\\\\u0026' },
}
const escapeRawTextContent = (tag, value) => {
  const text = childText(value)
  let out = ''
  let copied = 0
  for (const match of text.matchAll(/<(?=[A-Za-z/!?])|&(?=[A-Za-z#])/g)) {
    const at = match.index
    let run = 0
    while (at - run > copied && text.charCodeAt(at - run - 1) === 92) run++
    out += text.slice(copied, run % 2 === 1 ? at - 1 : at) + RAW_TEXT_ESCAPES[tag][match[0]]
    copied = at + 1
  }
  return out + text.slice(copied)
}
// Mirror @barefootjs/client/runtime escapeCommentText (#2795 follow-up): the
// whole-item-conditional loop's \`bf-loop-i:<key>\` anchor comment neutralizes
// \`-\` (the only character that matters inside an HTML comment — the literal
// sequence \`-->\` terminates it early) rather than HTML-escaping, which does
// nothing there.
const escapeCommentText = (value) => value == null ? '' : String(value).replace(/-/g, '‐')
// Mirror @barefootjs/client/runtime bfMarkup/isBfMarkup (#2651): the
// JSX-element-as-non-children-prop markup brand. The compiler wraps an
// assembled HTML string in \`bfMarkup(...)\` at the producer (renderChild /
// initChild props); \`escapeTextOrMarkup\`/\`escapeTextOrNode\` below unwrap
// it raw instead of escaping it. A plain string key (not a Symbol) — see
// the production docstring for why.
const bfMarkup = (html) => ({ __bfMarkup: html })
const isBfMarkup = (value) => {
  if (typeof value !== 'object' || value === null) return false
  // Plain carrier objects only — mirrors production's prototype check so a
  // host object with a \`__bfMarkup\` expando never false-positives.
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  return typeof value.__bfMarkup === 'string'
}
// Mirror @barefootjs/client/runtime escapeTextOrMarkup (#2651): the STATIC/
// initial-render counterpart of escapeTextOrNode below — a claim-plan
// 'markup' slot's escape at template-build time. Branded values pass
// through raw; everything else gets the ordinary escapeText treatment.
const escapeTextOrMarkup = (value) => isBfMarkup(value) ? value.__bfMarkup : escapeText(value)
// Mirror @barefootjs/client/runtime escapeTextOrNode: a claimed 'markup'
// writer's value may be a live Node (spliced by identity), a bfMarkup()-
// branded value (#2651, unwrapped raw — same reasoning as
// escapeTextOrMarkup above), or a plain value (escaped like escapeText,
// above) — generated code calls this wrapper so a string never reaches
// \`writeMarkup\`'s \`innerHTML =\` unescaped. The harness never constructs a
// real Node, but must still mirror the branch so a template evaluating
// this call doesn't throw on a string value.
const escapeTextOrNode = (value) =>
  isBfMarkup(value) ? value.__bfMarkup :
  (typeof Node !== 'undefined' && value instanceof Node) ? value : escapeText(value)
// Mirror @barefootjs/client/runtime markupOrEmpty (#2775): the bare
// \`{children}\` passthrough splice's nullish guard. The value is
// already-stringified markup by the time the template lambda sees it
// (materializeComponent joins children into an HTML string before the
// template runs), so this never escapes — only a nullish (no children
// passed) value becomes \`''\` instead of the literal "undefined"/"null".
const markupOrEmpty = (value) => value == null ? '' : value
// Minimal Context model so fixtures with \`createContext\`/\`Provider\`
// (e.g. \`context-provider\`) can resolve \`useContext(ctx)\` during
// template eval. Real \`@barefootjs/client/runtime\` walks the DOM scope
// chain; the harness collapses that to a single global Map keyed by
// context identity since CSR conformance only renders one component tree
// at a time. (#1295)
const __ctxStore = new Map()
const createContext = (defaultValue) => ({ __bfCtxId: Symbol(), defaultValue })
const provideContext = (ctx, value) => { __ctxStore.set(ctx.__bfCtxId, value) }
const useContext = (ctx) => __ctxStore.has(ctx.__bfCtxId) ? __ctxStore.get(ctx.__bfCtxId) : ctx?.defaultValue
function styleToCss(value) {
  if (value == null) return null
  if (typeof value !== 'object') return String(value)
  const parts = []
  for (const [k, v] of Object.entries(value)) {
    if (v == null) continue
    const prop = k.replace(/[A-Z]/g, (m) => \`-\${m.toLowerCase()}\`)
    parts.push(\`\${prop}:\${v}\`)
  }
  return parts.join(';') || null
}
// Mirror @barefootjs/client/runtime/date.ts: the catalogued \`Date\` lowering
// (#2274/#2292) helper. \`recv\` is a real Date OR the ISO-string form a
// Date-typed prop arrives as post-hydration/JSON; a nil or unparseable
// receiver degrades to the zero value instead of throwing.
// The harness strips runtime imports, so generated \`date(...)\` calls
// need this local binding.
function date(recv, op) {
  const zero = op === 'toISOString' ? '' : 0
  if (recv === null || recv === undefined) return zero
  const d = recv instanceof Date ? recv : new Date(recv)
  if (Number.isNaN(d.getTime())) return zero
  return d[op]()
}
// Mirror @barefootjs/client's formatDate (#2324): the pure-function date
// formatter. Same stripped-imports reasoning as \`date\` above — the user's
// own \`import { formatDate } from '@barefootjs/client'\` is stripped with
// every other import, so the call in template/init code needs this mirror.
function formatDate(dateArg, pattern, timeZone = 'UTC', names = []) {
  // Nullish guard mirrors the client implementation: new Date(null) is
  // epoch 0, not Invalid Date, and the contract renders nil as ''.
  if (dateArg === null || dateArg === undefined) return ''
  const d = dateArg instanceof Date ? dateArg : new Date(dateArg)
  const t = d.getTime()
  if (Number.isNaN(t)) return ''
  const m = /^([+-])(\\d{2}):(\\d{2})$/.exec(timeZone)
  const offsetMinutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0
  const s = new Date(t + offsetMinutes * 60_000)
  const year = s.getUTCFullYear()
  const yyyy = (year < 0 ? '-' : '') + String(Math.abs(year)).padStart(4, '0')
  const month = s.getUTCMonth() + 1
  const day = s.getUTCDate()
  const weekday = s.getUTCDay()
  const pad2 = (n) => String(n).padStart(2, '0')
  const nameAt = (i) => names[i] ?? ''
  return pattern.replace(/YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D/g, (token) =>
    token === 'YYYY' ? yyyy
      : token === 'MMMM' ? nameAt(month - 1)
      : token === 'MMM' ? nameAt(12 + month - 1)
      : token === 'MM' ? pad2(month)
      : token === 'M' ? String(month)
      : token === 'DD' ? pad2(day)
      : token === 'D' ? String(day)
      : token === 'dddd' ? nameAt(24 + weekday)
      : nameAt(31 + weekday),
  )
}
// Mirror @barefootjs/client's queryHref (#2741 graduation): a pure
// base-path + query-params URL builder. Same stripped-imports reasoning
// as \`date\`/\`formatDate\` above — the user's own
// \`import { queryHref } from '@barefootjs/client'\` is stripped with
// every other import, so a call in template/effect code needs this
// mirror or the fixture fails with "queryHref is not defined".
function queryHref(base, params) {
  const u = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const member of value) if (member) u.append(key, member)
    } else if (value) {
      u.set(key, value)
    }
  }
  const qs = u.toString()
  return qs ? \`\${base}?\${qs}\` : base
}

// Mirror @barefootjs/client's untrack: runs the read without tracking it,
// which a template evaluation (no effect is running) does by calling it.
const untrack = (fn) => fn()

// --- Aliased runtime imports, bound to the mocks above ---
${aliasBindings}

// --- Execute client JS (registers templates via hydrate()) ---
${strippedCode}

// --- Pick the main component: the caller's \`componentName\` when given, else
// the last one \`hydrate()\` registered (source order) ---
const __mainComponent = ${componentName ? JSON.stringify(componentName) : '__lastComponent'}
if (!__templates.has(__mainComponent)) throw new Error('CSR harness: no template registered for ' + __mainComponent)

// --- Run main component init (so Provider state is set, child inits cascade) ---
__runInit(__mainComponent, ${jsPropsLiteral(componentProps)})

// --- Evaluate main component template ---
const __templateFn = __templates.get(__mainComponent)
let __html = __templateFn ? __templateFn(${jsPropsLiteral(componentProps)}) : ''
// #1320: resolve any hoisted-children placeholder that didn't pass
// through a nested renderChild. The outer bf-s="test" injection
// below runs second, so this substitution must precede it.
__html = __html.replace(/\\s+bf-s="__BF_PARENT_SCOPE__"/g, ' bf-s="' + __rootScope + '"')
// Inject bf-s="\${__rootScope}" on the root element to match SSR scope
// ID convention — appended AFTER user-defined attributes, mirroring
// Hono renderElement (#1295). Skip when the root already carries
// bf-s from a nested renderChild call (#1320 dedup), AND skip when the
// main component itself is a \`comment: true\` transparent wrapper —
// mirrors production's \`createComponent\` (component.ts), which leaves
// \`scopeId === null\` for such wrappers rather than stamping their own
// bf-s over the inner component's root (#2653).
if (!__comments.get(__mainComponent) && !/^<[a-zA-Z][^\\s/>]*[^>]*\\sbf-s="/.test(__html)) {
if (__html.match(/^<[a-zA-Z][^\\s/>]*[^>]* bf="/)) {
  __html = __html.replace(/ bf="/, ' bf-s="' + __rootScope + '" bf="')
} else if (__html.match(/^<[a-zA-Z][^\\s/>]*\\s[^>]*>/)) {
  __html = __html.replace(/^(<[a-zA-Z][^\\s/>]*\\s[^>]*?)(\\s*\\/?>)/, '$1 bf-s="' + __rootScope + '"$2')
} else {
  __html = __html.replace(/^(<[a-zA-Z][^\\s/>]*)/, '$1 bf-s="' + __rootScope + '"')
}
}
export default __html
`
}

/**
 * The caller's props as a JS expression for the generated harness module.
 * It evaluates to what `JSON.parse(JSON.stringify(props))` would, except
 * that a non-finite number, which JSON writes as `null`, is written as the
 * number itself: a client-side mount receives the caller's actual value.
 * No in-band marker is used, so no caller object can be mistaken for one.
 */
function jsPropsLiteral(props: Record<string, unknown>): string {
  return jsLiteral(props) ?? '{}'
}

/** `value` as a JS expression; `undefined` where JSON omits the value. */
function jsLiteral(value: unknown): string | undefined {
  if (typeof value === 'number' && !Number.isFinite(value)) return `(${String(value)})`
  if (Array.isArray(value)) {
    // By index, not `map`: a hole is `null` in JSON, and `map` skips it.
    return `[${Array.from({ length: value.length }, (_, i) => jsLiteral(value[i]) ?? 'null').join(',')}]`
  }
  if (value !== null && typeof value === 'object' && typeof (value as { toJSON?: unknown }).toJSON !== 'function') {
    const members: string[] = []
    for (const [key, member] of Object.entries(value)) {
      const literal = jsLiteral(member)
      // A computed key: a plain `"__proto__": …` member would set the prototype.
      if (literal !== undefined) members.push(`[${JSON.stringify(key)}]:${literal}`)
    }
    return `({${members.join(',')}})`
  }
  return JSON.stringify(value)
}
