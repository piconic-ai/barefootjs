/**
 * Mojolicious EP template test renderer
 *
 * Compiles JSX source with MojoAdapter and renders to HTML via `perl`.
 * Used by adapter-tests conformance runner.
 */

import { extractSsrDefaults, augmentInheritedPropAccesses, importsSearchParams } from '@barefootjs/jsx'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import type { ComponentIR, SsrDefault } from '@barefootjs/jsx'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'
// Every string value this harness writes into its Perl render program goes
// through the adapter's own literal speller: Perl reads a CRLF inside a raw
// literal in its source as a lone LF, so a prop holding one is escaped.
import { perlStringLiteral } from './adapter/lib/perl-naming.ts'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
// Mojo-specific lib (BarefootJS::Backend::Mojo + the plugin) lives in this
// package; the engine-agnostic core (BarefootJS.pm) moved to @barefootjs/perl.
// Both dirs must be on the render script's @INC so `use BarefootJS` and
// `use BarefootJS::Backend::Mojo` resolve.
const LIB_DIR = resolve(import.meta.dir, '../lib')
const PERL_CORE_LIB_DIR = resolve(import.meta.dir, '../../adapter-perl/lib')

export class PerlNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PerlNotAvailableError'
  }
}

/**
 * Recover the bare component name from a compiler-emitted template
 * file path. `templatesPerComponent` adapters write each component to
 * `<dir>/<ComponentName><adapter.extension>` (Mojo: `.html.ep`), and
 * downstream pairing logic needs the raw component name back so it can
 * look up the matching IR in `irsByName`.
 *
 * Stripping the *full* adapter extension matters because Mojo's
 * extension is multi-segment (`.html.ep`). A naive `\.[^.]+$/` strips
 * only the last segment, leaves `<ComponentName>.html`, misses the
 * IR map, and silently pairs every sibling template to the
 * entry-point IR — exactly the silent-gap class issue #1297 was
 * filed to surface.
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
 * metacharacters: `\\` and `\'`. Newlines, tabs, and everything else
 * pass through literally.
 *
 * Used when interpolating a user-supplied / harness-derived
 * `__instanceId` into the generated Perl render script — current
 * call sites always pass `<ComponentName>_test`, but defensive
 * escaping avoids a future fixture that injects a quote silently
 * corrupting the generated script.
 */
function escapePerlSingleQuoted(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

let _perlAvailable: boolean | null = null
async function isPerlAvailable(): Promise<boolean> {
  if (_perlAvailable !== null) return _perlAvailable
  try {
    const proc = Bun.spawn(['perl', '-MMojolicious', '-e', 'print $Mojolicious::VERSION'], {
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

export async function renderMojoComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentName: requestedName } = options

  // Compile child components first
  const childTemplates: Map<string, { template: string; ir: ComponentIR }> = new Map()
  if (components) {
    for (const [filename, childSource] of Object.entries(components)) {
      const childResult = compileFixtureJSX(childSource, filename, { adapter, outputIR: true })
      const childErrors = childResult.errors.filter(e => e.severity === 'error')
      if (childErrors.length > 0) {
        throw new Error(`Compilation errors in ${filename}:\n${childErrors.map(e => e.message).join('\n')}`)
      }
      const childTemplateFiles = childResult.files.filter(f => f.type === 'markedTemplate')
      if (childTemplateFiles.length === 0) throw new Error(`No marked template for ${filename}`)
      const childIrFiles = childResult.files.filter(f => f.type === 'ir')
      if (childIrFiles.length === 0) throw new Error(`No IR output for ${filename}`)
      const childIrs = childIrFiles.map(f => JSON.parse(f.content) as ComponentIR)
      if (childTemplateFiles.length === 1) {
        // Single-component child source: only one template + one IR.
        childTemplates.set(childIrs[0].metadata.componentName, { template: childTemplateFiles[0].content, ir: childIrs[0] })
      } else {
        // Multi-component child source: pair template ↔ IR by basename.
        // The Mojo adapter's `templatesPerComponent` emits files named
        // `<ComponentName><adapter.extension>` (e.g. `Counter.html.ep`),
        // so we strip the *full* `.html.ep` — not just the last dot
        // segment — to recover the componentName. A naive `\.[^.]+$/`
        // would leave `Counter.html`, miss the IR map, and silently
        // pair every sibling to the entry-point IR.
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

  // Collect every IR + template emitted from the parent source. Single-
  // component files yield one `markedTemplate` named after the source
  // file (e.g. `component.html.ep`); multi-component files with
  // `templatesPerComponent` yield one named after each component (e.g.
  // `Counter.html.ep`). Multi-component sources also emit one IR per
  // component (#1297) — pick the entry-point IR (default export wins;
  // else first inline-exported; else first) and route sibling
  // components through `childTemplates` so cross-component references
  // resolve at render time.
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
    // Single-component source: the one template file is the entry-point
    // template regardless of its basename (which comes from the source
    // filename, not the component name).
    templateFile = templateFiles[0]
  } else {
    // Multi-component source: templates are named by component
    // (templatesPerComponent). Match each template file to its IR by
    // basename so we can split the entry-point from siblings. See
    // `templateBaseName` for why the full `adapter.extension` is
    // stripped rather than the last dot segment alone.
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

  const componentName = ir.metadata.componentName

  // Build temp directory
  const tempDir = resolve(
    RENDER_TEMP_DIR,
    `mojo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // Write template files (parent + children)
    // In real Mojolicious, bf is a helper (no $ prefix).
    // For Mojo::Template standalone, convert bf-> to $bf-> so it resolves as a variable.
    const patchTemplate = (content: string) => content.replace(/\bbf->/g, '$bf->')
    await Bun.write(resolve(tempDir, `${toSnakeCase(componentName)}.html.ep`), patchTemplate(templateFile.content))
    for (const [childName, { template }] of childTemplates) {
      await Bun.write(resolve(tempDir, `${toSnakeCase(childName)}.html.ep`), patchTemplate(template))
    }

    // Surface every `props.<x>` access as a propsParam before building
    // the top-level stash (idempotent; the same shared pass the adapter's
    // `generate` applies to its own IR instance — this round-tripped IR
    // hasn't been augmented). Without it, a read reachable only through a
    // dynamic text child / condition / loop array (#2126 follow-up) has
    // no param entry, `buildPerlProps` seeds nothing, and the template's
    // bare `$var` aborts under Mojo::Template's strict vars.
    augmentInheritedPropAccesses(ir)
    // Build props hash for Perl
    const { propsPerl, userPropsPerl } = buildPerlProps(componentName, props, ir)
    const rootSeed = rootSeedPerl(props, ir)

    // Honour `__instanceId` from props for the root scope id so
    // shared-component fixtures (which pin `<ComponentName>_test`) match
    // cross-adapter; default to 'test' otherwise. Escape for Perl
    // single-quoted embedding — `\` and `'` are the only metacharacters
    // inside `q{}` / `'…'`.
    const rootScopeIdRaw = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
    const rootScopeId = escapePerlSingleQuoted(rootScopeIdRaw)

    // Build child template rendering functions for Perl
    const childRenderers = buildChildRenderers(childTemplates, ir, tempDir)

    // Write render script
    const renderScript = `#!/usr/bin/env perl
use strict;
use warnings;
use utf8;
# The template is read through :utf8, so $output holds decoded wide
# characters; without a matching layer on STDOUT Perl emits them as
# latin-1 bytes and the harness reads U+FFFD (©/¥ mangling). A real
# Mojolicious response encodes on the way out — this is harness-only.
binmode STDOUT, ':encoding(UTF-8)';

use lib '${LIB_DIR}', '${PERL_CORE_LIB_DIR}';
use Mojolicious;
use Mojo::Template;
# Boolean values in spread bags arrive as Mojo::JSON::true /
# Mojo::JSON::false from the JS-side toPerlLiteral so
# BarefootJS::spread_attrs can detect them via ref() and apply
# boolean-attr semantics (#1407 follow-up, #1413 review).
use Mojo::JSON;

use BarefootJS;

my $app = Mojolicious->new;

# Read template
open my $fh, '<:utf8', '${resolve(tempDir, `${toSnakeCase(componentName)}.html.ep`)}' or die "Cannot open template: $!";
my $template_content = do { local $/; <$fh> };
close $fh;

# Set up props
my $props = ${propsPerl};
${rootSeed}
# Create BarefootJS instance with mock controller
my $c = $app->build_controller;
my $bf = BarefootJS->new($c, {});
# Honour an explicit __instanceId from props so shared-component fixtures
# (which pin <ComponentName>_test scope ids for cross-adapter normalisation)
# match what Hono renderHonoComponent emits. Default to 'test' otherwise.
$bf->_scope_id('${rootScopeId}');
# Mirrors production's \`props_attr\` contract (BarefootJS.pm's \`_props\`
# accessor): the caller is expected to seed it before rendering the root
# component, so this harness must call it explicitly.
#
# \$user_props — NOT \$props above — is what \`_props\` gets: \$props is
# this harness's internal vars hash (scope_id, inherited-attribute \`undef\`
# placeholders, signal/memo seed values, and — when the component imports
# searchParams — a SearchParams reader object), none of which a real
# Mojolicious route handler has or passes. Production's bf-p carries none
# of those, only the caller-facing props.
my $user_props = ${userPropsPerl};
$bf->_props($user_props);

${childRenderers}

# Render template inline
my $mt = Mojo::Template->new(vars => 1, auto_escape => 1);
my $output = $mt->render($template_content, {
    %$props,
    bf => $bf,
});

if (ref $output) {
    # Mojo::Template returns Mojo::Exception on error
    die $output->to_string;
}

print $output;
# Mirrors where an app's own layout places \`<%= bf->portals %>\` near
# </body> — after the component's own output (#3119). Collected but
# never emitted otherwise, since this harness renders no layout at all.
print $bf->portals;
`
    await Bun.write(resolve(tempDir, 'render.pl'), renderScript)

    // Check if Perl + Mojolicious is available
    if (!await isPerlAvailable()) {
      throw new PerlNotAvailableError('perl with Mojolicious not found — skipping Mojo rendering')
    }

    // Run render script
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
 * Build Perl code that replaces `%= include 'child_name', ...` with inline template rendering.
 * Each child component becomes a Perl sub that renders its template with Mojo::Template.
 */
function buildChildRenderers(
  childTemplates: Map<string, { template: string; ir: ComponentIR }>,
  _parentIR: ComponentIR,
  tempDir: string,
): string {
  if (childTemplates.size === 0) return ''

  const lines: string[] = []
  lines.push(`# Register child component renderers`)

  for (const [componentName, { ir: childIR }] of childTemplates) {
    const snakeName = toSnakeCase(componentName)
    const childTemplatePath = resolve(tempDir, `${snakeName}.html.ep`)

    lines.push(`{`)
    lines.push(`  open my $child_fh, '<:utf8', '${childTemplatePath}' or die "Cannot open child template: $!";`)
    lines.push(`  my $child_tmpl = do { local $/; <$child_fh> };`)
    lines.push(`  close $child_fh;`)
    lines.push(`  my $child_mt = Mojo::Template->new(vars => 1, auto_escape => 1);`)

    lines.push(`  my $defaults_${snakeName} = ${buildChildDefaultsPerl(childIR)};`)
    lines.push(`  $bf->register_child_renderer('${snakeName}', sub {`)
    // `$caller_bf` is the instance whose template invoked render_child
    // (#1897) — nested children chain their scope identity off it.
    lines.push(`    my ($child_props, $caller_bf) = @_;`)
    lines.push(`    my $host_scope = (defined $caller_bf ? $caller_bf->_scope_id : $bf->_scope_id);`)
    // (#1652) A child that destructures a rest-spread bag
    // (`function NativeSelect({ children, ...props })`) emits a
    // template referencing `$<restPropsName>`
    // (`<%== bf->spread_attrs($props) %>`). The parent's render_child
    // call only forwards the props it explicitly passed (here just
    // `children`), so the rest bag never reaches the child stash and
    // Perl strict mode aborts with `Global symbol "$props" requires
    // explicit package name`. Seed it with an empty hashref when the
    // caller didn't supply one — mirroring the top-level harness path
    // (`buildPerlProps`) and the production runtime's
    // `_derive_stash_from_defaults` `isRestProps` branch, which plumbs
    // the equivalent of Go's `Spread_0`/`Extras` Input field.
    if (childIR.metadata.restPropsName) {
      const rest = childIR.metadata.restPropsName
      lines.push(`    $child_props->{${rest}} = {} unless defined $child_props->{${rest}};`)
      // (#1897) Route non-param props into the rest bag (JSX rest
      // semantics): a caller prop the child didn't destructure belongs
      // in the bag, not as a top-level stash var. Mirrors the Xslate
      // harness and the production isRestProps branch. Keep-set uses
      // CALLER-facing names (`sourceName ?? name`) — `$child_props` is
      // keyed by whatever the calling template passed (#2524).
      const paramNames = (childIR.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name)
      const keepList = [...new Set([...paramNames, rest, 'children', 'key', '_bf_slot'])]
        .map(n => `'${n.replace(/[\\']/g, m => `\\${m}`)}'`)
        .join(', ')
      lines.push(`    {`)
      lines.push(`      my %keep = map { $_ => 1 } (${keepList});`)
      lines.push(`      for my $k (grep { !$keep{$_} } keys %$child_props) {`)
      lines.push(`        $child_props->{${rest}}{$k} = delete $child_props->{$k};`)
      lines.push(`      }`)
      lines.push(`    }`)
    }
    lines.push(`    my $child_bf = BarefootJS->new($c, {});`)
    // (#1897) Nested `render_child` calls (a child template rendering
    // another imported component) resolve against THIS instance's
    // registry — share the parent's so they don't fail.
    lines.push(`    $child_bf->_child_renderers($bf->_child_renderers);`)
    // Shares the root's `_portal_elements` arrayref (#3119) — same
    // reference-propagation `_register_manifest_child` does in production
    // (see `BarefootJS.pm`'s `register_portal_element` docstring): an
    // `ssrPortalOwnerScope`-flagged element nested inside a child template
    // (e.g. DialogContent inside Dialog) must reach the SAME collector
    // this harness reads back via `$bf->portals` after rendering.
    lines.push(`    $child_bf->_portal_elements($bf->_portal_elements);`)
    // JSX `key` (reserved prop) → data-key on the child's scope root, for
    // keyed-loop reconciliation parity with Hono.
    lines.push(`    my $data_key = delete $child_props->{key};`)
    lines.push(`    $child_bf->_data_key($data_key) unless BarefootJS::Undefined::is_nullish($data_key);`)
    // Scope id: a slotted child (`_bf_slot` passed) derives from the PARENT's
    // live scope id (`<Parent_test>_s5`); a loop child (no slot) gets a fresh
    // `<ComponentName>_<rand>` id per iteration, matching Hono — the
    // PascalCase component name is what `normalizeHTML` canonicalises to
    // `<ComponentName>_*`.
    lines.push(`    my $slot = delete $child_props->{_bf_slot};`)
    // A child is no root, and a slotted one names its host, as the
    // production `BarefootJS::_render_child` sets them. `normalizeHTML`
    // strips `bf-h` / `bf-m`; the exposure check reads them (#4100).
    lines.push(`    $child_bf->_is_child(1);`)
    lines.push(`    if (defined $slot) {`)
    lines.push(`      $child_bf->_scope_id($host_scope . "_$slot");`)
    lines.push(`      $child_bf->_bf_parent($host_scope);`)
    lines.push(`      $child_bf->_bf_mount($slot);`)
    lines.push(`    } else {`)
    lines.push(`      $child_bf->_scope_id('${componentName}_' . BarefootJS::scope_id_suffix());`)
    lines.push(`    }`)
    // Seed statically-derived defaults under the caller's props (#1897) so
    // undeclared optional props / signals don't abort strict vars — through
    // the production `BarefootJS::_derive_stash_from_defaults`, which
    // resolves each entry's `propName` against the REAL `$child_props`
    // (falling back to the static `value`) instead of a flat merge that
    // never resolves an aliased destructured prop's CALLER-facing key (`n`)
    // onto its local template var (`count`) (#2524 SSR half). Caller props
    // still win overall via the final merge.
    lines.push(`    my %extra_${snakeName} = BarefootJS::_derive_stash_from_defaults($defaults_${snakeName}, $child_props);`)
    lines.push(`    my $rendered = $child_mt->render($child_tmpl, { %$child_props, %extra_${snakeName}, bf => $child_bf });`)
    lines.push(`    die $rendered->to_string if ref $rendered;`)
    lines.push(`    chomp $rendered;`)
    lines.push(`    return $rendered;`)
    lines.push(`  });`)
    lines.push(`}`)
    lines.push(``)
  }

  return lines.join('\n')
}

/**
 * Convert PascalCase to snake_case for Mojo template naming.
 */
function toSnakeCase(name: string): string {
  return name
    .replace(/([A-Z])/g, '_$1')
    .toLowerCase()
    .replace(/^_/, '')
}

/**
 * Build a Perl hash literal from props.
 */
/**
 * Statically-derived default template vars for a CHILD component
 * (#1897): every declared prop (its JSX default or `undef`), inherited
 * `props.<x>` accesses, signal initial values, and memo ssrDefaults.
 * Without these, a child template referencing an optional prop the
 * caller didn't pass (`$id`, `$className`) or its own signal (`$open`)
 * aborts under Mojo::Template's strict vars. Caller-passed props are
 * resolved at merge time through `BarefootJS::_derive_stash_from_defaults`
 * (see `buildChildRenderers`), not a flat merge — declared-prop entries
 * below are therefore emitted VERBATIM (`{value, propName?}`, from
 * `extractSsrDefaults`, not flattened) so that resolution has an aliased
 * prop's CALLER-facing key to read (#2524 SSR half). Mirrors the root-side
 * seeding in `buildPerlProps` and the production plugin's `ssrDefaults`
 * consumption.
 */
function buildChildDefaultsPerl(ir: ComponentIR): string {
  // Surface inherited `props.<x>` reads hidden inside template-literal
  // attr parts / conditional branches as propsParams (idempotent; the
  // same shared pass the adapters apply — without it TabsContent's
  // `${props.className ?? ''}` class read never seeds `$className`).
  augmentInheritedPropAccesses(ir)
  const entries: string[] = []
  const declared = new Set<string>()
  const ssrDefaults = manifestSsrDefaults(ir)
  for (const param of ir.metadata.propsParams) {
    if (param.isRest) continue
    declared.add(param.name)
    const d = ssrDefaults[param.name] ?? { propName: param.sourceName ?? param.name }
    entries.push(`${param.name} => ${ssrDefaultEntryToPerl(d)}`)
  }
  if (ir.metadata.propsObjectName) {
    for (const name of collectPropsObjectAccesses(ir, ir.metadata.propsObjectName)) {
      if (declared.has(name)) continue
      declared.add(name)
      // An inherited `props.<x>` read: the caller's value, `UNDEF` when absent.
      entries.push(`${name} => ${ssrDefaultEntryToPerl({ propName: name })}`)
    }
  }
  // Signal / memo entries are emitted as BARE Perl values (not the
  // `{value=>..., propName=>...}` hashref shape `ssrDefaultEntryToPerl`
  // wraps declared-prop entries in). Under the merge-order flip
  // (`buildChildRenderers`: `{ %$child_props, %extra, ... }`, extra applied
  // LAST — see its docstring), a bare entry now wins over a same-named
  // caller prop, same as it would over an un-mangled caller prop before the
  // flip it lost to. This is NOT a regression to fix: `_derive_stash_from_
  // defaults`'s non-hashref branch (`$extra{$name} = $d`, unconditional)
  // and its hashref-with-no-`propName` branch (`else { $extra{$name} =
  // $d->{value} }`) are BEHAVIORALLY IDENTICAL — both always use the
  // static value, ignoring `$props` entirely — so wrapping these in
  // `{value=>...}` would change nothing. A propName-less entry (signal /
  // memo local) is BY DESIGN never sourced from props in ANY of the ported
  // runtimes (see `ssr-defaults.ts`'s `deriveStashFromDefaults` docstring:
  // "the caller cannot override them by construction") — the Jinja/Twig
  // harnesses' own signal/memo entries (`{value: X}`, no `propName`) clobber
  // a same-named caller prop the exact same way under their own extras-win
  // merge. Mojolicious's bare-entry shape is a representation choice, not a
  // semantic divergence from those adapters.
  for (const signal of ir.metadata.signals) {
    if (signal.envReader) continue // env signal is the request reader, not a stashed value (#2057)
    // #2669: a self-derivation collision (the signal's initializer derives
    // from a same-named prop) gets a `propName`-carrying entry from
    // `extractSsrDefaults` (see its docstring's invariant) — that entry
    // MUST stay a hashref so `_derive_stash_from_defaults` resolves it
    // against the REAL child props at runtime; the declared-prop loop above
    // already emitted it for a DECLARED prop, so only an undeclared one
    // needs adding here.
    const d = ssrDefaults[signal.getter]
    if (d?.propName !== undefined) {
      if (!declared.has(signal.getter)) {
        entries.push(`${signal.getter} => ${ssrDefaultEntryToPerl(d)}`)
        declared.add(signal.getter)
      }
      continue
    }
    // Static manifest value only — no harness-side evaluation (#2696). An
    // entry without a `value` seeds `UNDEF` (`createSignal()`), as the
    // production seed does; a signal with no entry is declared `undef`.
    entries.push(`${signal.getter} => ${d ? ssrDefaultEntryToPerl(d) : 'undef'}`)
  }
  for (const memo of ir.metadata.memos) {
    const entry = ssrDefaults[memo.name]
    // #2669: same self-derivation handling as the signal loop above.
    if (entry?.propName !== undefined) {
      if (!declared.has(memo.name)) {
        entries.push(`${memo.name} => ${ssrDefaultEntryToPerl(entry)}`)
        declared.add(memo.name)
      }
      continue
    }
    entries.push(`${memo.name} => ${entry ? ssrDefaultEntryToPerl(entry) : 'undef'}`)
  }
  // #2788: `extractSsrDefaults` can seed an entry under a name that is
  // none of `propsParams` / `signals` / `memos` above — a bare-props-form
  // component's body-level RENAMED destructure (`const { children: kids }
  // = props`) seeds `kids` alongside the caller-facing `children`
  // (`ssr-defaults.ts`). Real production hands `$entry->{ssrDefaults}`
  // straight through to `_derive_stash_from_defaults`, which iterates
  // every key it contains — so any leftover entry here must be added too,
  // or this harness's hand-built stash literal would silently omit a key
  // production's manifest-driven path already provides, mismeasuring
  // this conformance case's real behavior.
  for (const name of Object.keys(ssrDefaults)) {
    if (declared.has(name)) continue
    declared.add(name)
    entries.push(`${name} => ${ssrDefaultEntryToPerl(ssrDefaults[name])}`)
  }
  return `{${entries.join(', ')}}`
}

/**
 * Returns the full internal vars-hash Perl literal (`props`, what the
 * inline `Mojo::Template` renders against) AND `userPropsPerl` — the
 * exact raw fixture props (no defaults, no null-fill, no signal/memo
 * seeding, no rest-bag nesting), mirroring production's route-handler
 * call `$bf->_props($props)` verbatim. `userPropsPerl` is for
 * `$bf->_props(...)` (bf-p hydration payload) only — these must NOT be
 * the same value, and `userPropsPerl` must NOT be derived from
 * `entries` or the defaulted stash: production's own bf-p carries only
 * what the caller actually passed in, unmodified.
 */
function buildPerlProps(
  _componentName: string,
  props: Record<string, unknown> | undefined,
  ir: ComponentIR,
): { propsPerl: string; userPropsPerl: string } {
  const entries: string[] = []

  // Add scope_id — honour an explicit `__instanceId` from props so
  // shared-component fixtures (which pin a `<ComponentName>_test` scope
  // id) match cross-adapter; default to 'test' for the rest of the
  // corpus. Escape for Perl single-quoted embedding.
  const explicitScope = typeof props?.__instanceId === 'string' ? props.__instanceId : 'test'
  entries.push(`scope_id => '${escapePerlSingleQuoted(explicitScope)}'`)

  // Every declared prop, signal and memo is seeded by the production
  // `BarefootJS::_derive_stash_from_defaults` over the caller's props, in the
  // render script (`rootSeedPerl`): an omitted prop is left out of them,
  // never null-filled, so the seed decides (spec/js-undefined-value.md,
  // "Shared: the seed and the default") — its default when it has one,
  // `UNDEF` otherwise; an explicit `null` stays `undef`.

  // (#checkbox) SolidJS props-object pattern: `function Checkbox(props:
  // CheckboxProps)` only enumerates `CheckboxProps`'s own members in
  // `propsParams`; inherited `ButtonHTMLAttributes` members the component
  // reads as bare template vars (`$id`, `$disabled`, `$className`) are not.
  // The generated template references them, so the stash must declare them or
  // Perl strict mode aborts with `Global symbol "$id" requires explicit
  // package name`. Scan the IR for `props.<name>` accesses and seed any not
  // already declared (and not supplied by the caller below) as JS
  // `undefined` (`UNDEF`), an absent prop. Mirrors the Go adapter's
  // `augmentInheritedPropAccesses`.
  if (ir.metadata.propsObjectName) {
    const propsObj = ir.metadata.propsObjectName
    const declared = new Set(ir.metadata.propsParams.map(p => p.name))
    for (const name of collectPropsObjectAccesses(ir, propsObj)) {
      if (declared.has(name)) continue
      if (props && name in props) continue // emitted by the user-props loop
      entries.push(`${name} => $BarefootJS::UNDEF`)
      declared.add(name)
    }
  }

  // A `{...props}` rest spread means props that aren't declared named
  // params flow through the rest bag (`bf->spread_attrs($<restPropsName>)`),
  // not their own top-level template var. Route them into the bag hashref so
  // a fixture passing e.g. `placeholder` to `Input` (whose declared params
  // are `className` / `type`) renders `placeholder="..."` via the spread
  // rather than silently dropping it into an unused `my $placeholder`. (#1467
  // Phase 2b — mirrors the Go harness fix in the sibling `test-render.ts`.)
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

  // (#1407 follow-up) Default the rest-binding identifier to an
  // empty hashref so `bf->spread_attrs($extras)` in the generated
  // Mojo template doesn't trip Perl's strict-mode "Global symbol
  // requires explicit package name" check when the caller doesn't
  // supply a bag value (the destructured-rest fixture exercises
  // the COMPILE path on Go, where the bag plumbing matters; the
  // runtime is a no-op when the caller leaves the bag unset, which
  // mirrors the empty-spread case on every adapter).
  // When the fixture supplied undeclared props, seed the bag with those
  // routed entries instead of an empty hashref.
  if (restPropsName && !(props && restPropsName in props)) {
    entries.push(`${restPropsName} => ${toPerlLiteral(Object.fromEntries(restBagEntries))}`)
  }

  // Add user props. Skip a key that's already a declared param's LOCAL
  // template var name — the seed resolves that var (through `propName`, for
  // an aliased prop); re-pushing the raw
  // `props[key]` here would silently clobber it with an UNRELATED value
  // whenever a caller happens to also pass a same-spelled-as-local-name prop
  // that isn't this param's actual `propName` (#2524 — surfaced by the
  // aliased-destructured-prop generated data points, which pass both `n`
  // (the real propName) and an incidental `count` key).
  const localParamNames = new Set(ir.metadata.propsParams.map(p => p.name))
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      // Internal hydration markers (`__instanceId` etc.) are routed by
      // the framework, never a real caller-facing prop.
      if (key.startsWith('__')) continue
      if (routedKeys.has(key)) continue
      if (localParamNames.has(key)) continue
      let literal: string | null = null
      if (value === null) {
        // An explicit-null prop must still DECLARE the template var —
        // `typeof null === 'object'` fails every branch below, so the key
        // emitted nothing and `Mojo::Template`'s `vars => 1` never ran
        // `my $user`, tripping Perl's strict-mode "Global symbol requires
        // explicit package name" before the `//` fallback could apply
        // (data-point conformance, optional-chaining-prop:null-user).
        literal = 'undef'
      } else if (value === undefined) {
        // A present `undefined` prop: the runtime's `UNDEF`.
        literal = '$BarefootJS::UNDEF'
      } else if (typeof value === 'string') {
        literal = perlStringLiteral(value)
      } else if (typeof value === 'number') {
        literal = perlNumberLiteral(value)
      } else if (typeof value === 'boolean') {
        // Mojo::JSON sentinels so BarefootJS helpers can detect
        // booleans via ref() (see toPerlLiteral / spread_attrs).
        literal = value ? 'Mojo::JSON::true' : 'Mojo::JSON::false'
      } else if (Array.isArray(value)) {
        // Array → Perl arrayref literal. Fixtures that exercise
        // array-receiver methods (`items.every(...)`, `items.some(...)`,
        // `items.join(' - ')`, etc. — #1448 method catalog) need the
        // prop value to reach the template as a real arrayref so the
        // generated `@{$items}` / `$items->[$i]` references resolve.
        // Without this branch, `Mojo::Template`'s `vars => 1` never
        // declares `my $items` (the key is absent from the vars
        // hash) and the template trips Perl's strict-mode "Global
        // symbol $items requires explicit package name" check.
        literal = toPerlLiteral(value)
      } else if (value && typeof value === 'object') {
        // Plain object → Perl hashref literal (#1407 follow-up).
        // Used by the destructured-rest / propsObject fixtures
        // (`jsx-spread-rest-prop`, `jsx-spread-props-object`) so
        // the test harness can pass through bag-shaped props that
        // weren't enumerated by the analyzer.
        literal = toPerlLiteral(value)
      }
      if (literal !== null) {
        entries.push(`${perlStringLiteral(key)} => ${literal}`)
      }
    }
  }

  // `$bf->_props(...)` payload (bf-p hydration): mirrors production's
  // route-handler call `$bf->_props($props)` verbatim — the caller's raw
  // props hash, unmodified. No default-filling, no signal/memo seeding,
  // no rest-bag nesting: a real Mojolicious route handler never
  // rearranges the hash it received before handing it to `_props`.
  // Excludes internal harness-only keys (`__instanceId` etc.), which are
  // never a real caller-facing prop. Bareword key relies on Perl's
  // fat-comma auto-quoting, matching this function's other hash-literal
  // construction above.
  const userEntries: string[] = []
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__')) continue
      userEntries.push(`${perlStringLiteral(key)} => ${toPerlLiteral(value)}`)
    }
  }
  const userPropsPerl = `{${userEntries.join(', ')}}`

  // A declared prop, signal or memo the manifest has no entry for is
  // declared `undef`, so Mojo::Template's `vars => 1` still declares it;
  // every other one comes from the seed (`rootSeedPerl`, which also covers
  // the #2813 alias entries the manifest seeds under other names).
  const seeded = manifestSsrDefaults(ir)
  for (const name of [
    ...ir.metadata.propsParams.filter(p => !p.isRest).map(p => p.name),
    ...ir.metadata.signals.filter(s => !s.envReader).map(s => s.getter),
    ...ir.metadata.memos.map(m => m.name),
  ]) {
    if (!(name in seeded)) entries.push(`${name} => undef`)
  }

  // (#1922) Request-scoped `searchParams()`: bind `$searchParams` to an
  // empty-query reader via the lazy-loading factory (so the render script
  // needn't `use BarefootJS::SearchParams`). The conformance harness issues no
  // query string (the production Mojo plugin builds this from
  // `$c->req->query_params`), so `.get(k)` resolves to undef and the author's
  // `?? default` renders. Only when the component imports `searchParams`.
  if (importsSearchParams(ir.metadata)) {
    entries.push(`searchParams => BarefootJS->search_params('')`)
  }

  return { propsPerl: `{${entries.join(', ')}}`, userPropsPerl }
}

/**
 * (#checkbox) Collect `<propsObj>.<name>` accesses across a component's memos,
 * signal initializers, init statements, and template attribute expressions —
 * the inherited-attribute reads (`props.className`, `props.id`, `props.disabled`)
 * a SolidJS props-object component makes but that aren't enumerated in
 * `propsParams`. Used to declare matching stash variables.
 */
function collectPropsObjectAccesses(ir: ComponentIR, propsObj: string): Set<string> {
  const out = new Set<string>()
  const re = new RegExp(`(?:^|[^\\w$.])${propsObj}\\.([A-Za-z_$][\\w$]*)`, 'g')
  const scan = (s: string | undefined): void => {
    if (!s) return
    for (const m of s.matchAll(re)) out.add(m[1])
  }
  for (const memo of ir.metadata.memos) scan(memo.computation)
  for (const sig of ir.metadata.signals) scan(sig.initialValue)
  for (const stmt of ir.metadata.initStatements ?? []) scan(stmt.body)
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    const el = node as { attrs?: Array<{ value?: { kind?: string; expr?: string } }>; children?: unknown[] }
    for (const attr of el.attrs ?? []) {
      if (attr.value?.kind === 'expression') scan(attr.value.expr)
    }
    for (const child of el.children ?? []) {
      const c = child as { element?: unknown }
      walk(c.element ?? child)
    }
  }
  walk(ir.root)
  return out
}


/**
 * The root's ssrDefaults as the production manifest carries them: through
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
  const defaults = manifestSsrDefaults(ir)
  const entries = Object.entries(defaults).map(([name, d]) => `${perlStringLiteral(name)} => ${ssrDefaultEntryToPerl(d)}`)
  const rest = ir.metadata.restPropsName
  return [
    `# Every declared prop, signal and memo is seeded by the production`,
    `# \`_derive_stash_from_defaults\` over the caller's props: an omitted prop is`,
    `# left out of them, never null-filled, so the seed decides — its default`,
    `# when it has one, \`UNDEF\` otherwise; an explicit \`null\` stays undef.`,
    `my %root_seed = BarefootJS::_derive_stash_from_defaults({${entries.join(', ')}}, ${toPerlLiteral(props ?? {})});`,
    ...(rest ? [`delete $root_seed{${perlStringLiteral(rest)}};`] : []),
    `$props = { %$props, %root_seed };`,
    '',
  ].join('\n')
}

/**
 * Serialise a single `SsrDefault` entry to a Perl hashref literal, VERBATIM
 * — `value` / `propName` / `isRestProps` intact, exactly the shape
 * `BarefootJS::_derive_stash_from_defaults` expects. Do NOT flatten to a
 * bare `value` here: that was the #2524 SSR-half bug — a flattened entry
 * has nothing left for the propName-aware resolution to read, so an aliased
 * destructured prop's caller-facing key is silently dropped.
 */
function ssrDefaultEntryToPerl(d: SsrDefault): string {
  // A prop with no default has no `value`; the runtime reads it as undef.
  const parts: string[] = 'value' in d ? [`value => ${toPerlLiteral(d.value)}`] : []
  if (d.propName !== undefined) parts.push(`propName => ${perlStringLiteral(d.propName)}`)
  if (d.isRestProps) parts.push(`isRestProps => 1`)
  return `{${parts.join(', ')}}`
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
  // JS booleans → Mojo::JSON sentinel objects so `BarefootJS::spread_attrs`
  // can detect them via `ref()` and apply boolean-attr semantics
  // (true → bare attribute, false → omitted). Emitting plain Perl
  // 0/1 would conflate genuine numeric values with booleans and
  // turn `disabled: false` into `disabled="0"` (#1413 review).
  if (typeof value === 'boolean') return value ? 'Mojo::JSON::true' : 'Mojo::JSON::false'
  if (value instanceof Date) {
    // A Date prop crosses the language boundary as its ISO-8601 string —
    // the shared `date()` runtime helper (#2274/#2288) accepts an ISO
    // string as well as a native Perl date type. MUST come before the
    // generic `value && typeof value === 'object'` branch below, which
    // would otherwise `Object.entries()` a Date's (non-enumerable)
    // internals into an empty hashref literal, silently erasing the value.
    return perlStringLiteral(value.toISOString())
  }
  // Array → Perl arrayref literal, recursing so element types are
  // serialised correctly. Previously this returned the literal `[]`
  // — fine when the only caller was the spread-bag initial-value
  // path (which never carried array shapes), but loses the contents
  // for #1448's method fixtures where `items: ['a', 'b', 'c']`
  // needs to reach the template as `['a', 'b', 'c']`, not an empty
  // arrayref.
  if (Array.isArray(value)) {
    return `[${value.map(toPerlLiteral).join(', ')}]`
  }
  // Plain object → Perl hashref literal. Used by the spread-bag
  // signal initial values (#1407 follow-up). Keys are quoted as
  // Perl strings (escaped via `perlStringLiteral` so values
  // containing `\` or `'` round-trip safely); values recurse so
  // nested-but-simple shapes still work.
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
 * (templates + `manifest.json`), then calls `bf->island(componentName, props)`
 * once per call from a Mojolicious controller whose renderer reads that
 * directory, and returns each call's HTML.
 */
export async function renderMojoIslands(options: RenderIslandsOptions): Promise<string[]> {
  if (!(await isPerlAvailable())) {
    throw new PerlNotAvailableError('perl with Mojolicious not found — skipping Mojo rendering')
  }
  const tempDir = resolve(RENDER_TEMP_DIR, `mojo-island-${Date.now()}-${Math.random().toString(36).slice(2)}`)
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
use lib ${perlStringLiteral(LIB_DIR)};
use lib ${perlStringLiteral(PERL_CORE_LIB_DIR)};
use Mojolicious;
use Mojo::File qw(path);
use Mojo::JSON qw(decode_json encode_json);
my $dir = ${perlStringLiteral(tempDir)};
my $calls = decode_json(path("$dir/calls.json")->slurp);
my $app = Mojolicious->new;
$app->log->level('fatal');
$app->plugin('BarefootJS' => { manifest_path => "$dir/manifest.json" });
$app->renderer->paths([$dir]);
my $c = $app->build_controller;
my $bf = $c->bf;
my @out = map { "" . $bf->island(${perlStringLiteral(options.componentName)}, %$_) } @$calls;
binmode STDOUT;
print encode_json([@out]);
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
