/**
 * Blade template test renderer
 *
 * Compiles JSX source with `BladeAdapter` and renders the resulting `.blade.php`
 * templates to HTML via `php` + `illuminate/view` (standalone) driven through the PHP runtime:
 * `Barefoot\BarefootJS` (engine-agnostic, `packages/adapter-php/src/`) +
 * `Barefoot\BladeBackend` (`packages/adapter-blade/php/src/`), wired together
 * via the `barefootjs/runtime` path-repo dependency declared in
 * `packages/adapter-blade/php/composer.json`. Used by the adapter-tests
 * conformance runner (`runAdapterConformanceTests`).
 *
 * Near-mechanical port of the sibling Jinja harness
 * (`packages/adapter-jinja/src/test-render.ts`) — same `RenderOptions`
 * contract, same prop / signal / memo seeding order, same multi-component
 * child-renderer registration via the production `register_child_renderer`
 * path (so a child's `bf-s` scope id derives from `<parentScope>_<slotId>`
 * exactly as a real `bf build` page would). Two things differ from the
 * Jinja port:
 *
 *  1. Target language: the generated render script is PHP, not Python, and
 *     its runtime is invoked via `Barefoot\`-namespaced classes / snake_case
 *     methods (see `packages/adapter-php/src/` for the runtime,
 *     `packages/adapter-blade/php/src/` for the Blade backend).
 *  2. Prop transport: request-scoped caller PROPS (everything the harness's
 *     `RenderOptions.props` supplies, plus statically-resolved defaults/
 *     signal/memo seeds derived from them) are written to a `props.json`
 *     file and loaded via `json_decode(...)` (NO assoc — the canonical
 *     "JSON objects = stdClass, JSON arrays = PHP lists" convention), rather
 *     than serialised as inline Python source the way the Jinja port's
 *     `buildPythonProps`/`toPyLiteral` do. Two kinds of values genuinely
 *     can't round-trip through JSON and are instead emitted as literal PHP
 *     statements appended after the `json_decode` call: non-finite numbers
 *     (`NAN`/`INF`/`-INF` — signal-init values only; JSON has no way to
 *     represent them) and the `searchParams` binding (a `Barefoot\SearchParams`
 *     *object instance*, not a JSON value). Compile-time-derived STATIC data
 *     (a child template's `ssrDefaults`) stays literal PHP source (mirrors
 *     the Jinja port's `ssrDefaultsToPy`) since it never came from the
 *     caller's `props` and needs no JSON round-trip.
 */

import { extractSsrDefaults, importsSearchParams } from '@barefootjs/jsx'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import type { ComponentIR, SsrDefault } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
// The bundled PHP runtime (`Barefoot\BarefootJS` + `Barefoot\BladeBackend`)
// lives alongside this package (mirrors adapter-jinja bundling `python/` /
// adapter-go-template bundling `runtime/` in-tree). The render script
// `require`s this directory's Composer autoloader so `Barefoot\...` classes
// resolve.
const PHP_DIR = resolve(import.meta.dir, '../php')

export class BladeNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BladeNotAvailableError'
  }
}

/**
 * Recover the bare component name from a compiler-emitted template file
 * path. `templatesPerComponent` adapters write each component to
 * `<dir>/<ComponentName><adapter.extension>` (Blade: `.blade.php`), and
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

let _bladeAvailable: boolean | null = null

/**
 * Memoized availability probe: `php` on PATH, the adapter's own Composer
 * vendor dir installed, and `Illuminate\View\Factory` (illuminate/view's
 * entry-point contract) resolvable from it. Uses `Bun.spawnSync` (not the
 * async `Bun.spawn` the actual render uses) per the design doc — a cheap
 * synchronous check run once per process.
 */
function isBladeAvailable(): boolean {
  if (_bladeAvailable !== null) return _bladeAvailable
  try {
    const autoloadPath = resolve(PHP_DIR, 'vendor/autoload.php')
    const probe = `require ${phpStr(autoloadPath)}; exit(class_exists('\\Illuminate\\View\\Factory') ? 0 : 1);`
    const proc = Bun.spawnSync(['php', '-r', probe], {
      stdout: 'ignore',
      stderr: 'ignore',
    })
    _bladeAvailable = proc.exitCode === 0
  } catch {
    _bladeAvailable = false
  }
  return _bladeAvailable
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

export async function renderBladeComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentName: requestedName } = options

  // Compile child components first.
  //
  // A child SOURCE FILE may export more components than the parent actually
  // references (e.g. `../icon` exports ~30 icons + a generic `Icon`, but
  // `Checkbox` only imports `CheckIcon`). Some of those unreferenced
  // components legitimately can't lower to Blade — the generic `Icon` spreads
  // `{...props}` onto CHILD components (`<GitHubIcon {...props}/>`), which has
  // no Blade hash-splat form (Blade hash literals can't splat a runtime dict
  // into named entries at a call site). Throwing on those would block a
  // fixture that never renders them. So defer the per-file error gate: collect
  // every component's template + IR up front, then (after the parent compile
  // pins the reachable set) re-generate ONLY the reachable children and throw
  // if any of THOSE error. Mirrors the Jinja harness's reachable-children
  // emission (#checkbox).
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
    `blade-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // Write `.blade.php` files (parent + children), named by snake_case so
    // the adapter's `bf.render_child('<snake>', …)` calls + the backend's
    // `render_named('<snake>', …)` resolve from the dir.
    await Bun.write(resolve(tempDir, `${toSnakeCase(componentName)}.blade.php`), templateFile.content)
    for (const [childName, { template }] of childTemplates) {
      await Bun.write(resolve(tempDir, `${toSnakeCase(childName)}.blade.php`), template)
    }

    // Honour `__instanceId` from props for the root scope id so
    // shared-component fixtures (which pin `<ComponentName>_test`) match
    // cross-adapter; default to 'test' otherwise.
    const rootScopeIdRaw = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'

    // Build the JSON-transportable props payload + any literal PHP
    // assignments for values JSON can't carry (non-finite numbers, the
    // `searchParams` object binding).
    const { data: propsData, literalAssignments, userProps } = buildBladeProps(props, ir)
    await Bun.write(resolve(tempDir, 'props.json'), toPhpJson(propsData))
    // Separate from `props.json`: the caller-facing subset only (no
    // scope_id / signal / memo bookkeeping) — what `$bf->_props(...)` below
    // feeds `props_attr`'s bf-p payload, matching what a production
    // Blade/Laravel route handler passes, not this harness's internal
    // vars array.
    await Bun.write(resolve(tempDir, 'user_props.json'), toPhpJson(userProps))
    // The caller's props as the root's seed reads them: every key, as given
    // (a fixture's `undefined` is the runtime's `Undefined`, its `null`
    // PHP's `null`). The production seed (`deriveStashFromDefaults`) runs
    // over them and the root's ssrDefaults in the render script below.
    await writeSeedProps(tempDir, props)

    // Build child-renderer registration PHP.
    const childRenderers = buildChildRenderersPhp(childTemplates)

    const autoloadPath = resolve(PHP_DIR, 'vendor/autoload.php')

    const renderScript = `<?php
require ${phpStr(autoloadPath)};

// Single Blade backend over the temp template dir.
$backend = new \\Barefoot\\BladeBackend(['paths' => [${phpStr(tempDir)}]]);
$bf = new \\Barefoot\\BarefootJS(null, ['backend' => $backend]);
// Honour an explicit __instanceId so shared-component fixtures match the
// scope ids Hono / Go / Jinja emit; default to 'test'.
$bf->_scope_id(${phpStr(rootScopeIdRaw)});
// (#3119) Seed a REAL shared collector, mirroring the production
// \`new_script_collector\` (integrations/blade/index.php): \`_portal_elements\`'s
// default-builder (BarefootJS::__call) hands back a plain PHP array on
// first access, which is a copy-on-write VALUE, not a reference -- passed
// down through \`buildChildRenderersPhp\`'s \`$child_bf->_portal_elements($bf->_portal_elements())\`
// unseeded, a nested child's own \`register_portal_element\` call would
// mutate only ITS OWN local copy, invisible when \`$bf->portals()\` is read
// below. An \`ArrayObject\` is a real object handle, so every level shares
// the SAME collector, exactly like scripts/preloads do in production.
$bf->_portal_elements(new \\ArrayObject());

${rootSeedPhp(ir)}
// Mirrors production's \`props_attr\` contract (BarefootJS.php's \`_props\`
// accessor; integrations/blade/index.php calls \`$bf->_props($props)\`): the
// caller is expected to seed it before rendering the root component, so
// this harness must call it explicitly.
//
// \`user_props.json\` — NOT \`$vars\` above — is what \`_props\` gets: \`$vars\`
// is this harness's internal vars array (scope_id, signal/memo seed
// values), which a real route handler never has and never passes.
// Production's bf-p carries neither scope_id nor signal state, only the
// caller-facing props. Decoded WITHOUT assoc (same as \`$vars\`) so a
// nested \`{}\` stays a stdClass and re-encodes as \`{}\`, not \`[]\`.
$bf->_props(bf_read_json('user_props.json'));
${literalAssignments.join('\n')}

${childRenderers}
$html = $backend->render_named(${phpStr(toSnakeCase(componentName))}, $bf, $vars);
echo $html;
// Outlet: mirrors an app's own layout placing \`{{ $bf->portals() }}\` near
// \`</body>\`, right after the component root (#3119) -- the collected
// \`ref\`-callback SSR-portal elements are otherwise collected but never
// emitted anywhere, since this harness renders no layout at all. Matches
// the Hono reference's \`<BfPortals />\` placement (immediately after the
// component subtree) that the shared \`__snapshots__/*.html\` fixtures
// encode.
echo $bf->portals();
`
    await Bun.write(resolve(tempDir, 'render.php'), renderScript)

    if (!isBladeAvailable()) {
      throw new BladeNotAvailableError(
        'php with illuminate/view not found (run: composer install --working-dir packages/adapter-blade/php) — skipping Blade rendering',
      )
    }

    const proc = Bun.spawn(['php', 'render.php'], {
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
      throw new Error(`php render failed (exit ${exitCode}):\n${stderr}`)
    }

    return stdout
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * Component names a component IR imports from sibling source files — i.e.
 * non-type imports from relative (`./` / `../`) specifiers. Used to compute the
 * transitive set of child components a fixture actually references (#checkbox).
 * Mirrors the Go / Jinja / Xslate harness helper of the same name.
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
 * Build PHP code that registers one child-component renderer per child
 * template via the production `BarefootJS::register_child_renderer`.
 *
 * The closure mirrors the manifest-driven path in the PHP runtime (ports
 * `runtime.py`'s `register_components_from_manifest`'s `make_renderer`,
 * see the Jinja harness's `buildChildRenderers` docstring for the full
 * rationale): it derives the child scope id from `<parentScope>_<slotId>`
 * (the parent's `bf.render_child('<name>', {…, '_bf_slot': '<slotId>'})`
 * passes `_bf_slot`), seeds signal / memo / prop defaults from the child
 * IR's `ssrDefaults`, shares the parent's script list, and renders the
 * child `.blade.php` through the same backend. Loop children (no `_bf_slot`)
 * fall back to `<ComponentName>_<random>` like the Jinja/Xslate harnesses.
 *
 * Unlike the Jinja port's Python closures, this does NOT need a
 * `_make_child_renderer_<name>()` factory-function wrapper: PHP's
 * `function (...) use ($x)` captures `$x` BY VALUE at the point the closure
 * literal is evaluated (unless written `use (&$x)`), so there is no
 * Python-style late-binding-loop-closure hazard to guard against — each
 * `register_child_renderer` call's closure gets its own `$_defaults`
 * (computed as a literal PHP expression evaluated fresh, per closure) and
 * captures only `$backend` / `$bf` (deliberately BY VALUE — this test
 * harness never reassigns those top-level bindings after the closures are
 * defined, so a value capture is equivalent to and simpler than a reference
 * capture here).
 *
 * `child_props` arrives from the compiled `.blade.php` template's own PHP
 * array literal at the `$bf->render_child(...)` call site — a genuine PHP
 * array from the start (no separate "hash" runtime type to normalize away,
 * unlike Twig), so the renderer closure receives a fresh, mutation-safe PHP
 * array per call. Every key is ALREADY keyword-mangled: `$bf->render_child`
 * (the runtime method the compiled parent template calls) mangles every
 * prop key via `blade_ident` before invoking the registered renderer
 * (mirrors the Jinja/Python runtime's `render_child` contract) — so the
 * rest-bag routing below and the `_bf_slot` / `key` / `children` pops all
 * compare against ALREADY-mangled key spellings; the `keep` set mangles the
 * child's declared param (CALLER-facing, `sourceName ?? name`) names to
 * match.
 *
 * Template vars seed through the production
 * `\Barefoot\BarefootJS::deriveStashFromDefaults` (the same static method
 * `register_components_from_manifest` calls) rather than a flat
 * `array_merge($_defaults, $child_props)`: the flat merge never resolves an
 * aliased destructured prop's CALLER-facing key (`n`) onto its local
 * template var (`count`) — `$_defaults` carries the FULL `{value, propName?,
 * isRestProps?}` shape (not flattened to bare values) so the propName
 * resolution has something to read (#2524 SSR half).
 */
function buildChildRenderersPhp(
  childTemplates: Map<string, { template: string; ir: ComponentIR }>,
): string {
  if (childTemplates.size === 0) return ''

  const lines: string[] = []
  lines.push(`// Register child component renderers`)

  for (const [componentName, { ir: childIR }] of childTemplates) {
    const snakeName = toSnakeCase(componentName)
    // Statically-derived ssrDefaults the child template's vars seed from,
    // serialised VERBATIM (propName / isRestProps intact) — resolved
    // per-call against the REAL child props by `deriveStashFromDefaults`
    // below, not flattened here.
    const ssrDefaults = extractSsrDefaults(childIR.metadata) ?? {}
    const defaultsPhp = ssrDefaultsToPhp(ssrDefaults)
    const restPropsName = childIR.metadata.restPropsName
    const paramNames = (childIR.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name)

    lines.push(
      `$bf->register_child_renderer(${phpStr(snakeName)}, function ($child_props, $caller_bf = null) use ($backend, $bf) {`,
    )
    lines.push(`    $_defaults = ${defaultsPhp};`)
    // `caller_bf` is the instance whose template invoked render_child
    // (#1897) — nested children chain their scope/slot identity off it.
    lines.push(`    $host_scope = $caller_bf !== null ? $caller_bf->_scope_id() : $bf->_scope_id();`)
    if (restPropsName) {
      // A child that destructures a rest bag references it in its template;
      // seed it with an empty array when the caller didn't pass one so the
      // Blade var lookup doesn't fault. Route non-param props into the rest
      // bag, mirroring the production runtime's `_derive_stash_from_defaults`
      // isRestProps branch and JSX rest semantics: a caller prop the child
      // didn't destructure belongs in the bag, not as a top-level stash var
      // the template never reads. A plain PHP assoc array (not stdClass) is
      // used for the rest bag — the "canonical value convention" documents
      // assoc arrays as an accepted "object" shape for runtime helpers
      // (`spread_attrs`, the Evaluator) alongside stdClass.
      const restKeyPhp = phpStr(restPropsName)
      const keepNames = [...new Set([...paramNames, restPropsName, 'children', 'key', '_bf_slot'])]
      const keepNamesPhp = `[${keepNames.map(phpStr).join(', ')}]`
      lines.push(`    $_rest_key = \\Barefoot\\blade_ident(${restKeyPhp});`)
      lines.push(`    if (!array_key_exists($_rest_key, $child_props)) { $child_props[$_rest_key] = []; }`)
      lines.push(`    $_keep = array_map(fn($k) => \\Barefoot\\blade_ident($k), ${keepNamesPhp});`)
      lines.push(`    foreach (array_keys($child_props) as $_k) {`)
      lines.push(`        if (!in_array($_k, $_keep, true)) {`)
      lines.push(`            $child_props[$_rest_key][$_k] = $child_props[$_k];`)
      lines.push(`            unset($child_props[$_k]);`)
      lines.push(`        }`)
      lines.push(`    }`)
    }
    lines.push(`    $slot_id = $child_props['_bf_slot'] ?? null;`)
    lines.push(`    unset($child_props['_bf_slot']);`)
    lines.push(`    $child_bf = new \\Barefoot\\BarefootJS(null, ['backend' => $backend]);`)
    // JSX `key` (reserved prop) → data-key on the child scope root, for keyed
    // loop reconciliation parity with Hono.
    lines.push(`    $data_key = array_key_exists('key', $child_props) ? $child_props['key'] : null;`)
    lines.push(`    unset($child_props['key']);`)
    lines.push(`    if (!\\Barefoot\\Undefined::isNullish($data_key)) { $child_bf->_data_key($data_key); }`)
    // A loop child (no slot) gets a fresh `<ComponentName>_<rand>` id per
    // iteration — the PascalCase name is what `normalizeHTML` canonicalises
    // to `<ComponentName>_*`; a slotted child derives from the parent scope.
    lines.push(`    if ($slot_id) {`)
    lines.push(`        $child_bf->_scope_id($host_scope . '_' . $slot_id);`)
    lines.push(`    } else {`)
    lines.push(`        $child_bf->_scope_id(${phpStr(componentName)} . '_' . bin2hex(random_bytes(3)));`)
    lines.push(`    }`)
    lines.push(`    $child_bf->_is_child(true);`)
    lines.push(`    if ($slot_id) {`)
    lines.push(`        $child_bf->_bf_parent($host_scope);`)
    lines.push(`        $child_bf->_bf_mount($slot_id);`)
    lines.push(`    }`)
    // (#1897) A child template may itself call `bf.render_child(...)`
    // (AccordionTrigger renders ChevronDownIcon) — inside that template
    // `bf` is THIS fresh child instance, whose renderer registry starts
    // empty, so the nested call silently rendered ''. Share the parent's
    // registry so nested child renders resolve.
    lines.push(`    $child_bf->_child_renderers($bf->_child_renderers());`)
    lines.push(`    $child_bf->_scripts($bf->_scripts());`)
    lines.push(`    $child_bf->_script_seen($bf->_script_seen());`)
    // (#3119) Same reference-sharing reasoning as scripts above -- a
    // portal-owning element nested several "use client" boundaries deep
    // must reach the SAME collector the harness reads via `$bf->portals()`
    // after the top-level render below.
    lines.push(`    $child_bf->_portal_elements($bf->_portal_elements());`)
    // Seed template vars through the production `deriveStashFromDefaults` —
    // resolves each entry's `propName` against the REAL `$child_props`,
    // falling back to the static `value`; `isRestProps` entries pass the
    // already-routed rest bag through. Caller props still win overall via
    // the final merge (mirrors the ERB harness's `child_props.merge(extra)`).
    lines.push(`    $_extra = \\Barefoot\\BarefootJS::deriveStashFromDefaults($_defaults, $child_props, $backend);`)
    lines.push(`    $_vars = array_merge($child_props, $_extra);`)
    lines.push(`    $rendered = $backend->render_named(${phpStr(snakeName)}, $child_bf, $_vars);`)
    lines.push(`    if (is_string($rendered) && substr($rendered, -1) === "\\n") { $rendered = substr($rendered, 0, -1); }`)
    lines.push(`    return $rendered;`)
    lines.push(`});`)
    lines.push(``)
  }

  return lines.join('\n')
}

/**
 * Build the JSON-transportable props payload (`data`) plus any literal PHP
 * `$vars[...] = ...;` statements (`literalAssignments`) for values JSON
 * can't carry: non-finite numbers (only reachable via a signal's evaluated
 * initial value, or a caller-supplied numeric prop) and the `searchParams`
 * binding (a `Barefoot\SearchParams` object instance, not a JSON value).
 *
 * Mirrors the Jinja harness's `buildPythonProps`, except every ordinary
 * value stays a genuine JS value here (destined for `JSON.stringify`)
 * rather than being pre-rendered to Python source text — `render_named`
 * (the PHP backend) applies `blade_ident` key-mangling once, at render time,
 * exactly like the Jinja backend's `render_named` does for `jinja_ident`, so
 * this harness doesn't need to mangle keys itself either.
 */
function buildBladeProps(
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): { data: Record<string, unknown>; literalAssignments: string[]; userProps: Record<string, unknown> } {
  const data: Record<string, unknown> = {}
  const literalAssignments: string[] = []

  function setEntry(name: string, value: unknown): void {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      literalAssignments.push(`$vars[${phpStr(name)}] = ${phpNumberLiteral(value)};`)
      return
    }
    data[name] = value
  }

  const explicitScope = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
  setEntry('scope_id', explicitScope)

  // Every declared prop, signal and memo is seeded by the production
  // `\Barefoot\BarefootJS::deriveStashFromDefaults` over the caller's props,
  // in the render script (`rootSeedPhp`): an omitted prop is left out of
  // them, never null-filled, so the seed decides (spec/js-undefined-value.md,
  // "Shared: the seed and the default") — its default when it has one,
  // `Undefined` otherwise; an explicit `null` stays `null`.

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
    setEntry(restPropsName, Object.fromEntries(restBagEntries))
  }

  // User props. Skip a key that's already a declared param's LOCAL template
  // var name — the seed resolves that var (through `propName`, for an
  // aliased prop); re-`setEntry`-ing the raw
  // `props[key]` here would silently clobber it with an UNRELATED value
  // whenever a caller happens to also pass a same-spelled-as-local-name prop
  // that isn't this param's actual `propName` (#2524 — surfaced by the
  // aliased-destructured-prop generated data points, which pass both `n`
  // (the real propName) and an incidental `count` key).
  const localParamNames = new Set(ir.metadata.propsParams.map(p => p.name))
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      if (routedKeys.has(key)) continue
      if (localParamNames.has(key)) continue
      // `null` and `undefined` too: a present `undefined` prop is the
      // runtime's `Undefined` (`toPhpJson`), a `null` one PHP's `null`.
      if (typeof value !== 'function') setEntry(key, value)
    }
  }

  // Signals, memos and the #2813 alias entries the manifest seeds under
  // other names all come from the seed (`rootSeedPhp`).

  // (#1922) Request-scoped `searchParams()`: bind `searchParams` to an
  // empty-query reader (so the render script needn't build one from a real
  // request). The conformance harness issues no query string (the
  // production Flask/PHP integration builds this from the request's query),
  // so `.get(k)` resolves to `null` and the author's `?? default` renders.
  // Only when the component imports `searchParams`. A `SearchParams`
  // instance isn't a JSON value, so it's a literal PHP assignment, not a
  // `props.json` entry.
  if (importsSearchParams(ir.metadata)) {
    literalAssignments.push(`$vars['searchParams'] = new \\Barefoot\\SearchParams('');`)
  }

  // `$bf->_props(...)` payload (bf-p hydration): mirrors production's
  // route-handler call `$bf->_props($props)` verbatim — the caller's raw
  // props array, unmodified. No default-filling, no signal/memo seeding,
  // no rest-bag nesting: a real Blade/Laravel route handler never
  // rearranges the array it received before handing it to `_props`.
  // Excludes internal harness-only keys (`__instanceId` etc.), which are
  // never a real caller-facing prop.
  const userProps: Record<string, unknown> = {}
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      userProps[key] = value
    }
  }

  return { data, literalAssignments, userProps }
}


/** `seed_props.json`, the caller's props {@link rootSeedPhp}'s seed reads. */
async function writeSeedProps(tempDir: string, props: Record<string, unknown> | undefined): Promise<void> {
  await Bun.write(resolve(tempDir, 'seed_props.json'), toPhpJson(props ?? {}))
}

/**
 * JSON for the render script, with the values JSON cannot carry written as
 * `{"__bf_special": "<kind>"}`, which the script's `bf_decode` turns back
 * into PHP values: a fixture's `undefined` (a present key holding it, or an
 * array element) into the runtime's `\Barefoot\Undefined`, `NaN` /
 * `Infinity` / `-Infinity` into PHP's `NAN` / `INF` / `-INF`. Plain
 * `JSON.stringify` would drop the `undefined` key, which is an absent prop,
 * not a present `undefined` one, and write a non-finite number as `null`.
 * The `bf-p` payload is unchanged: the runtime's JSON encoder writes a
 * non-finite number as `null` and drops an `undefined` member, as
 * `JSON.stringify` does.
 */
function toPhpJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v === undefined) return { __bf_special: 'undefined' }
    if (typeof v === 'number' && !Number.isFinite(v)) return { __bf_special: String(v) }
    return v
  })
}

/**
 * The render script's root vars: `props.json` merged with the production
 * seed (`\Barefoot\BarefootJS::deriveStashFromDefaults`) over the caller's
 * props (`seed_props.json`) and the root's ssrDefaults, VERBATIM. The rest
 * bag is routed into `props.json` already, so the seed's rest entry is
 * dropped. Keys stay unmangled on both sides: `render_named` mangles the
 * merged vars once.
 */
function rootSeedPhp(ir: ComponentIR): string {
  const rest = ir.metadata.restPropsName
  return [
    `// A fixture's \`undefined\` crosses the JSON boundary as`,
    `// \`{"__bf_special": "undefined"}\` and is the runtime's \`Undefined\` here; a`,
    `// fixture's \`null\` is \`null\`, and \`NaN\` / \`Infinity\` / \`-Infinity\` cross`,
    `// as \`{"__bf_special": "NaN"}\` (...) and are PHP's \`NAN\` / \`INF\` / \`-INF\`.`,
    `// (Harness-only: the runtime never walks decoded data.) Decoded WITHOUT`,
    `// assoc, so a nested \`{}\` stays a stdClass.`,
    `function bf_decode($v)`,
    `{`,
    `    if ($v instanceof \\stdClass) {`,
    `        $members = get_object_vars($v);`,
    `        $special = count($members) === 1 ? ($members['__bf_special'] ?? null) : null;`,
    `        if ($special === 'undefined') {`,
    `            return \\Barefoot\\Undefined::value();`,
    `        }`,
    `        if ($special === 'NaN' || $special === 'Infinity' || $special === '-Infinity') {`,
    `            return $special === 'NaN' ? NAN : ($special === 'Infinity' ? INF : -INF);`,
    `        }`,
    `        $out = new \\stdClass();`,
    `        foreach ($members as $k => $x) {`,
    `            $out->{$k} = bf_decode($x);`,
    `        }`,
    `        return $out;`,
    `    }`,
    `    return is_array($v) ? array_map('bf_decode', $v) : $v;`,
    `}`,
    ``,
    `function bf_read_json(string $name)`,
    `{`,
    `    return bf_decode(json_decode(file_get_contents($name)));`,
    `}`,
    ``,
    `$vars = (array) bf_read_json('props.json');`,
    `// Every declared prop, signal and memo is seeded by the production`,
    `// \`deriveStashFromDefaults\` over the caller's props: an omitted prop is`,
    `// left out of them, never null-filled, so the seed decides — its default`,
    `// when it has one, \`Undefined\` otherwise; an explicit \`null\` stays null.`,
    `$root_seed = \\Barefoot\\BarefootJS::deriveStashFromDefaults(${ssrDefaultsToPhp(extractSsrDefaults(ir.metadata) ?? {})}, (array) bf_read_json('seed_props.json'));`,
    ...(rest ? [`unset($root_seed[${phpStr(rest)}]);`] : []),
    `$vars = array_merge($vars, $root_seed);`,
  ].join('\n')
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
 * PHP single-quoted string literal for arbitrary text. PHP single-quoted
 * strings support exactly two escapes (`\\` and `\'`) and pass everything
 * else through as raw bytes — since this file is written with `Bun.write`
 * (UTF-8), embedding non-ASCII text directly is safe and simpler than a
 * JSON-based escaper. Mirrors `escapeBladeSingleQuoted` /
 * `escapeKolonSingleQuoted`'s escaping rule.
 */
function phpStr(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

/** PHP numeric literal, with JS's NaN/±Infinity mapped to PHP's real constants. */
function phpNumberLiteral(n: number): string {
  if (Number.isNaN(n)) return 'NAN'
  if (n === Infinity) return 'INF'
  if (n === -Infinity) return '-INF'
  return String(n)
}

/**
 * Serialise a static (compiler-derived) value to PHP source. Used ONLY for
 * `ssrDefaults` (never for caller-supplied `props`, which route through
 * `props.json` — see `buildBladeProps`) since those values never need a JSON
 * round-trip. Follows the "canonical value convention": a JS array becomes a
 * PHP list (`[...]`); a JS object becomes a `stdClass` (`(object) [...]`,
 * PHP's only object-literal spelling) so it round-trips through the same
 * runtime "object vs list" distinction a `props.json`-sourced value would.
 */
function toPhpLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return phpStr(value)
  if (typeof value === 'number') return phpNumberLiteral(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    return `[${value.map(toPhpLiteral).join(', ')}]`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${phpStr(k)} => ${toPhpLiteral(v)}`)
      .join(', ')
    return `(object) [${entries}]`
  }
  return 'null'
}

/**
 * Serialise an ssrDefaults map to a PHP assoc-array literal (the `$_defaults`
 * var `deriveStashFromDefaults` resolves against the real `$child_props`).
 * This top-level container is the "vars bag" domain (like `$vars` elsewhere
 * in this file), not a JS VALUE flowing into a template — so, unlike a
 * nested object VALUE inside one of its entries, it stays a plain PHP array
 * rather than `(object) [...]`. Emits each entry VERBATIM — `value` /
 * `propName` / `isRestProps` intact, exactly the shape
 * `deriveStashFromDefaults` expects. Do NOT flatten to bare `value`s here:
 * that was the #2524 SSR-half bug — a flattened entry has nothing left for
 * the propName-aware resolution to read, so an aliased destructured prop's
 * caller-facing key is silently dropped.
 */
function ssrDefaultsToPhp(defaults: Record<string, SsrDefault>): string {
  const entries: string[] = []
  for (const [name, d] of Object.entries(defaults)) {
    entries.push(`${phpStr(name)} => ${ssrDefaultEntryToPhp(d)}`)
  }
  return `[${entries.join(', ')}]`
}

/** Serialise a single `SsrDefault` entry to a PHP assoc-array literal. */
function ssrDefaultEntryToPhp(d: SsrDefault): string {
  // A prop with no default has no `value`; the runtime reads it as nil.
  const parts: string[] = 'value' in d ? [`'value' => ${toPhpLiteral(d.value)}`] : []
  if (d.propName !== undefined) parts.push(`'propName' => ${phpStr(d.propName)}`)
  if (d.isRestProps) parts.push(`'isRestProps' => true`)
  return `[${parts.join(', ')}]`
}

/**
 * Island conformance renderer: lays `options.project` out as a built app
 * (templates + `manifest.json`), then calls `$bf->island(componentName, props)`
 * once per call through a Blade backend reading that directory, and returns
 * each call's HTML.
 */
export async function renderBladeIslands(options: RenderIslandsOptions): Promise<string[]> {
  if (!isBladeAvailable()) {
    throw new BladeNotAvailableError('php with Blade not found — skipping Blade rendering')
  }
  const tempDir = resolve(RENDER_TEMP_DIR, `blade-island-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    for (const [relPath, content] of Object.entries(options.project.templates)) {
      await Bun.write(resolve(tempDir, relPath), content)
    }
    await Bun.write(resolve(tempDir, 'manifest.json'), JSON.stringify(options.project.manifest))
    await Bun.write(resolve(tempDir, 'calls.json'), JSON.stringify(options.calls))
    await Bun.write(
      resolve(tempDir, 'host.php'),
      `<?php
require ${phpStr(resolve(PHP_DIR, 'vendor/autoload.php'))};

$dir = ${phpStr(tempDir)};
$manifest = json_decode(file_get_contents($dir . '/manifest.json'), true);
$calls = json_decode(file_get_contents($dir . '/calls.json'), true);
$backend = new \\Barefoot\\BladeBackend(['paths' => [$dir]]);
$bf = new \\Barefoot\\BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest]);
$out = [];
foreach ($calls as $props) {
    $out[] = (string) $bf->island(${phpStr(options.componentName)}, $props);
}
echo json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
`,
    )
    const proc = Bun.spawn(['php', 'host.php'], { cwd: tempDir, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
    if ((await proc.exited) !== 0) throw new Error(`php island render failed:\n${stderr}${stdout}`)
    return JSON.parse(stdout) as string[]
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
