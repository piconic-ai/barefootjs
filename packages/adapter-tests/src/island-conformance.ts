/**
 * Island conformance: a compiled component rendered with the runtime's
 * `island(name, props)` from a template the app owns (partial adoption)
 * must render what the component renders on its own, as its own hydration
 * root, with a fresh scope id per call.
 *
 * The project an island resolves against is built the way `vite build`
 * builds it: every fixture source file compiled with the adapter under test,
 * its templates laid out at the paths the Vite plugin writes, and the build
 * manifest made by the plugin's own `buildManifestEntry`. Each adapter's
 * `renderIslands` writes that project out, runs a host script that calls its
 * runtime's `island(componentName, props)` once per entry of `calls`, and
 * returns each call's HTML.
 *
 * The cases reuse fixtures whose reference HTML (`expectedHtml`) is already
 * the cross-adapter contract, picked for the parts of `island` a normal
 * render does not exercise:
 *
 * - `default-props`: caller props reach the template and `bf-p`;
 * - `counter-buttons`: a child imported from another source file renders
 *   with no hand-registered renderer;
 * - `toggle-shared`: the island is not its file's first export (the
 *   manifest row's top-level fields are `ToggleItem`'s), and its template
 *   renders loop rows of that sibling.
 */

import { describe, test, expect } from 'bun:test'
import type { ComponentIR, TemplateAdapter } from '../../jsx/src/types'
import { buildManifestEntry, type ManifestEntry } from '../../vite/src/component-manifest'
import { perComponentRelPath, withExtension } from '../../vite/src/paths'
import { compileFixtureJSX, registerFixtureSiblingShapes } from './harness-program'
import { normalizeHTML, stripConditionalMarkersForCrossAdapter } from './html-normalize'
import { fixture as defaultProps } from '../fixtures/default-props'
import { fixture as counterButtons } from '../fixtures/counter-buttons'
import { fixture as toggleShared } from '../fixtures/toggle-shared'

/** The source directory the project's files are laid out under. */
const COMPONENTS_DIR = '/components'

/** One compiled source file of an island project. */
export interface IslandSourceFile {
  /** Path relative to the components directory (`Toggle.tsx`). */
  relPath: string
  /** The adapter's compile output for it. */
  files: ReadonlyArray<{ path: string; content: string; type: string; componentName?: string }>
  /** One IR per component the file defines. */
  irs: ComponentIR[]
}

/** A fixture compiled the way `vite build` compiles an app. */
export interface IslandProject {
  /** Every compiled source file. */
  sources: IslandSourceFile[]
  /**
   * Template files keyed by the path the Vite plugin writes them to,
   * relative to the templates directory (`Toggle.jinja`, `button.jinja`).
   */
  templates: Record<string, string>
  /** `manifest.json` as the Vite plugin writes it. */
  manifest: Record<string, ManifestEntry>
}

export interface RenderIslandsOptions {
  project: IslandProject
  /**
   * The fixture's sources, for a runtime whose `island` takes the props its
   * generated constructor builds rather than a manifest lookup (Go): its
   * renderer compiles them into its own render program.
   */
  source: string
  components?: Record<string, string>
  adapter: TemplateAdapter
  /** The component every call renders (the TSX export name). */
  componentName: string
  /** One props object per `island(componentName, props)` call. */
  calls: Array<Record<string, unknown>>
}

/**
 * Renders `calls.length` islands of one component through the runtime's
 * `island` API and returns each call's HTML, in call order.
 */
export type IslandRenderer = (options: RenderIslandsOptions) => Promise<string[]>

export interface IslandCase {
  id: string
  source: string
  components?: Record<string, string>
  componentName?: string
  props?: Record<string, unknown>
  expectedHtml: string
}

function withoutInstanceId(props: Record<string, unknown>): Record<string, unknown> {
  const { __instanceId: _, ...rest } = props
  return rest
}

export const islandCases: ReadonlyArray<IslandCase> = [defaultProps, counterButtons, toggleShared].map(f => ({
  id: f.id,
  source: f.source,
  components: f.components,
  componentName: f.componentName,
  // `__instanceId` pins a shared fixture's root id for the reference
  // render; an app calling `island` never passes it.
  props: f.props ? withoutInstanceId(f.props as Record<string, unknown>) : undefined,
  expectedHtml: f.expectedHtml!,
}))

export type IslandCaseId = 'default-props' | 'counter-buttons' | 'toggle-shared'

/**
 * Compile `source` (named after its component, as an app names it) and its
 * sibling `components` with `adapter`, and lay the result out as the Vite
 * plugin does. Throws on a compile error.
 */
export function buildIslandProject(
  adapter: TemplateAdapter,
  source: string,
  components: Record<string, string> | undefined,
  componentName: string,
): IslandProject {
  const siblings = Object.entries(components ?? {}).map(([name, src]) => [name.replace(/^\.\//, ''), src] as const)
  if (components) registerFixtureSiblingShapes(adapter, components, { siblingTemplatesRegistered: true })
  const entries: Array<readonly [string, string]> = [[`${componentName}.tsx`, source], ...siblings]

  const sources: IslandSourceFile[] = []
  const templates: Record<string, string> = {}
  const manifest: Record<string, ManifestEntry> = {}
  for (const [relPath, src] of entries) {
    const result = compileFixtureJSX(src, relPath, {
      adapter,
      outputIR: true,
      siblingTemplatesRegistered: siblings.length > 0,
    })
    const errors = result.errors.filter(e => e.severity === 'error')
    if (errors.length > 0) {
      throw new Error(`Compilation errors in ${relPath}:\n${errors.map(e => e.message).join('\n')}`)
    }
    const irs = result.files.filter(f => f.type === 'ir').map(f => JSON.parse(f.content) as ComponentIR)
    sources.push({ relPath, files: result.files, irs })
    for (const f of result.files) {
      if (f.type !== 'markedTemplate') continue
      const out =
        adapter.templatesPerComponent && f.componentName
          ? perComponentRelPath(relPath, f.componentName, adapter.extension)
          : withExtension(relPath, adapter.extension)
      templates[out] = f.content
    }
    const built = buildManifestEntry(result, `${COMPONENTS_DIR}/${relPath}`, [COMPONENTS_DIR], adapter)
    if (built) manifest[built.manifestKey] = built.entry
  }
  return { sources, templates, manifest }
}

/**
 * The component a fixture renders: its explicit `componentName`, else the
 * default export, else the first exported component (the jsx-runner rule).
 */
export function islandComponentName(adapter: TemplateAdapter, c: IslandCase): string {
  if (c.componentName) return c.componentName
  const result = compileFixtureJSX(c.source, 'component.tsx', { adapter, outputIR: true })
  const irs = result.files.filter(f => f.type === 'ir').map(f => JSON.parse(f.content) as ComponentIR)
  const ir = irs.find(i => i.metadata.hasDefaultExport) ?? irs.find(i => i.metadata.isExported) ?? irs[0]
  if (!ir) throw new Error(`[${c.id}] no component in source`)
  return ir.metadata.componentName
}

/** The value of `attr` on the first element of `html`. */
function rootAttr(html: string, attr: string): string | null {
  const open = /<[a-zA-Z][^>]*>/.exec(html.replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/, ''))
  if (!open) return null
  const m = new RegExp(`\\s${attr}=(?:"([^"]*)"|'([^']*)')`).exec(open[0])
  return m ? (m[1] ?? m[2] ?? '') : null
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#0*34;|&#[xX]0*22;|&quot;/g, '"')
    .replace(/&#0*39;|&#[xX]0*27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/**
 * An island's HTML in the reference's terms: its fresh root id (and every
 * id derived from it, `<root>_sN`) rewritten to the reference render's root
 * id (`test`, `Toggle_test`), then normalized like any conformance render.
 */
function normalizeIsland(html: string, rootId: string, referenceRootId: string): string {
  const escaped = rootId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rebased = html.replace(new RegExp(`(["'~])${escaped}(?=["_])`, 'g'), `$1${referenceRootId}`)
  return stripConditionalMarkersForCrossAdapter(normalizeHTML(rebased))
}

export interface RunIslandConformanceOptions {
  name: string
  factory: () => TemplateAdapter
  /** `null`: the adapter's runtime has no `island` API (stated, not omitted). */
  renderIslands: IslandRenderer | null
  skip?: ReadonlySet<IslandCaseId>
  onRenderError?: (err: Error, caseId: string) => boolean
}

export function runIslandConformance(options: RunIslandConformanceOptions): void {
  const { renderIslands } = options
  if (renderIslands === null) return
  describe(`${options.name} island conformance`, () => {
    for (const c of islandCases) {
      const run = options.skip?.has(c.id as IslandCaseId) ? test.skip : test
      run(`[${c.id}] island(name, props) renders the component as its own root`, async () => {
        const adapter = options.factory()
        const componentName = islandComponentName(options.factory(), c)
        const project = buildIslandProject(adapter, c.source, c.components, componentName)
        const props = c.props ?? {}
        let htmls: string[]
        try {
          htmls = await renderIslands({
            project,
            source: c.source,
            components: c.components,
            adapter: options.factory(),
            componentName,
            calls: [structuredClone(props), structuredClone(props)],
          })
        } catch (err) {
          if (options.onRenderError?.(err as Error, c.id)) return
          throw err
        }
        expect(htmls).toHaveLength(2)

        const ids = htmls.map(h => rootAttr(h, 'bf-s'))
        for (const id of ids) {
          // A fresh `<Name>_<suffix>` root per call.
          expect(id).toMatch(new RegExp(`^${componentName}_[A-Za-z0-9]+$`))
        }
        expect(ids[0]).not.toBe(ids[1])

        for (const [i, html] of htmls.entries()) {
          // A hydration root: no host link.
          expect(rootAttr(html, 'bf-h')).toBeNull()
          // `bf-p` is the caller's props.
          const bfp = rootAttr(html, 'bf-p')
          if (Object.keys(props).length > 0) {
            expect(bfp).not.toBeNull()
            expect(JSON.parse(decodeEntities(bfp!))).toEqual(props)
          }
          // The same markup the component renders on its own.
          expect(normalizeIsland(html, ids[i]!, rootAttr(c.expectedHtml, 'bf-s') ?? 'test')).toBe(
            stripConditionalMarkersForCrossAdapter(normalizeHTML(c.expectedHtml)),
          )
        }
      })
    }
  })
}
