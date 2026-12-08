/**
 * minijinja (Rust) template test renderer
 *
 * Compiles JSX source with `MinijinjaAdapter` and renders the resulting
 * `.j2` templates to HTML via the compiled `bf-render` binary
 * (`packages/adapter-rust/runtime/`: a `minijinja::Environment` wired up in
 * `backend_minijinja.rs`, driven by the payload-protocol conformance
 * renderer `src/bin/bf-render.rs`). Used by the adapter-tests conformance
 * runner (`runAdapterConformanceTests`).
 *
 * Near-verbatim port of the sibling Jinja2 harness
 * (`packages/adapter-jinja/src/test-render.ts`) — same `RenderOptions`
 * contract, same prop / signal / memo seeding order, same multi-component
 * IR pairing by basename and reachable-children error gate. The ONE
 * structural difference is how a render is invoked: adapter-jinja generates
 * a throwaway Python SCRIPT per fixture that inline-builds a props dict and
 * registers child renderers as Python closures; this harness instead
 * SERIALIZES that same information to a JSON payload (see the payload
 * protocol in the design doc) and hands it to one long-lived compiled Rust
 * binary — `bf-render` builds the child renderer closures itself from the
 * payload's `children` array (mirroring `buildChildRenderers` below, ported
 * to Rust in the runtime crate). `buildPythonProps` therefore becomes
 * `buildVars`, returning a plain JS object (the payload's `vars` field)
 * instead of a Python dict *source string* — no `pyStr`/`toPyLiteral`
 * string-building layer is needed, JSON.stringify does that job, EXCEPT for
 * non-finite numbers (`NaN`/`Infinity`/`-Infinity`) and JS `undefined`,
 * which JSON cannot represent — see `encodeSpecials` below for the
 * `__bf_special` sentinel that closes that gap.
 */

import { extractSsrDefaults, importsSearchParams } from '@barefootjs/jsx'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import type { ComponentIR, SsrDefault } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
// The Rust runtime crate (`barefootjs`, binary `bf-render`) lives alongside
// this package (mirrors adapter-jinja bundling `python/` in-tree). Built
// once (memoized below) and re-used across all conformance fixtures —
// NEVER built per fixture.
const RUNTIME_DIR = resolve(import.meta.dir, '../runtime')
const RUNTIME_MANIFEST = resolve(RUNTIME_DIR, 'Cargo.toml')
const BF_RENDER_BIN = resolve(RUNTIME_DIR, 'target/debug/bf-render')

export class RustNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RustNotAvailableError'
  }
}

/**
 * Recover the bare component name from a compiler-emitted template file
 * path. `templatesPerComponent` adapters write each component to
 * `<dir>/<ComponentName><adapter.extension>` (minijinja: `.j2`), and
 * downstream pairing logic needs the raw component name back so it can
 * look up the matching IR in `irsByName`.
 *
 * Exported for testing.
 */
export function templateBaseName(path: string, extension: string): string {
  const filename = path.substring(path.lastIndexOf('/') + 1)
  return filename.endsWith(extension)
    ? filename.slice(0, -extension.length)
    : filename
}

let _cargoAvailable: boolean | null = null
async function isCargoAvailable(): Promise<boolean> {
  if (_cargoAvailable !== null) return _cargoAvailable
  try {
    const proc = Bun.spawn(['cargo', '--version'], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    await proc.exited
    _cargoAvailable = proc.exitCode === 0
  } catch {
    _cargoAvailable = false
  }
  return _cargoAvailable
}

/**
 * Module-scope memoized build of the `bf-render` binary. The first caller
 * triggers `cargo build`; every subsequent fixture in the same test run
 * awaits the SAME promise (or observes it already resolved) instead of
 * re-invoking cargo — cargo's own incremental `target/` cache would make a
 * repeat build cheap, but there is no reason to pay even that per fixture.
 * A build FAILURE is a real `Error` (not `RustNotAvailableError`) — a
 * present-but-broken toolchain should fail loudly, not be silently skipped
 * like a genuinely absent one.
 */
let _buildPromise: Promise<void> | null = null
function ensureBfRenderBuilt(): Promise<void> {
  if (!_buildPromise) {
    _buildPromise = (async () => {
      const proc = Bun.spawn(
        ['cargo', 'build', '--manifest-path', RUNTIME_MANIFEST, '--bin', 'bf-render'],
        { stdout: 'pipe', stderr: 'pipe' },
      )
      const [stdout, stderr] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ])
      const exitCode = await proc.exited
      if (exitCode !== 0) {
        throw new Error(`cargo build --bin bf-render failed (exit ${exitCode}):\n${stderr}\n${stdout}`)
      }
    })()
  }
  return _buildPromise
}

export interface RenderOptions {
  /** JSX source code */
  source: string
  /** Template adapter to use */
  adapter: import('@barefootjs/jsx').TemplateAdapter
  /** Props to inject (optional) */
  props?: Record<string, unknown>
  /** Additional component files (filename → source) */
  components?: Record<string, string>
  /**
   * Explicit component to render when `source` declares multiple
   * exports (e.g. `ReactiveProps.tsx` → `PropsReactivityComparison`).
   * Mirrors the Hono reference's `componentName`; omitted for
   * single-export fixtures, which fall back to the default/first export.
   */
  componentName?: string
}


/**
 * Runs `compile` and returns, with its result, the component IRs the adapter
 * was handed, by component name. They are the compiler's own objects: the
 * `.ir.json` a compile writes loses the `Set`s the adapter reads (a computed
 * permanent key's `freeIdentifiers`).
 */
function compileKeepingIr<T>(
  adapter: import('@barefootjs/jsx').TemplateAdapter,
  compile: () => T,
): { result: T; live: Map<string, ComponentIR> } {
  const live = new Map<string, ComponentIR>()
  const generate = adapter.generate
  adapter.generate = function (ir, options) {
    live.set(ir.metadata.componentName, ir)
    return generate.call(adapter, ir, options)
  }
  try {
    return { result: compile(), live }
  } finally {
    adapter.generate = generate
  }
}

/**
 * The root scope id the harness sends. A fixture that pins it (`__instanceId:
 * '<ComponentName>_test'`, the shared-component fixtures) keeps it, and so
 * does one that says nothing (`'test'`), so the shared fixtures match the
 * scope ids Hono / Go emit. `__instanceId: null` is the scope-id conformance
 * input: the runtime mints the root id itself, as it does for a page root a
 * host renders (spec/scope-ids.md "Positions"); `null` here leaves the
 * payload's `scope_id` out.
 */
function rootScopeIdOf(props: Record<string, unknown> | undefined): string | null {
  if (props?.__instanceId === null) return null
  return typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
}

export async function renderMinijinjaComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentName: requestedName } = options

  // Compile child components first.
  //
  // A child SOURCE FILE may export more components than the parent actually
  // references (e.g. `../icon` exports ~30 icons + a generic `Icon`, but
  // `Checkbox` only imports `CheckIcon`). Some of those unreferenced
  // components legitimately can't lower to Jinja — the generic `Icon` spreads
  // `{...props}` onto CHILD components (`<GitHubIcon {...props}/>`), which has
  // no Jinja dict-splat form (Jinja dict literals can't splat a runtime dict
  // into named entries at a call site). Throwing on those would block a
  // fixture that never renders them. So defer the per-file error gate: collect
  // every component's template + IR up front, then (after the parent compile
  // pins the reachable set) re-generate ONLY the reachable children and throw
  // if any of THOSE error. Mirrors the Xslate/Jinja harness's reachable-children
  // emission (#checkbox).
  const childTemplates: Map<string, { template: string; ir: ComponentIR }> = new Map()
  if (components) {
    for (const [filename, childSource] of Object.entries(components)) {
      const { result: childResult, live } = compileKeepingIr(adapter, () => compileFixtureJSX(childSource, filename, { adapter, outputIR: true }))
      const childTemplateFiles = childResult.files.filter(f => f.type === 'markedTemplate')
      if (childTemplateFiles.length === 0) throw new Error(`No marked template for ${filename}`)
      const childIrFiles = childResult.files.filter(f => f.type === 'ir')
      if (childIrFiles.length === 0) throw new Error(`No IR output for ${filename}`)
      // The IR as the compiler built it, not its `.ir.json`: JSON turns the
      // `Set`s the adapter reads (`freeIdentifiers` of a computed permanent
      // key) into plain objects.
      const childIrs = childIrFiles.map(f => {
        const parsed = JSON.parse(f.content) as ComponentIR
        return live.get(parsed.metadata.componentName) ?? parsed
      })
      if (childTemplateFiles.length === 1) {
        childTemplates.set(childIrs[0].metadata.componentName, { template: childTemplateFiles[0].content, ir: childIrs[0] })
      } else {
        // Multi-component child source: pair template ↔ IR by basename.
        const childIrsByName = new Map(childIrs.map(i => [i.metadata.componentName, i]))
        for (const tf of childTemplateFiles) {
          const baseName = templateBaseName(tf.path, adapter.extension)
          const matchedIR = childIrsByName.get(baseName) ?? childIrs[0]
          childTemplates.set(matchedIR.metadata.componentName, { template: tf.content, ir: matchedIR })
        }
      }
    }
  }

  // Compile parent source. `siblingTemplatesRegistered: Boolean(components)`
  // matches this harness's real behavior — every sibling child template is registered
  // alongside the parent before rendering, so a loop-body cross-template
  // call resolves at render time (#2205).
  const result = compileFixtureJSX(source, 'component.tsx', {
    adapter,
    outputIR: true,
    siblingTemplatesRegistered: Boolean(components),
  })

  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compilation errors:\n${errors.map(e => e.message).join('\n')}`)
  }

  const templateFiles = result.files.filter(f => f.type === 'markedTemplate')
  if (templateFiles.length === 0) throw new Error('No marked template in compile output')

  const irFiles = result.files.filter(f => f.type === 'ir')
  if (irFiles.length === 0) throw new Error('No IR output (set outputIR: true)')
  const irs = irFiles.map(f => JSON.parse(f.content) as ComponentIR)
  // Explicit `componentName` wins (multi-export sources pin the render
  // target); otherwise default-export, first inline-exported, first IR.
  // Mirrors the Hono reference so multi-component fixtures render the
  // same export across adapters.
  const ir =
    (requestedName ? irs.find(i => i.metadata.componentName === requestedName) : undefined) ??
    irs.find(i => i.metadata.hasDefaultExport) ??
    irs.find(i => i.metadata.isExported) ??
    irs[0]

  let templateFile: { content: string } | undefined
  if (templateFiles.length === 1) {
    templateFile = templateFiles[0]
  } else {
    // Multi-component source: split the entry-point template from
    // siblings by pairing each template file to its IR by basename.
    const irsByName = new Map(irs.map(i => [i.metadata.componentName, i]))
    for (const tf of templateFiles) {
      const baseName = templateBaseName(tf.path, adapter.extension)
      const matchedIR = irsByName.get(baseName)
      if (matchedIR === ir) {
        templateFile = tf
      } else if (matchedIR) {
        childTemplates.set(matchedIR.metadata.componentName, { template: tf.content, ir: matchedIR })
      }
    }
  }
  if (!templateFile) throw new Error('No marked template in compile output')

  // Reachable-children error gate (#checkbox). Now that the entry-point `ir` is
  // pinned, close transitively over its cross-file component imports and verify
  // each reachable child lowers without error — re-generating the child IR
  // through a fresh adapter to attribute errors per component (the aggregate
  // compile errors aren't component-tagged). A child file may export
  // unreferenced components that legitimately can't lower (e.g. `../icon`'s
  // generic `Icon`); those are dropped silently rather than failing a fixture
  // that never renders them.
  {
    const reachable = new Set<string>()
    const queue = [...collectImportedComponentNames(ir)]
    while (queue.length > 0) {
      const name = queue.shift()!
      if (reachable.has(name)) continue
      const entry = childTemplates.get(name)
      if (!entry) continue // in-source sibling or non-compiled import
      reachable.add(name)
      queue.push(...collectImportedComponentNames(entry.ir))
    }
    for (const name of reachable) {
      const entry = childTemplates.get(name)
      if (!entry) continue
      // The child was first compiled WITHOUT `siblingTemplatesRegistered`, so
      // `entry.ir.errors` may already carry suppressible BF103s (cross-template
      // loop references the harness DOES register). Re-generate with siblings
      // registered and inspect ONLY the errors that pass appends — `generate`
      // resets its own error list and appends to `ir.errors`, so anything after
      // the pre-existing count is the authoritative siblings-registered result.
      const before = entry.ir.errors?.length ?? 0
      adapter.generate(entry.ir, { siblingTemplatesRegistered: true })
      const childErrors = (entry.ir.errors ?? [])
        .slice(before)
        .filter(e => e.severity === 'error')
      if (childErrors.length > 0) {
        throw new Error(
          `Compilation errors in reachable child ${name}:\n${childErrors.map(e => e.message).join('\n')}`,
        )
      }
    }
  }

  const componentName = ir.metadata.componentName

  if (!(await isCargoAvailable())) {
    throw new RustNotAvailableError('cargo not found — skipping minijinja rendering')
  }
  await ensureBfRenderBuilt()

  // Build temp directory.
  const tempDir = resolve(
    RENDER_TEMP_DIR,
    `minijinja-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // Write `.j2` files (parent + children), named by snake_case so the
    // adapter's `bf.render_child('<snake>', …)` calls + the runtime's
    // `render_named('<snake>', …)` resolve from the dir.
    await Bun.write(resolve(tempDir, `${toSnakeCase(componentName)}.j2`), templateFile.content)
    for (const [childName, { template }] of childTemplates) {
      await Bun.write(resolve(tempDir, `${toSnakeCase(childName)}.j2`), template)
    }

    const rootScopeIdRaw = rootScopeIdOf(props)

    // Build the JSON payload's `vars` field (a plain JS object — the JSON
    // equivalent of `buildPythonProps`'s Python dict SOURCE, minus the
    // string-building layer JSON.stringify now does for us). The declared
    // props, signals and memos are seeded by `bf-render` itself, through the
    // runtime's production seed (`root_ssr_defaults` / `seed_props` below).
    const vars = buildVars(props, ir)

    // Build the JSON payload's `children` registration array — metadata
    // only; `bf-render` builds the actual child-renderer closures itself
    // (mirroring `buildChildRenderers`'s per-child logic, ported to Rust).
    const childrenPayload = buildChildrenPayload(childTemplates)

    const payload: Record<string, unknown> = {
      templates_dir: tempDir,
      entry: toSnakeCase(componentName),
      ...(rootScopeIdRaw === null ? {} : { scope_id: rootScopeIdRaw }),
      vars,
      children: childrenPayload,
      ...buildSeedPayload(props, ir),
    }
    // (#1922) Request-scoped `searchParams()`: bind to an empty-query
    // reader only when the component imports `searchParams`, mirroring the
    // Jinja harness's conditional `SearchParams('')` binding.
    if (importsSearchParams(ir.metadata)) {
      payload.search_params = ''
    }
    // bf-p hydration payload (`BfInstance::props`): mirrors
    // `integrations/axum`'s `render_root` seeding `root.props` with the
    // route's props verbatim — the caller's raw props, unmodified. No
    // default-filling, no signal/memo seeding, no rest-bag nesting (that is
    // `vars`, above). Excludes internal harness-only keys (`__instanceId`
    // etc.), which are never a real caller-facing prop.
    const userProps: Record<string, unknown> = {}
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (key.startsWith('__')) continue
        userProps[key] = value
      }
    }
    payload.props = userProps

    await Bun.write(resolve(tempDir, 'payload.json'), JSON.stringify(encodeSpecials(payload)))

    const proc = Bun.spawn([BF_RENDER_BIN, resolve(tempDir, 'payload.json')], {
      stdout: 'pipe',
      stderr: 'pipe',
    })

    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])

    const exitCode = await proc.exited
    if (exitCode !== 0) {
      throw new Error(`bf-render failed (exit ${exitCode}):\n${stderr}`)
    }

    return stdout
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * The payload fields `bf-render` seeds the root's declared props, signals
 * and memos from, through the runtime's production
 * `derive_stash_from_defaults`: the statically-derived ssrDefaults (prop
 * defaults + signal / memo initial values, #2696: production seeds nothing
 * else), sent VERBATIM, over every prop the caller passed (a prop may itself
 * be named with a leading `__`). The rest bag is routed into `vars`, so the
 * seed's rest entry is dropped.
 */
function buildSeedPayload(
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): { root_ssr_defaults: Record<string, SsrDefault>; seed_props: Record<string, unknown>; rest_props_name: string | null } {
  return {
    root_ssr_defaults: extractSsrDefaults(ir.metadata) ?? {},
    seed_props: props ?? {},
    rest_props_name: ir.metadata.restPropsName ?? null,
  }
}

/**
 * Component names a component IR imports from sibling source files — i.e.
 * non-type imports from relative (`./` / `../`) specifiers. Used to compute the
 * transitive set of child components a fixture actually references (#checkbox).
 * Mirrors the Go / Xslate / Jinja harness helper of the same name.
 */
function collectImportedComponentNames(ir: ComponentIR): string[] {
  const names: string[] = []
  for (const imp of ir.metadata.imports ?? []) {
    if (imp.isTypeOnly) continue
    if (!imp.source.startsWith('.')) continue
    for (const spec of imp.specifiers ?? []) {
      if (spec.isNamespace) continue
      names.push(spec.alias ?? spec.name)
    }
  }
  return names
}

/**
 * Build the JSON payload's `children` array: one entry per child template,
 * carrying exactly the metadata `bf-render` needs to construct a child
 * renderer closure at render time (mirrors the payload protocol in the
 * design doc; see `runtime/src/backend_minijinja.rs`'s `render_child` for
 * the Rust-side closure — the near-verbatim structural counterpart of
 * adapter-jinja's `buildChildRenderers`, which instead emitted Python
 * closure SOURCE per child). `ssr_defaults` is sent VERBATIM — `value` /
 * `propName` / `isRestProps` intact — so the Rust runtime's
 * `derive_stash_from_defaults` (called per-call, inside `render_child`,
 * against the REAL child props) can resolve an aliased destructured prop's
 * CALLER-facing key (`n`) onto its local template var (`count`). Sending
 * only the flattened static `value` here was the #2524 SSR-half bug — it
 * left nothing for that resolution to read. `param_names` carries the
 * CALLER-facing name (`sourceName ?? name`) per prop — `render_child`'s
 * rest-bag "keep" set compares against child props keyed by whatever the
 * calling template passed, not the child's local binding.
 */
function buildChildrenPayload(
  childTemplates: Map<string, { template: string; ir: ComponentIR }>,
): Array<{
  name: string
  template: string
  ssr_defaults: Record<string, SsrDefault>
  rest_props_name: string | null
  param_names: string[]
}> {
  const out: Array<{
    name: string
    template: string
    ssr_defaults: Record<string, SsrDefault>
    rest_props_name: string | null
    param_names: string[]
  }> = []
  for (const [componentName, { ir: childIR }] of childTemplates) {
    const ssrDefaults = extractSsrDefaults(childIR.metadata) ?? {}
    out.push({
      name: componentName,
      template: toSnakeCase(componentName),
      ssr_defaults: ssrDefaults,
      rest_props_name: childIR.metadata.restPropsName ?? null,
      param_names: (childIR.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name),
    })
  }
  return out
}

/**
 * Convert PascalCase to snake_case for template naming (matches the
 * adapter's `toTemplateName`).
 */
function toSnakeCase(name: string): string {
  return name
    .replace(/([A-Z])/g, '_$1')
    .toLowerCase()
    .replace(/^_/, '')
}

/**
 * Build the JSON payload's `vars` object (the rest bag and the caller's
 * undeclared props), a plain JS object — the direct JSON counterpart of
 * adapter-jinja's `buildPythonProps` entries, minus the Python-dict-SOURCE
 * string-building it did (`pyStr`/`toPyLiteral`); `JSON.stringify` (via
 * `encodeSpecials` for the non-finite-number and `undefined` edge cases)
 * does that job here. Unlike `buildPythonProps`, this does NOT include a
 * `scope_id` entry — the payload protocol carries `scope_id` as its own
 * top-level field (see `renderMinijinjaComponent`), so threading a second
 * copy through `vars` would be redundant.
 *
 * Every declared prop, signal and memo is seeded at render time by the
 * production `derive_stash_from_defaults` (`bf-render`, from the payload's
 * `root_ssr_defaults` / `seed_props`; the same function `render_child` and
 * the axum integration call), and the seed overrides these entries. An
 * omitted declared prop is left out of the caller's props, never
 * null-filled, so the runtime's seed decides
 * (`spec/js-undefined-value.md`, "Shared: the seed and the default"): its
 * default when it has one, `undefined` otherwise; a fixture's explicit
 * `null` is a real `null`, and a fixture's `undefined` is `undefined`.
 *
 * Keys are the RAW (unmangled) prop names — same as `buildPythonProps` —
 * because reserved-word mangling is applied backend-side, in ONE place: the
 * Rust runtime's `render_named` (see `lib/minijinja-naming.ts`'s file
 * header, divergence 5).
 */
function buildVars(
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): Record<string, unknown> {
  const vars: Record<string, unknown> = {}

  // Route undeclared props into the rest bag (`bf.spread_attrs($<rest>)`).
  const restPropsName = ir.metadata.restPropsName
  // Caller-facing keys — an aliased destructured prop's DECLARED set for
  // rest-bag routing must match what the caller actually sent (`n`), not
  // the local binding (`count`), or the caller's own prop silently gets
  // swept into the rest bag as an undeclared extra (#2524).
  const declaredParams = new Set(ir.metadata.propsParams.map(p => p.sourceName ?? p.name))
  const restBagEntries: Array<[string, unknown]> = []
  if (restPropsName && props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      if (key === restPropsName || declaredParams.has(key)) continue
      restBagEntries.push([key, value])
    }
  }
  const routedKeys = new Set(restBagEntries.map(([k]) => k))

  if (restPropsName && !(props && restPropsName in props)) {
    vars[restPropsName] = Object.fromEntries(restBagEntries)
  }

  // User props. Skip a key that's already a declared param's LOCAL template
  // var name — the seed resolves that var (through `propName`, for an
  // aliased prop); the raw `props[key]` here would otherwise clobber it with
  // an UNRELATED value whenever a caller also passes a same-spelled-as-local-
  // name prop that isn't this param's actual `propName` (#2524 — surfaced by
  // the aliased-destructured-prop generated data points, which pass both `n`
  // (the real propName) and an incidental `count` key). A function value
  // has no template form.
  const localParamNames = new Set(ir.metadata.propsParams.map(p => p.name))
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      if (routedKeys.has(key) || localParamNames.has(key) || typeof value === 'function') continue
      vars[key] = value
    }
  }

  return vars
}


/**
 * Recursively replace JS's non-finite numbers (`NaN`, `Infinity`,
 * `-Infinity`) with the `{"__bf_special": "nan" | "inf" | "-inf"}` sentinel
 * — plain JSON has no way to represent them (`JSON.stringify(NaN)` silently
 * becomes `null`, losing the value). `bf-render` decodes the sentinel back
 * to the corresponding `f64` after `serde_json` parsing (see the design
 * doc's payload protocol). Applied once to the whole payload object before
 * `JSON.stringify` — covers `vars` and every child's `ssr_defaults`
 * uniformly rather than threading the transform through each builder.
 */
function encodeSpecials(value: unknown): unknown {
  // A fixture's `undefined` (a present key holding it, or an array
  // element) is the runtime's `JsValue::Undefined`; `JSON.stringify` would
  // drop the member (or write the element as `null`).
  if (value === undefined) return { __bf_special: 'undefined' }
  if (value instanceof Date) {
    // A Date prop crosses the language boundary as its ISO-8601 string —
    // the shared `date()` runtime helper (#2274/#2288) accepts an ISO
    // string as well as a native `chrono` date type. MUST come before the
    // generic object branch below, which REBUILDS the object via
    // `Object.entries()` — a Date's fields are non-enumerable, so that
    // rebuild would silently erase it into `{}`.
    return value.toISOString()
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { __bf_special: 'nan' }
    if (value === Infinity) return { __bf_special: 'inf' }
    if (value === -Infinity) return { __bf_special: '-inf' }
    return value
  }
  if (Array.isArray(value)) return value.map(encodeSpecials)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = encodeSpecials(v)
    }
    return out
  }
  return value
}

/** The host template the island renderer writes: the app's own markup. */
const ISLAND_HOST = '__island_host'

/**
 * Island conformance renderer: lays `options.project` out as a built app
 * (templates + manifest), then has `bf-render` render a host template that
 * calls `bf.island(componentName, props)` once per call, and returns each
 * call's HTML.
 */
export async function renderMinijinjaIslands(options: RenderIslandsOptions): Promise<string[]> {
  if (!(await isCargoAvailable())) {
    throw new RustNotAvailableError('cargo not found — skipping minijinja rendering')
  }
  await ensureBfRenderBuilt()
  const tempDir = resolve(RENDER_TEMP_DIR, `minijinja-island-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    for (const [relPath, content] of Object.entries(options.project.templates)) {
      await Bun.write(resolve(tempDir, relPath), content)
    }
    await Bun.write(resolve(tempDir, `${ISLAND_HOST}.j2`), '{{ bf.island(island_name, island_props) }}')
    const payload = {
      island: {
        templates_dir: tempDir,
        manifest: options.project.manifest,
        host: ISLAND_HOST,
        name: options.componentName,
        calls: options.calls,
      },
    }
    await Bun.write(resolve(tempDir, 'payload.json'), JSON.stringify(payload))
    const proc = Bun.spawn([BF_RENDER_BIN, resolve(tempDir, 'payload.json')], { stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
    if ((await proc.exited) !== 0) throw new Error(`bf-render island render failed:\n${stderr}`)
    return JSON.parse(stdout) as string[]
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
