/**
 * ERB (Embedded Ruby) template test renderer
 *
 * Compiles JSX source with `ErbAdapter` and renders the resulting `.erb`
 * templates to HTML via `ruby` + Ruby stdlib `erb`, driven through
 * `BarefootJS::Context` + `BarefootJS::Backend::Erb`. Used by the
 * adapter-tests conformance runner (`runAdapterConformanceTests`).
 *
 * Mirrors the sibling Text::Xslate `test-render.ts` (same `RenderOptions`
 * contract, same prop / signal / memo seeding, same multi-component
 * child-renderer registration), but two things are ERB-specific:
 *
 *   - Props / ssrDefaults cross the JS→Ruby boundary as JSON
 *     (`JSON.parse(..., symbolize_names: true)`), never hand-built Ruby
 *     literals — the runtime's whole value domain is JSON-shaped
 *     symbol-keyed Hashes, so this is a straight `JSON.stringify` on the JS
 *     side with no per-type literal-escaping logic to keep in sync.
 *   - The Ruby runtime lives entirely inside this package (`lib/`); unlike
 *     the Perl ports there is no separate "core" package to add to the
 *     load path.
 *
 * Child components are wired through the production
 * `BarefootJS::Context#register_child_renderer` so the child's `bf-s` scope
 * id derives from `<parentScope>_<slotId>` exactly as a real `bf build`
 * page would. As of #2158, the child-vars seeding step also runs the exact
 * production sequence — `BarefootJS::Context.derive_vars_from_defaults`,
 * the same call `register_components_from_manifest` makes
 * (`lib/barefoot_js.rb` ~lines 283-292) — instead of a harness-local
 * `defaults.merge(child_props)` shortcut. That shortcut is why the #2157
 * bug (a manifest `propName` riding in as a JSON String, looked up against
 * symbol-keyed runtime prop Hashes, so `children` silently fell back to
 * the static default and rendered empty) was invisible to this whole
 * conformance corpus: the harness never exercised the code path the bug
 * lived in. Now it does, so the same class of regression is caught by
 * every fixture that renders a child component, not just a dedicated
 * regression test.
 */

import { extractSsrDefaults, importsSearchParams } from '@barefootjs/jsx'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import type { ComponentIR, SsrDefault } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'
import { rubySymbolLiteral } from './adapter/lib/ruby-naming.ts'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
// The Ruby runtime (BarefootJS::Context + BarefootJS::Backend::Erb) lives
// entirely under this package's `lib/` — no separate core package to add
// to the load path (unlike the Perl ports, which split a shared
// `@barefootjs/perl` core from the engine-specific backend).
const LIB_DIR = resolve(import.meta.dir, '../lib')

export class ErbNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ErbNotAvailableError'
  }
}

/**
 * Recover the bare component name from a compiler-emitted template file
 * path. `templatesPerComponent` adapters write each component to
 * `<dir>/<ComponentName><adapter.extension>` (ERB: `.erb`), and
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

/** Escape a string for a Ruby single-quoted literal: backslash first (so it
 *  doesn't double-escape the quote we add next), then the quote. Used only
 *  for the small set of values embedded directly in the generated
 *  `render.rb` script (paths, scope ids, template names) — everything
 *  prop/data-shaped crosses the boundary as JSON instead. */
function rubyStringLiteral(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

let _rubyAvailable: boolean | null = null
async function isErbAvailable(): Promise<boolean> {
  if (_rubyAvailable !== null) return _rubyAvailable
  try {
    const proc = Bun.spawn(['ruby', '-e', 'require "erb"'], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    await proc.exited
    _rubyAvailable = proc.exitCode === 0
  } catch {
    _rubyAvailable = false
  }
  return _rubyAvailable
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

export async function renderErbComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentName: requestedName } = options

  // Compile child components first.
  //
  // A child SOURCE FILE may export more components than the parent actually
  // references (e.g. `../icon` exports ~30 icons + a generic `Icon`, but
  // `Checkbox` only imports `CheckIcon`). Some of those unreferenced
  // components legitimately can't lower to ERB. Throwing on those would
  // block a fixture that never renders them. So defer the per-file error
  // gate: collect every component's template + IR up front, then (after the
  // parent compile pins the reachable set) re-generate ONLY the reachable
  // children and throw if any of THOSE error. Mirrors the Go harness's
  // reachable-children emission (#checkbox).
  const childTemplates: Map<string, { template: string; ir: ComponentIR }> = new Map()
  if (components) {
    for (const [filename, childSource] of Object.entries(components)) {
      const childResult = compileFixtureJSX(childSource, filename, { adapter, outputIR: true })
      const childTemplateFiles = childResult.files.filter(f => f.type === 'markedTemplate')
      if (childTemplateFiles.length === 0) throw new Error(`No marked template for ${filename}`)
      const childIrFiles = childResult.files.filter(f => f.type === 'ir')
      if (childIrFiles.length === 0) throw new Error(`No IR output for ${filename}`)
      const childIrs = childIrFiles.map(f => JSON.parse(f.content) as ComponentIR)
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

  // Build temp directory.
  const tempDir = resolve(
    RENDER_TEMP_DIR,
    `erb-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // Write `.erb` files (parent + children), named by snake_case so
    // the adapter's `bf.render_child('<snake>', …)` calls + the
    // backend's `render_named('<snake>', …)` resolve from the dir.
    await Bun.write(resolve(tempDir, `${toSnakeCase(componentName)}.erb`), templateFile.content)
    for (const [childName, { template }] of childTemplates) {
      await Bun.write(resolve(tempDir, `${toSnakeCase(childName)}.erb`), template)
    }

    // Build the root props Hash and write it as JSON — the runtime's
    // value domain is JSON-shaped symbol-keyed Hashes throughout, so
    // `JSON.parse(..., symbolize_names: true)` on the Ruby side is the
    // whole marshalling story; no hand-built Ruby literals.
    const { obj: rootProps, needsSearchParams, userProps } = buildRubyProps(props, ir)
    await Bun.write(resolve(tempDir, 'props.json'), toRubyJson(rootProps))
    // Separate from `props.json`: the caller-facing subset only (no
    // scope_id / signal / memo bookkeeping) — what `bf._props(...)` below
    // feeds `props_attr`'s bf-p payload, matching what a production
    // Sinatra route handler passes, not this harness's internal vars hash.
    await Bun.write(resolve(tempDir, 'user_props.json'), toRubyJson(userProps))
    // The caller's props as the root's seed reads them (every key: a prop
    // may itself be named with a leading `__`), and the root's statically
    // derived ssrDefaults, VERBATIM — the production seed
    // (`BarefootJS::Context.derive_vars_from_defaults`) runs over both in
    // the render script below.
    await writeRootSeedInputs(tempDir, props, ir)

    // Honour `__instanceId` from props for the root scope id so
    // shared-component fixtures (which pin `<ComponentName>_test`) match
    // cross-adapter; default to 'test' otherwise.
    const rootScopeIdRaw = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
    const rootScopeId = rubyStringLiteral(rootScopeIdRaw)

    // Static ssrDefaults per child, written VERBATIM — `propName` /
    // `isRestProps` / `value` intact, exactly the shape the production
    // build manifest embeds — and written as one JSON file keyed by
    // snake_case template name. `buildChildRenderersRuby` below feeds this
    // straight into `BarefootJS::Context.derive_vars_from_defaults`, the
    // same call `register_components_from_manifest` makes in the published
    // gem (#2158). A prior version of this harness simplified each entry
    // to its bare `value` and did `defaults.merge(child_props)` directly —
    // that sidestepped `derive_vars_from_defaults`'s `propName` lookup
    // entirely, which is exactly why the #2157 String-vs-symbol `propName`
    // bug (children rendering empty) was invisible to this whole
    // conformance corpus.
    const childDefaults: Record<string, Record<string, SsrDefault>> = {}
    for (const [childName, { ir: childIR }] of childTemplates) {
      childDefaults[toSnakeCase(childName)] = extractSsrDefaults(childIR.metadata) ?? {}
    }
    if (childTemplates.size > 0) {
      await Bun.write(resolve(tempDir, 'child_defaults.json'), JSON.stringify(childDefaults))
    }

    const childRenderers = buildChildRenderersRuby(childTemplates)

    const renderScript = `#!/usr/bin/env ruby
# frozen_string_literal: true

require 'barefoot_js'
require 'barefoot_js/backend/erb'
require 'json'

# Single ERB backend over the temp template dir.
backend = BarefootJS::Backend::Erb.new(path: ${rubyStringLiteral(tempDir)})
bf = BarefootJS::Context.new(backend)
# Honour an explicit __instanceId so shared-component fixtures match the
# scope ids Hono / Go emit; default to 'test'.
bf._scope_id(${rootScopeId})

${rootSeedRuby(ir.metadata.restPropsName)}# Mirrors production's \`props_attr\` contract (see barefoot_js.rb and
# props_attr_test.rb): the caller is expected to seed \`_props\` before
# rendering the root component, so this harness must call it explicitly.
#
# \`user_props.json\` — NOT \`props\` above — is what \`_props\` gets: \`props\`
# is this harness's internal vars hash (scope_id, signal/memo seed
# values), which a real Sinatra route handler never has and never passes.
# Production's bf-p carries neither scope_id nor signal state, only the
# caller-facing props.
bf._props(bf_read_json('user_props.json'))
${needsSearchParams ? "# (#1922) Request-scoped searchParams() env signal: bind the reserved\n# `search_params` vars key to an empty-query reader. Only when the\n# component imports `searchParams`.\nprops[:search_params] = bf.search_params('')\n" : ''}
${childRenderers}
html = backend.render_named(${rubyStringLiteral(toSnakeCase(componentName))}, bf, props)
print html
# Mirrors where an app's own layout places \`<%= bf.portals %>\` near
# </body> — after the component's own output (#3119). Collected but
# never emitted otherwise, since this harness renders no layout at all.
print bf.portals
`
    await Bun.write(resolve(tempDir, 'render.rb'), renderScript)

    if (!await isErbAvailable()) {
      throw new ErbNotAvailableError('ruby with erb not found — skipping ERB rendering')
    }

    const proc = Bun.spawn(['ruby', '-I', LIB_DIR, 'render.rb'], {
      cwd: tempDir,
      stdout: 'pipe',
      stderr: 'pipe',
    })

    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])

    const exitCode = await proc.exited
    if (exitCode !== 0) {
      throw new Error(`ruby render failed (exit ${exitCode}):\n${stderr}`)
    }

    return stdout
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

/** The two inputs of {@link rootSeedRuby}'s seed, written next to the script. */
async function writeRootSeedInputs(tempDir: string, props: Record<string, unknown> | undefined, ir: ComponentIR): Promise<void> {
  await Bun.write(resolve(tempDir, 'seed_props.json'), toRubyJson(props ?? {}))
  await Bun.write(resolve(tempDir, 'root_defaults.json'), JSON.stringify(extractSsrDefaults(ir.metadata) ?? {}))
}

/**
 * The render script's root vars: `props.json` merged with the production
 * seed over the caller's props (`seed_props.json`) and the root's
 * ssrDefaults (`root_defaults.json`). The rest bag is routed into
 * `props.json` already, so the seed's rest entry is dropped.
 */
function rootSeedRuby(restPropsName: string | null | undefined): string {
  const restDelete = restPropsName ? `# The rest bag is routed into \`props\` already.\nroot_seed.delete(${rubySymbolLiteral(restPropsName)})\n` : ''
  return `# A fixture's \`undefined\` crosses the JSON boundary as
# \`{"__bf_special": "undefined"}\` and is the runtime's \`UNDEF\` here; a
# fixture's \`null\` is \`nil\`, and \`NaN\` / \`Infinity\` / \`-Infinity\` cross
# as \`{"__bf_special": "NaN"}\` (...) and are Ruby's non-finite Floats.
# (Harness-only: the runtime never walks decoded data.)
BF_SPECIAL_NUMBERS = { 'NaN' => Float::NAN, 'Infinity' => Float::INFINITY, '-Infinity' => -Float::INFINITY }.freeze
def bf_decode(value)
  return BarefootJS::UNDEF if value == { __bf_special: 'undefined' }
  if value.is_a?(Hash) && value.size == 1 && BF_SPECIAL_NUMBERS.key?(value[:__bf_special])
    return BF_SPECIAL_NUMBERS[value[:__bf_special]]
  end
  return value.map { |v| bf_decode(v) } if value.is_a?(Array)
  return value.transform_values { |v| bf_decode(v) } if value.is_a?(Hash)

  value
end

def bf_read_json(name)
  bf_decode(JSON.parse(File.read(File.join(__dir__, name), encoding: 'UTF-8'), symbolize_names: true))
end

props = bf_read_json('props.json')
# Every declared prop, signal and memo is seeded by the production
# \`derive_vars_from_defaults\` over the caller's props: an omitted prop is
# left out of them, never null-filled, so the seed decides
# (spec/js-undefined-value.md, "Shared: the seed and the default") — its
# default when it has one, \`UNDEF\` otherwise; an explicit \`null\` stays nil.
root_defaults = JSON.parse(File.read(File.join(__dir__, 'root_defaults.json'), encoding: 'UTF-8'), symbolize_names: true)
root_seed = BarefootJS::Context.derive_vars_from_defaults(root_defaults, bf_read_json('seed_props.json'))
${restDelete}props = props.merge(root_seed)
`
}

/**
 * Component names a component IR imports from sibling source files — i.e.
 * non-type imports from relative (`./` / `../`) specifiers. Used to compute the
 * transitive set of child components a fixture actually references (#checkbox).
 * Mirrors the Go harness helper of the same name.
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
 * Build Ruby code that registers one child-component renderer per child
 * template via the production `BarefootJS::Context#register_child_renderer`.
 *
 * The closure mirrors the manifest-driven path in `barefoot_js.rb`: it
 * derives the child scope id from `<parentScope>_<slotId>` (the parent's
 * `bf.render_child('<name>', { …, _bf_slot: '<slotId>' })` passes
 * `_bf_slot`), seeds signal / memo / prop defaults from the child IR's
 * `ssrDefaults` (loaded once from `child_defaults.json`) THROUGH THE SAME
 * `BarefootJS::Context.derive_vars_from_defaults` call
 * `register_components_from_manifest` makes (lib/barefoot_js.rb ~lines
 * 283-292) — not a harness-local re-derivation — so the propName /
 * isRestProps resolution the published gem actually runs is exactly what
 * this harness exercises (#2158; this is the fix for the #2157 class of
 * bug, where a harness-local `defaults.merge(child_props)` shortcut never
 * touched that code path and so never caught the String-vs-symbol
 * `propName` mismatch). Caller props still win over static defaults —
 * that's `derive_vars_from_defaults`'s own contract — shares the parent's
 * script list, and renders the child `.erb` through the same backend.
 * Loop children (no `_bf_slot`) fall back to `<ComponentName>_<rand>`
 * like the Perl harnesses.
 */
function buildChildRenderersRuby(
  childTemplates: Map<string, { template: string; ir: ComponentIR }>,
): string {
  if (childTemplates.size === 0) return ''

  const lines: string[] = []
  lines.push(`child_defaults = JSON.parse(File.read(File.join(__dir__, 'child_defaults.json'), encoding: 'UTF-8'), symbolize_names: true)`)
  lines.push(``)
  lines.push(`# Register child component renderers`)

  for (const [componentName, { ir: childIR }] of childTemplates) {
    const snakeName = toSnakeCase(componentName)
    const restPropsName = childIR.metadata.restPropsName

    lines.push(`defaults_${snakeName} = child_defaults[${rubySymbolLiteral(snakeName)}] || {}`)
    lines.push(`bf.register_child_renderer(${rubyStringLiteral(snakeName)}, lambda do |child_props, caller_bf|`)
    // `caller_bf` is the instance whose template invoked render_child
    // (#1897) — nested children chain their scope/slot identity off it.
    lines.push(`  host_scope = caller_bf ? caller_bf._scope_id : bf._scope_id`)
    if (restPropsName) {
      const restSym = rubySymbolLiteral(restPropsName)
      // A child that destructures a rest bag references `v[:<rest>]` in its
      // template; seed it with an empty Hash when the caller didn't pass
      // one so a symbol-key lookup on a missing key still resolves (to nil,
      // via Hash#[]) rather than a partially-shaped bag.
      lines.push(`  child_props[${restSym}] ||= {}`)
      // (#1897) Route non-param props into the rest bag, mirroring the
      // production runtime's `derive_vars_from_defaults` isRestProps
      // branch and JSX rest semantics: a caller prop the child didn't
      // destructure belongs in the bag, not as a top-level vars key the
      // template never reads.
      // Caller-facing keys — `child_props` (below) is keyed by whatever the
      // CALLING template passed (the JSX attribute name), so the keep-set
      // must match that spelling, not an aliased child's local binding
      // (#2524).
      const paramNames = (childIR.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name)
      const keep = [...new Set([...paramNames, restPropsName, 'children', 'key', '_bf_slot'])]
      const keepList = keep.map(rubySymbolLiteral).join(', ')
      lines.push(`  keep = [${keepList}]`)
      lines.push(`  child_props.keys.each do |k|`)
      lines.push(`    next if keep.include?(k)`)
      lines.push(`    child_props[${restSym}][k] = child_props.delete(k)`)
      lines.push(`  end`)
    }
    lines.push(`  slot_id = child_props.delete(:_bf_slot)`)
    lines.push(`  child_bf = BarefootJS::Context.new(backend)`)
    // JSX `key` (reserved prop) → data-key on the child scope root, for keyed
    // loop reconciliation parity with Hono.
    lines.push(`  data_key = child_props.delete(:key)`)
    lines.push(`  child_bf._data_key(data_key) unless data_key.nil?`)
    // A loop child (no slot) gets a fresh `<ComponentName>_<rand>` id per
    // iteration — the PascalCase name is what `normalizeHTML` canonicalises to
    // `<ComponentName>_*`; a slotted child derives from the parent scope.
    lines.push(`  child_bf._scope_id(slot_id ? "#{host_scope}_#{slot_id}" : "${componentName}_#{rand.to_s[2, 6]}")`)
    lines.push(`  child_bf._is_child(true)`)
    lines.push(`  if slot_id`)
    lines.push(`    child_bf._bf_parent(host_scope)`)
    lines.push(`    child_bf._bf_mount(slot_id)`)
    lines.push(`  end`)
    // (#1897) A child template may itself call `bf.render_child(...)`
    // (AccordionTrigger renders ChevronDownIcon) — inside that template
    // `bf` is THIS fresh child instance, whose renderer registry starts
    // empty, so the nested call would silently render ''. Share the
    // parent's registry so nested child renders resolve.
    lines.push(`  child_bf._child_renderers(bf._child_renderers)`)
    lines.push(`  child_bf._scripts(bf._scripts)`)
    lines.push(`  child_bf._script_seen(bf._script_seen)`)
    // Shares the root's `_portal_elements` array object (#3119) — same
    // reference-propagation the production `register_components_from_
    // manifest` closure and the hand-rolled Rails/Sinatra example
    // `render_component` helpers now do (see `barefoot_js.rb`'s
    // `register_portal_element` docstring): an `ssrPortalOwnerScope`-
    // flagged element nested inside a child template (e.g.
    // DialogContent inside Dialog) must reach the SAME collector this
    // harness reads back via `bf.portals` below.
    lines.push(`  child_bf._portal_elements(bf._portal_elements)`)
    // Seed template vars through the production sequence — the exact
    // call `register_components_from_manifest` makes in the published gem
    // (lib/barefoot_js.rb ~lines 283-292) — instead of a harness-local
    // `defaults.merge(child_props)` shortcut. `derive_vars_from_defaults`
    // resolves each entry's `propName` (symbolized) against the live
    // `child_props`, falling back to the static `value`; `isRestProps`
    // entries pass the rest bag through. Caller props still win overall
    // via the final `merge`.
    lines.push(`  extra = BarefootJS::Context.derive_vars_from_defaults(defaults_${snakeName}, child_props)`)
    lines.push(`  vars = child_props.merge(extra)`)
    lines.push(`  rendered = backend.render_named(${rubyStringLiteral(snakeName)}, child_bf, vars)`)
    lines.push(`  rendered.chomp`)
    lines.push(`end)`)
    lines.push(``)
  }

  return lines.join('\n') + '\n'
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
 * JSON for the render script, with a fixture's `undefined` (a present key
 * holding it, or an array element) written as `{"__bf_special":
 * "undefined"}`, which the script decodes to the runtime's `UNDEF`. Plain
 * `JSON.stringify` would drop the key, which is an absent prop, not a
 * present `undefined` one. A non-finite number goes as `{"__bf_special":
 * "NaN" | "Infinity" | "-Infinity"}` and is decoded to Ruby's `Float::NAN` /
 * `±Float::INFINITY`; plain `JSON.stringify` writes it as `null`.
 */
function toRubyJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v === undefined) return { __bf_special: 'undefined' }
    if (typeof v === 'number' && !Number.isFinite(v)) return { __bf_special: String(v) }
    return v
  })
}

/**
 * Build the root props object (later JSON-serialised) + whether the
 * component imports `searchParams`, PLUS `userProps` — the exact raw
 * fixture props (no defaults, no signal/memo seeding), mirroring
 * production's route-handler call `bf._props(props)` verbatim. `obj` holds
 * the vars the render script binds ahead of the root's seed (the rest bag,
 * the caller's undeclared props and `scope_id`); every declared prop,
 * signal and memo comes from the production seed
 * (`BarefootJS::Context.derive_vars_from_defaults`, run in the script), so
 * an omitted declared prop is never null-filled here. `userProps` is for
 * `bf._props(...)` (bf-p hydration payload) only — these must NOT be the
 * same object, and `userProps` must NOT be derived from `obj`:
 * production's own bf-p carries only what the caller actually passed in,
 * unmodified.
 */
function buildRubyProps(
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): { obj: Record<string, unknown>; needsSearchParams: boolean; userProps: Record<string, unknown> } {
  const obj: Record<string, unknown> = {}

  const explicitScope = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
  obj.scope_id = explicitScope

  // Route undeclared props into the rest bag (`spread_attrs(v[:<rest>])`).
  const restPropsName = ir.metadata.restPropsName
  // Caller-facing keys, per prop — an aliased destructured prop's DECLARED
  // set for rest-bag routing purposes must match what the caller actually
  // sent (`n`), not the local binding (`count`), or the caller's own prop
  // silently gets swept into the rest bag as an undeclared extra (#2524).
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
    obj[restPropsName] = Object.fromEntries(restBagEntries)
  }

  // User props. Skip a key that's already a declared param's LOCAL template
  // var name — the seed resolves that var (through `propName`, for an
  // aliased prop); the raw `props[key]` here would otherwise clobber it with
  // an UNRELATED value whenever a caller also passes a same-spelled-as-local-
  // name prop that isn't this param's actual `propName` (#2524 — surfaced by
  // the aliased-destructured-prop generated data points, which pass both `n`
  // (the real propName) and an incidental `count` key).
  const localParamNames = new Set(ir.metadata.propsParams.map(p => p.name))
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      if (routedKeys.has(key)) continue
      if (localParamNames.has(key)) continue
      obj[key] = value
    }
  }

  // `bf._props(...)` payload (bf-p hydration): mirrors production's
  // route-handler call `bf._props(props)` verbatim — the caller's raw
  // props dict, unmodified. No default-filling, no signal/memo seeding,
  // no rest-bag nesting: a real Sinatra/Rack handler never rearranges
  // the dict it received before handing it to `_props`. Excludes
  // internal harness-only keys (`__instanceId` etc.), which are never a
  // real caller-facing prop.
  const userProps: Record<string, unknown> = {}
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      userProps[key] = value
    }
  }

  const needsSearchParams = importsSearchParams(ir.metadata)

  return { obj, needsSearchParams, userProps }
}

/**
 * Island conformance renderer: lays `options.project` out as a built app
 * (templates + `manifest.json`), then calls `bf.island(componentName, props)`
 * once per call through an ERB backend reading that directory, and returns
 * each call's HTML.
 */
export async function renderErbIslands(options: RenderIslandsOptions): Promise<string[]> {
  if (!(await isErbAvailable())) {
    throw new ErbNotAvailableError('ruby with erb not found — skipping ERB rendering')
  }
  const tempDir = resolve(RENDER_TEMP_DIR, `erb-island-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    for (const [relPath, content] of Object.entries(options.project.templates)) {
      await Bun.write(resolve(tempDir, relPath), content)
    }
    await Bun.write(resolve(tempDir, 'manifest.json'), JSON.stringify(options.project.manifest))
    await Bun.write(resolve(tempDir, 'calls.json'), JSON.stringify(options.calls))
    await Bun.write(
      resolve(tempDir, 'host.rb'),
      `require 'barefoot_js'
require 'barefoot_js/backend/erb'
require 'json'

dir = ${rubyStringLiteral(tempDir)}
manifest = JSON.parse(File.read(File.join(dir, 'manifest.json')))
# Props are symbol-keyed all the way down, as the ERB runtime expects
# (the same symbolize_names: true the component renderer above uses).
calls = JSON.parse(File.read(File.join(dir, 'calls.json')), symbolize_names: true)
bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir), manifest: manifest)
$stdout.write(JSON.generate(calls.map { |props| bf.island(${rubyStringLiteral(options.componentName)}, props).to_s }))
`,
    )
    const proc = Bun.spawn(['ruby', '-I', LIB_DIR, 'host.rb'], { cwd: tempDir, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
    if ((await proc.exited) !== 0) throw new Error(`ruby island render failed:\n${stderr}`)
    return JSON.parse(stdout) as string[]
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
