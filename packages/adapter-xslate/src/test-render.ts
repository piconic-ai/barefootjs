/**
 * Text::Xslate (Kolon) template test renderer
 *
 * Compiles JSX source with `XslateAdapter` and renders the resulting
 * `.tx` templates to HTML via `perl` + `Text::Xslate` driven through
 * `BarefootJS` + `BarefootJS::Backend::Xslate`. Used by the
 * adapter-tests conformance runner (`runAdapterConformanceTests`).
 *
 * Mirrors the sibling Mojolicious `test-render.ts` (same `RenderOptions`
 * contract, same prop / signal / memo seeding, same multi-component
 * child-renderer registration), but the render path is engine-agnostic:
 * the backend builds a plain Kolon Text::Xslate from a template dir, so
 * the harness needs no web framework. Child components are wired through
 * the production `BarefootJS::register_child_renderer` so the child's
 * `bf-s` scope id derives from `<parentScope>_<slotId>` exactly as a real
 * `bf build` page would — closer to the canonical cross-adapter shape
 * than the Mojo harness's literal `test_<sN>`.
 */

import { extractSsrDefaults, importsSearchParams } from '@barefootjs/jsx'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import type { ComponentIR, SsrDefault } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
// Xslate-specific lib (BarefootJS::Backend::Xslate) lives in this package; the
// engine-agnostic core (BarefootJS.pm) is in @barefootjs/perl. Both dirs must
// be on the render script's @INC so `use BarefootJS` and
// `use BarefootJS::Backend::Xslate` resolve.
const LIB_DIR = resolve(import.meta.dir, '../lib')
const PERL_CORE_LIB_DIR = resolve(import.meta.dir, '../../adapter-perl/lib')

export class XslateNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XslateNotAvailableError'
  }
}

/**
 * Recover the bare component name from a compiler-emitted template file
 * path. `templatesPerComponent` adapters write each component to
 * `<dir>/<ComponentName><adapter.extension>` (Xslate: `.tx`), and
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

/**
 * Escape a string for safe embedding inside a Perl single-quoted
 * literal (`'…'`). Single-quoted Perl strings honour only two
 * metacharacters: `\\` and `\'`.
 */
function escapePerlSingleQuoted(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

let _perlAvailable: boolean | null = null
async function isXslateAvailable(): Promise<boolean> {
  if (_perlAvailable !== null) return _perlAvailable
  try {
    const proc = Bun.spawn(['perl', '-MText::Xslate', '-e', 'print $Text::Xslate::VERSION'], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    await proc.exited
    _perlAvailable = proc.exitCode === 0
  } catch {
    _perlAvailable = false
  }
  return _perlAvailable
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

export async function renderXslateComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentName: requestedName } = options

  // Compile child components first.
  //
  // A child SOURCE FILE may export more components than the parent actually
  // references (e.g. `../icon` exports ~30 icons + a generic `Icon`, but
  // `Checkbox` only imports `CheckIcon`). Some of those unreferenced
  // components legitimately can't lower to Kolon — the generic `Icon` spreads
  // `{...props}` onto CHILD components (`<GitHubIcon {...props}/>`), which has
  // no Kolon form (`%{$props}` flatten is Perl-only; same engine divergence as
  // the `button` fixture). Throwing on those would block a fixture that never
  // renders them. So defer the per-file error gate: collect every component's
  // template + IR up front, then (after the parent compile pins the reachable
  // set) re-generate ONLY the reachable children and throw if any of THOSE
  // error. Mirrors the Go harness's reachable-children emission (#checkbox).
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
    `xslate-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // Write `.tx` files (parent + children), named by snake_case so
    // the adapter's `$bf.render_child('<snake>', …)` calls + the
    // backend's `render_named('<snake>', …)` resolve from the dir.
    await Bun.write(resolve(tempDir, `${toSnakeCase(componentName)}.tx`), templateFile.content)
    for (const [childName, { template }] of childTemplates) {
      await Bun.write(resolve(tempDir, `${toSnakeCase(childName)}.tx`), template)
    }

    // Build props hash for Perl.
    const { propsPerl, userPropsPerl } = buildPerlProps(componentName, props, ir)
    const rootSeed = rootSeedPerl(props, ir)

    // Honour `__instanceId` from props for the root scope id so
    // shared-component fixtures (which pin `<ComponentName>_test`) match
    // cross-adapter; default to 'test' otherwise.
    const rootScopeIdRaw = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
    const rootScopeId = escapePerlSingleQuoted(rootScopeIdRaw)

    // Build child-renderer registration for Perl.
    const childRenderers = buildChildRenderers(childTemplates, ir)

    const renderScript = `#!/usr/bin/env perl
use strict;
use warnings;
use utf8;

use lib '${LIB_DIR}', '${PERL_CORE_LIB_DIR}';
use JSON::PP ();
use BarefootJS;
use BarefootJS::Backend::Xslate;

binmode(STDOUT, ':utf8');

# Single Text::Xslate (Kolon) backend over the temp template dir. The
# default-built instance registers the grep_filter / grep_every /
# grep_some functions the adapter emits for standalone
# .filter / .every / .some lowering.
my $backend = BarefootJS::Backend::Xslate->new(path => ['${tempDir}']);
my $bf = BarefootJS->new(undef, { backend => $backend });
# Honour an explicit __instanceId so shared-component fixtures match the
# scope ids Hono / Go emit; default to 'test'.
$bf->_scope_id('${rootScopeId}');

my $props = ${propsPerl};
${rootSeed}# Mirrors production's \`props_attr\` contract (BarefootJS.pm's \`_props\`
# accessor; integrations/xslate/app.psgi calls \`$bf->_props($props)\`): the
# caller is expected to seed it before rendering the root component, so
# this harness must call it explicitly.
#
# \$user_props — NOT \$props above — is what \`_props\` gets: \$props is
# this harness's internal vars hash (scope_id, \`undef\` placeholders,
# signal/memo seed values, and — when the component imports searchParams —
# a SearchParams reader object), none of which a real Plack route handler
# has or passes. Production's bf-p carries none of those, only the
# caller-facing props.
my $user_props = ${userPropsPerl};
$bf->_props($user_props);

${childRenderers}

my \$html = \$backend->render_named('${toSnakeCase(componentName)}', \$bf, \$props);
print \$html;
# Mirrors where an app's own layout places \`<: \$bf.portals() :>\` near
# </body> — after the component's own output (#3119). Collected but
# never emitted otherwise, since this harness renders no layout at all.
print \$bf->portals;
`
    await Bun.write(resolve(tempDir, 'render.pl'), renderScript)

    if (!await isXslateAvailable()) {
      throw new XslateNotAvailableError('perl with Text::Xslate not found — skipping Xslate rendering')
    }

    const proc = Bun.spawn(['perl', 'render.pl'], {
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
      throw new Error(`perl render failed (exit ${exitCode}):\n${stderr}`)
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
 * Build Perl code that registers one child-component renderer per child
 * template via the production `BarefootJS::register_child_renderer`.
 *
 * The closure mirrors the manifest-driven path in `BarefootJS.pm`: it
 * derives the child scope id from `<parentScope>_<slotId>` (the parent's
 * `$bf.render_child('<name>', { …, _bf_slot => '<slotId>' })` passes
 * `_bf_slot`), seeds signal / memo / prop defaults from the child IR's
 * `ssrDefaults`, shares the parent's script list, and renders the child
 * `.tx` through the same backend. Loop children (no `_bf_slot`) fall back
 * to `<snake_name>` like the Mojo harness.
 *
 * Template vars seed through the production `BarefootJS::_derive_stash_from_
 * defaults` (the same sub `derive_vars_from_defaults`'s Ruby twin and
 * `register_components_from_manifest`'s Python/PHP twins call) rather than a
 * flat `(%$defaults, %$child_props)` merge: the flat merge never resolves an
 * aliased destructured prop's CALLER-facing key (`n`) onto its local
 * template var (`count`) — `$defaults` carries the FULL `{value, propName?,
 * isRestProps?}` shape (not flattened to bare values) so the propName
 * resolution has something to read (#2524 SSR half).
 */
function buildChildRenderers(
  childTemplates: Map<string, { template: string; ir: ComponentIR }>,
  _parentIR: ComponentIR,
): string {
  if (childTemplates.size === 0) return ''

  const lines: string[] = []
  lines.push(`# Register child component renderers`)

  for (const [componentName, { ir: childIR }] of childTemplates) {
    const snakeName = toSnakeCase(componentName)
    // Statically-derived ssrDefaults the child template's vars seed from
    // (prop defaults + signal / memo initial values), serialised VERBATIM
    // (propName / isRestProps intact) to a Perl hashref literal — resolved
    // per-call against the REAL child props by `_derive_stash_from_defaults`
    // below, not flattened here.
    const defaultsPerl = ssrDefaultsToPerl(manifestSsrDefaults(childIR))
    const restPropsName = childIR.metadata.restPropsName

    lines.push(`{`)
    lines.push(`  my $defaults = ${defaultsPerl};`)
    lines.push(`  $bf->register_child_renderer('${snakeName}', sub {`)
    // `$caller_bf` is the instance whose template invoked render_child
    // (#1897) — nested children chain their scope/slot identity off it.
    lines.push(`    my ($child_props, $caller_bf) = @_;`)
    lines.push(`    my $host_scope = (defined $caller_bf ? $caller_bf->_scope_id : $bf->_scope_id);`)
    // A child that destructures a rest bag references `$<rest>` in its
    // template; seed it with an empty hashref when the caller didn't pass
    // one so Kolon's var lookup doesn't fault.
    if (restPropsName) {
      lines.push(`    $child_props->{${restPropsName}} = {} unless defined $child_props->{${restPropsName}};`)
      // (#1897) Route non-param props into the rest bag, mirroring the
      // production runtime's `_derive_stash_from_defaults` isRestProps
      // branch and JSX rest semantics: a caller prop the child didn't
      // destructure (`href` on PaginationPrevious's `{...props}` anchor)
      // belongs in the bag, not as a top-level stash var the template
      // never reads. Keep-set uses CALLER-facing names (`sourceName ?? name`)
      // — `$child_props` is keyed by whatever the calling template passed.
      const paramNames = (childIR.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name)
      const keep = JSON.stringify([...new Set([...paramNames, restPropsName, 'children', 'key', '_bf_slot'])])
      lines.push(`    {`)
      lines.push(`      my %keep = map { $_ => 1 } @{ ${perlArrayLiteral(keep)} };`)
      lines.push(`      for my $k (grep { !$keep{$_} } keys %$child_props) {`)
      lines.push(`        $child_props->{${restPropsName}}{$k} = delete $child_props->{$k};`)
      lines.push(`      }`)
      lines.push(`    }`)
    }
    lines.push(`    my $slot_id = delete $child_props->{_bf_slot};`)
    lines.push(`    my $child_bf = BarefootJS->new(undef, { backend => $backend });`)
    // JSX `key` (reserved prop) → data-key on the child scope root, for keyed
    // loop reconciliation parity with Hono.
    lines.push(`    my $data_key = delete $child_props->{key};`)
    lines.push(`    $child_bf->_data_key($data_key) unless BarefootJS::Undefined::is_nullish($data_key);`)
    // A loop child (no slot) gets a fresh `<ComponentName>_<rand>` id per
    // iteration — the PascalCase name is what `normalizeHTML` canonicalises to
    // `<ComponentName>_*`; a slotted child derives from the parent scope.
    lines.push(`    $child_bf->_scope_id($slot_id ? $host_scope . '_' . $slot_id : '${componentName}_' . BarefootJS::scope_id_suffix());`)
    lines.push(`    $child_bf->_is_child(1);`)
    lines.push(`    if ($slot_id) { $child_bf->_bf_parent($host_scope); $child_bf->_bf_mount($slot_id); }`)
    // (#1897) A child template may itself call `$bf.render_child(...)`
    // (AccordionTrigger renders ChevronDownIcon) — inside that template
    // `$bf` is THIS fresh child instance, whose renderer registry starts
    // empty, so the nested call silently rendered ''. Share the parent's
    // registry so nested child renders resolve.
    lines.push(`    $child_bf->_child_renderers($bf->_child_renderers);`)
    lines.push(`    $child_bf->_scripts($bf->_scripts);`)
    lines.push(`    $child_bf->_script_seen($bf->_script_seen);`)
    // Shares the root's `_portal_elements` arrayref (#3119) — same
    // reference-propagation `_register_manifest_child` does in production
    // (see `BarefootJS.pm`'s `register_portal_element` docstring): an
    // `ssrPortalOwnerScope`-flagged element nested inside a child template
    // (e.g. DialogContent inside Dialog) must reach the SAME collector
    // this harness reads back via `$bf->portals` after rendering.
    lines.push(`    $child_bf->_portal_elements($bf->_portal_elements);`)
    // Seed template vars through the production `_derive_stash_from_defaults`
    // — resolves each entry's `propName` against the REAL `$child_props`,
    // falling back to the static `value`; `isRestProps` entries pass the
    // already-routed rest bag through. Caller props still win overall via
    // the final merge (mirrors the ERB harness's `child_props.merge(extra)`).
    lines.push(`    my %extra = BarefootJS::_derive_stash_from_defaults($defaults, $child_props);`)
    lines.push(`    my %vars = (%$child_props, %extra);`)
    lines.push(`    my $rendered = $backend->render_named('${snakeName}', $child_bf, \\%vars);`)
    lines.push(`    chomp $rendered;`)
    lines.push(`    return $rendered;`)
    lines.push(`  });`)
    lines.push(`}`)
    lines.push(``)
  }

  return lines.join('\n')
}



/** Render a JSON string-array as a Perl arrayref literal (['a','b']). */
function perlArrayLiteral(jsonArray: string): string {
  const names = JSON.parse(jsonArray) as string[]
  return `[${names.map(n => `'${n.replace(/[\\']/g, m => `\\${m}`)}'`).join(', ')}]`
}

/**
 * Serialise an ssrDefaults map to a Perl hashref literal, VERBATIM — `value`
 * / `propName` / `isRestProps` intact, exactly the shape
 * `BarefootJS::_derive_stash_from_defaults` expects (and exactly what the
 * production build manifest embeds). Do NOT flatten to bare `value`s here:
 * that was the #2524 SSR-half bug — a flattened entry has nothing left for
 * the propName-aware resolution to read, so an aliased destructured prop's
 * caller-facing key is silently dropped.
 */
function ssrDefaultsToPerl(defaults: Record<string, SsrDefault>): string {
  const entries: string[] = []
  for (const [name, d] of Object.entries(defaults)) {
    entries.push(`${perlStringLiteral(name)} => ${ssrDefaultEntryToPerl(d)}`)
  }
  return `{${entries.join(', ')}}`
}

/** Serialise a single `SsrDefault` entry to a Perl hashref literal. */
function ssrDefaultEntryToPerl(d: SsrDefault): string {
  // A prop with no default has no `value`; the runtime reads it as undef.
  const parts: string[] = 'value' in d ? [`value => ${toPerlLiteral(d.value)}`] : []
  if (d.propName !== undefined) parts.push(`propName => ${perlStringLiteral(d.propName)}`)
  if (d.isRestProps) parts.push(`isRestProps => 1`)
  return `{${parts.join(', ')}}`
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
 * Build a Perl hash literal from props (+ signal / memo seeds), PLUS
 * `userPropsPerl` — the exact raw fixture props (no defaults, no
 * null-fill, no signal/memo seeding), mirroring production's route-handler
 * call `$bf->_props($props)` verbatim. `propsPerl` stays the full internal
 * vars hash the compiled template renders against; `userPropsPerl` is for
 * `$bf->_props(...)` (bf-p hydration payload) only — it must NOT be
 * derived from `entries` or the defaulted stash: production's own bf-p
 * carries only what the caller actually passed in, unmodified.
 */
function buildPerlProps(
  _componentName: string,
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): { propsPerl: string; userPropsPerl: string } {
  const entries: string[] = []

  const explicitScope = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
  entries.push(`scope_id => '${escapePerlSingleQuoted(explicitScope)}'`)

  // Every declared prop, signal and memo is seeded by the production
  // `BarefootJS::_derive_stash_from_defaults` over the caller's props, in the
  // render script (`rootSeedPerl`): an omitted prop is left out of them,
  // never null-filled, so the seed decides (spec/js-undefined-value.md,
  // "Shared: the seed and the default") — its default when it has one,
  // `UNDEF` otherwise; an explicit `null` stays `undef`.

  // Route undeclared props into the rest bag (`spread_attrs($<rest>)`).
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
    entries.push(`${restPropsName} => ${toPerlLiteral(Object.fromEntries(restBagEntries))}`)
  }

  // User props. Skip a key that's already a declared param's LOCAL template
  // var name — the seed resolves that var (through `propName`, for an
  // aliased prop); re-pushing the raw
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
      if (value === undefined) {
        // A present `undefined` prop: the runtime's `UNDEF`.
        entries.push(`${key} => $BarefootJS::UNDEF`)
      } else if (typeof value === 'string') {
        entries.push(`${key} => '${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`)
      } else if (typeof value === 'number') {
        entries.push(`${key} => ${perlNumberLiteral(value)}`)
      } else if (typeof value === 'boolean') {
        // JSON::PP boolean sentinels so BarefootJS::spread_attrs can
        // detect them via `ref() eq 'JSON::PP::Boolean'`.
        entries.push(`${key} => ${value ? 'JSON::PP::true' : 'JSON::PP::false'}`)
      } else if (Array.isArray(value) || (value && typeof value === 'object')) {
        entries.push(`${key} => ${toPerlLiteral(value)}`)
      }
    }
  }

  // `$bf->_props(...)` payload (bf-p hydration): mirrors production's
  // route-handler call `$bf->_props($props)` verbatim — the caller's raw
  // props hash, unmodified. No default-filling, no signal/memo seeding,
  // no rest-bag nesting: a real Plack route handler never rearranges the
  // hash it received before handing it to `_props`. Excludes internal
  // harness-only keys (`__instanceId` etc.), which are never a real
  // caller-facing prop. Keys are single-quoted (not fat-comma barewords)
  // because a raw caller key can be any string — e.g. a rest-bag
  // `aria-label` — not just a Perl identifier.
  const userEntries: string[] = []
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      userEntries.push(`${perlStringLiteral(key)} => ${toPerlLiteral(value)}`)
    }
  }
  const userPropsPerl = `{${userEntries.join(', ')}}`

  // Signals, memos and the #2813 alias entries the manifest seeds under
  // other names all come from the seed (`rootSeedPerl`).

  // (#1922) Request-scoped `searchParams()`: bind `$searchParams` to an
  // empty-query reader via the lazy-loading factory (so the render script
  // needn't `use BarefootJS::SearchParams`). The conformance harness issues no
  // query string (the production Xslate integration builds this from the
  // request's query), so `.get(k)` resolves to nil and the author's
  // `?? default` renders. Only when the component imports `searchParams`.
  if (importsSearchParams(ir.metadata)) {
    entries.push(`searchParams => BarefootJS->search_params('')`)
  }

  return { propsPerl: `{${entries.join(', ')}}`, userPropsPerl }
}


/**
 * A component's ssrDefaults as the production manifest carries them: through
 * JSON, as `vite build` writes `manifest.json`, so an `undefined` member of a
 * static seed is what the manifest makes of it.
 */
function manifestSsrDefaults(ir: ComponentIR): Record<string, SsrDefault> {
  return JSON.parse(JSON.stringify(extractSsrDefaults(ir.metadata) ?? {})) as Record<string, SsrDefault>
}

/**
 * The render script's root seed: the production
 * `BarefootJS::_derive_stash_from_defaults` over the caller's props (every
 * key, as given; a fixture's `undefined` is `$BarefootJS::UNDEF`, its `null`
 * `undef`) and the root's ssrDefaults, merged over `$props`. The rest bag is
 * routed into `$props` already, so the seed's rest entry is dropped.
 */
function rootSeedPerl(props: Record<string, unknown> | undefined, ir: ComponentIR): string {
  const rest = ir.metadata.restPropsName
  return [
    `# Every declared prop, signal and memo is seeded by the production`,
    `# \`_derive_stash_from_defaults\` over the caller's props: an omitted prop is`,
    `# left out of them, never null-filled, so the seed decides — its default`,
    `# when it has one, \`UNDEF\` otherwise; an explicit \`null\` stays undef.`,
    `my %root_seed = BarefootJS::_derive_stash_from_defaults(${ssrDefaultsToPerl(manifestSsrDefaults(ir))}, ${toPerlLiteral(props ?? {})});`,
    ...(rest ? [`delete $root_seed{${perlStringLiteral(rest)}};`] : []),
    `$props = { %$props, %root_seed };`,
    '',
  ].join('\n')
}

/**
 * A string value as a Perl literal in this harness's render program:
 * single-quoted (`'` AND `\` need escaping), or double-quoted with the CR
 * spelled `\r` (and `\` / `"` / `$` / `@` escaped against interpolation)
 * when it holds a carriage return. Perl reads a CRLF inside a raw literal in
 * its source as a lone LF, so a prop holding one would not reach the
 * template as the caller passed it.
 */
function perlStringLiteral(s: string): string {
  if (!s.includes('\r')) return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  return `"${s.replace(/[\\"$@\r]/g, ch => (ch === '\r' ? '\\r' : `\\${ch}`))}"`
}

/**
 * A JS number as a Perl expression. `Infinity` and `NaN` are not Perl
 * barewords: `9**9**9` is Perl's portable infinity (the spelling the runtime
 * tests against), and infinity minus itself is NaN.
 */
function perlNumberLiteral(n: number): string {
  if (Number.isNaN(n)) return '(9**9**9 - 9**9**9)'
  if (n === Infinity) return '(9**9**9)'
  if (n === -Infinity) return '(-(9**9**9))'
  return String(n)
}

function toPerlLiteral(value: unknown): string {
  // A fixture's `undefined` (a present key holding it, an array element) is
  // the runtime's `UNDEF`; its `null` is `undef`.
  if (value === undefined) return '$BarefootJS::UNDEF'
  if (value === null) return 'undef'
  if (typeof value === 'string') return perlStringLiteral(value)
  if (typeof value === 'number') return perlNumberLiteral(value)
  // JS booleans → JSON::PP sentinels so `spread_attrs` can detect them
  // via `ref()` and apply boolean-attr semantics.
  if (typeof value === 'boolean') return value ? 'JSON::PP::true' : 'JSON::PP::false'
  if (value instanceof Date) {
    // A Date prop crosses the language boundary as its ISO-8601 string —
    // the shared `date()` runtime helper (#2274/#2288) accepts an ISO
    // string as well as a native Perl date type. MUST come before the
    // generic `value && typeof value === 'object'` branch below, which
    // would otherwise `Object.entries()` a Date's (non-enumerable)
    // internals into an empty hashref literal, silently erasing the value.
    return perlStringLiteral(value.toISOString())
  }
  if (Array.isArray(value)) {
    return `[${value.map(toPerlLiteral).join(', ')}]`
  }
  if (value && typeof value === 'object') {
    const entries: string[] = []
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      entries.push(`${perlStringLiteral(key)} => ${toPerlLiteral(v)}`)
    }
    return `{${entries.join(', ')}}`
  }
  return 'undef'
}


/**
 * Island conformance renderer: lays `options.project` out as a built app
 * (templates + `manifest.json`), then calls `$bf->island(componentName, props)`
 * once per call through an Xslate backend reading that directory, and
 * returns each call's HTML.
 */
export async function renderXslateIslands(options: RenderIslandsOptions): Promise<string[]> {
  if (!(await isXslateAvailable())) {
    throw new XslateNotAvailableError('perl with Text::Xslate not found — skipping Xslate rendering')
  }
  const tempDir = resolve(RENDER_TEMP_DIR, `xslate-island-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    for (const [relPath, content] of Object.entries(options.project.templates)) {
      await Bun.write(resolve(tempDir, relPath), content)
    }
    await Bun.write(resolve(tempDir, 'manifest.json'), JSON.stringify(options.project.manifest))
    await Bun.write(resolve(tempDir, 'calls.json'), JSON.stringify(options.calls))
    await Bun.write(
      resolve(tempDir, 'host.pl'),
      `use strict;
use warnings;
use lib ${perlStringLiteral(LIB_DIR)}, ${perlStringLiteral(PERL_CORE_LIB_DIR)};
use JSON::PP;
use BarefootJS;
use BarefootJS::Backend::Xslate;

sub slurp { open my $fh, '<:raw', $_[0] or die "$_[0]: $!"; local $/; <$fh> }
my $dir = ${perlStringLiteral(tempDir)};
my $manifest = JSON::PP->new->decode(slurp("$dir/manifest.json"));
my $calls = JSON::PP->new->decode(slurp("$dir/calls.json"));
my $backend = BarefootJS::Backend::Xslate->new(path => [$dir]);
my $bf = BarefootJS->new(undef, { backend => $backend, manifest => $manifest });
my @out = map { "" . $bf->island(${perlStringLiteral(options.componentName)}, $_) } @$calls;
print JSON::PP->new->utf8->encode([@out]);
`,
    )
    const proc = Bun.spawn(['perl', 'host.pl'], { cwd: tempDir, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
    if ((await proc.exited) !== 0) throw new Error(`perl island render failed:\n${stderr}`)
    return JSON.parse(stdout) as string[]
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
