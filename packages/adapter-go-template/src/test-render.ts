/**
 * Go Template test renderer
 *
 * Compiles JSX source with GoTemplateAdapter and renders to HTML via `go run`.
 * Used by adapter-tests conformance runner.
 */

import { compileFixtureJSX, registerFixtureSiblingShapes } from '@barefootjs/adapter-tests/harness-program'
import type { TemplateAdapter, ComponentIR, IRNode, IRLoop, AttrValue, ParsedExpr } from '@barefootjs/jsx'
import { GoTemplateAdapter } from './adapter/go-template-adapter.ts'
import { deduplicateGoTypes } from './go-types.ts'
import { capitalizeFieldName, goFieldNameForKey } from './adapter/lib/go-naming.ts'
import { goItemAccessor, loopKeyToGoRowExpr, rowItemPath, type LoopRowBinding, type LoopRowShape } from './adapter/lib/loop-row-path.ts'
import { allocateRowsFields, rowsFieldSiteKey } from './adapter/lib/nested-rows-field.ts'
import { findNestedComponents } from './adapter/analysis/component-tree.ts'
import { restBagField as restBagFieldOf, type NestedComponentInfo } from './adapter/lib/types.ts'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RenderIslandsOptions } from '@barefootjs/adapter-tests'

const RENDER_TEMP_DIR = resolve(import.meta.dir, '../.render-temp')
const GO_RUNTIME_DIR = resolve(import.meta.dir, '../runtime')

export class GoNotAvailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GoNotAvailableError'
  }
}

let _goAvailable: boolean | null = null
async function isGoAvailable(): Promise<boolean> {
  if (_goAvailable !== null) return _goAvailable
  try {
    // If the caller pinned GOTOOLCHAIN to a specific version, run
    // `go version` under it — `go` itself respects GOTOOLCHAIN and
    // will auto-fetch the requested toolchain. This means the
    // availability probe reports the *effective* version, not the
    // system Go.
    const env = { ...process.env, GOTOOLCHAIN: process.env.GOTOOLCHAIN ?? 'local' }
    const proc = Bun.spawn(['go', 'version'], { stdout: 'pipe', stderr: 'pipe', env })
    const stdout = await new Response(proc.stdout).text()
    await proc.exited
    if (proc.exitCode !== 0) { _goAvailable = false; return false }

    // Check Go version is sufficient (go.mod requires 1.25+)
    const match = stdout.match(/go(\d+)\.(\d+)/)
    if (match) {
      const major = parseInt(match[1], 10)
      const minor = parseInt(match[2], 10)
      _goAvailable = major > 1 || (major === 1 && minor >= 25)
    } else {
      _goAvailable = false
    }
  } catch {
    _goAvailable = false
  }
  return _goAvailable
}

export interface RenderOptions {
  /** JSX source code */
  source: string
  /** Template adapter to use */
  adapter: TemplateAdapter
  /** Props to inject (optional) */
  props?: Record<string, unknown>
  /** Additional component files (filename → source) */
  components?: Record<string, string>
  /**
   * Pre-compiled child SSR modules (import specifier → path) — consumed
   * by the Hono renderer; here only the KEYS matter (#1896): they carry
   * EVERY specifier a sibling is reachable by (`@ui/components/ui/icon`
   * and `../icon`), whereas `components` keys carry one per sibling, so
   * the sibling-import recognition uses both.
   */
  componentModules?: Record<string, string>
  /**
   * Explicit component to render when `source` declares multiple
   * exports (e.g. `ReactiveProps.tsx` → `PropsReactivityComparison`).
   * Mirrors the Hono reference's `componentName`; omitted for
   * single-export fixtures, which fall back to the default/first export.
   */
  componentName?: string
  /**
   * Island mode: instead of executing the template once, the render program
   * calls `Renderer.Island(componentName, props, islands)` this many times
   * on the constructor-built props and prints the results as a JSON array.
   */
  islandCalls?: number
}

/**
 * The root scope id the harness names: a string `__instanceId`, `null` when the
 * runtime is to mint it (a root a host places), else `test`.
 */
function harnessRootScopeId(instanceId: unknown): string | null {
  if (instanceId === null) return null
  return typeof instanceId === 'string' ? instanceId : 'test'
}

/** The Go call that assigns the render's scope ids, minting the root's unless the harness names it. */
function assignScopesCall(rootScopeId: string | null): string {
  return rootScopeId === null
    ? 'bf.AssignScopes(&props, scopes)'
    : `bf.AssignScopesAs(&props, scopes, ${JSON.stringify(rootScopeId)})`
}

export async function renderGoTemplateComponent(options: RenderOptions): Promise<string> {
  const { source, adapter, props, components, componentModules, componentName: requestedName, islandCalls } = options

  if (!adapter.generateTypes) {
    throw new Error('Go Template adapter must implement generateTypes()')
  }

  // Compile child components first, keeping per-component template defines /
  // type blocks keyed by component name. A child *file* can export many
  // components (e.g. `../icon` exports 30+ icons); only the ones the parent
  // transitively references are emitted into the combined unit. Emitting all
  // of them concatenates dead components whose own codegen may not compile
  // (e.g. `ChevronDownIcon`'s `strokePaths['chevron-down']` lowers to an
  // invalid `{{.StrokePaths.Chevron-down}}` field reference), which would
  // break the whole template parse even though the parent never uses them.
  // (#checkbox)
  interface ChildComponentArtifacts {
    defines: string[]
    typeBlock: string | null
    dependencies: string[]
  }
  const childArtifacts = new Map<string, ChildComponentArtifacts>()
  // Import specifiers the harness holds child sources for — recognised as
  // sibling imports alongside relative ones (see
  // `collectImportedComponentNames`).
  const childSpecifiers = new Set([
    ...Object.keys(components ?? {}),
    ...Object.keys(componentModules ?? {}),
  ])
  if (components) {
    // Two passes (#1896): a child file may itself render a component from a
    // *sibling* child file (data-table's `checkbox` renders `<CheckIcon
    // data-slot=.../>` from `icon`). `generateTypes` routes such non-param
    // attributes through the target's registered shape, so EVERY child's
    // shape must be registered before ANY child's types are generated —
    // otherwise processing order decides whether the attribute lands in
    // the rest bag or becomes an invalid hyphenated Go field. The child
    // files' own compiles below read those shapes too (`mid.tsx` renders
    // `<Tag>` from `tag.tsx`), so they are registered from a first compile
    // of every child before any of them compiles for real (#3753).
    registerFixtureSiblingShapes(adapter, components)
    const compiledChildIrs: Array<{ ir: ComponentIR; defines: Map<string, string> }> = []
    for (const [filename, childSource] of Object.entries(components)) {
      const childResult = compileFixtureJSX(childSource, filename, { adapter, outputIR: true })
      const childErrors = childResult.errors.filter(e => e.severity === 'error')
      if (childErrors.length > 0) {
        throw new Error(`Compilation errors in ${filename}:\n${childErrors.map(e => e.message).join('\n')}`)
      }
      const childTemplate = childResult.files.find(f => f.type === 'markedTemplate')
      if (!childTemplate) throw new Error(`No marked template for ${filename}`)
      const defineBlocks = splitTemplateDefines(childTemplate.content)

      const childIrFiles = childResult.files.filter(f => f.type === 'ir')
      for (const childIrFile of childIrFiles) {
        const childIR = JSON.parse(childIrFile.content) as ComponentIR
        compiledChildIrs.push({ ir: childIR, defines: defineBlocks })
      }
    }
    for (const { ir: childIR, defines } of compiledChildIrs) {
      const name = childIR.metadata.componentName
      let typeBlock: string | null = adapter.generateTypes!(childIR)
      if (typeBlock) {
        // Strip package declaration and imports — will be merged into main types
        typeBlock = typeBlock.replace(/^package \w+\n*/, '')
        typeBlock = typeBlock.replace(/import\s*\([^)]*\)\n*/g, '')
        typeBlock = typeBlock.replace(/\t"math\/rand"\n/g, '')
        typeBlock = typeBlock.trim()
      }
      childArtifacts.set(name, {
        defines: [...defines]
          .filter(([key]) => key === name || key.startsWith(`${name}__`))
          .map(([, block]) => block),
        typeBlock,
        dependencies: [
          ...collectImportedComponentNames(childIR, childSpecifiers),
          ...Array.from(componentReferences(childIR.root)).filter(ref => defines.has(ref)),
        ],
      })
    }
  }

  // Compile parent source. `siblingTemplatesRegistered: Boolean(components)`
  // matches this harness's real behavior — every sibling child template is concatenated
  // into `tmplContent` and parsed onto one `*template.Template` instance
  // below, so a loop-body cross-template call resolves at render time (#2205).
  const result = compileFixtureJSX(source, 'component.tsx', {
    adapter,
    outputIR: true,
    siblingTemplatesRegistered: Boolean(components),
  })

  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compilation errors:\n${errors.map(e => e.message).join('\n')}`)
  }

  const templateFile = result.files.find(f => f.type === 'markedTemplate')
  if (!templateFile) throw new Error('No marked template in compile output')

  // Collect every IR emitted from the parent source. Single-component
  // files yield one file; multi-component files yield one per component
  // (#1297). Pick the entry-point IR — default export wins, else the
  // first inline-exported component, else the first IR.
  const irFiles = result.files.filter(f => f.type === 'ir')
  if (irFiles.length === 0) throw new Error('No IR output (set outputIR: true)')
  // The loop-row caller inputs below are read off the same view codegen uses.
  const irs = irFiles.map(f => {
    const parsed = JSON.parse(f.content) as ComponentIR
    return adapter instanceof GoTemplateAdapter ? adapter.peelRowProps(parsed) : parsed
  })
  // Explicit `componentName` wins (multi-export sources pin which export
  // is the render target); otherwise default-export, then first inline-
  // exported, then first IR. Mirrors the Hono reference's selection so
  // multi-component fixtures (e.g. `ReactiveProps.tsx`) render the same
  // export across adapters.
  const ir =
    (requestedName ? irs.find(i => i.metadata.componentName === requestedName) : undefined) ??
    irs.find(i => i.metadata.hasDefaultExport) ??
    irs.find(i => i.metadata.isExported) ??
    irs[0]

  // (#checkbox) Register each in-source sibling's shape too, so a parent
  // rendering an inline sibling routes non-param attributes into the
  // sibling's rest bag (same fix as the auto-inferred `../<name>` children).
  for (const siblingIR of irs) registerChildShape(adapter, siblingIR)

  // (#checkbox) Resolve which child components the combined unit actually
  // needs: start from the entry component's cross-file imports, then close
  // transitively over each included child's imports and same-file calls. Components a child
  // *file* exports but nobody references are dropped (see comment at the
  // child-collection loop above).
  const reachableChildNames = new Set<string>()
  {
    // Seed from EVERY component of the parent source, not just the entry:
    // the siblings' type blocks are merged into the unit too, and their
    // constructors reference their own child components' Props types
    // (#1896 — dropdown-menu-demo's profile sibling uses SettingsIcon,
    // which the entry export never imports... the import list is per-file,
    // but per-IR metadata can differ after analysis; union them all).
    const queue = irs.flatMap(i => collectImportedComponentNames(i, childSpecifiers))
    while (queue.length > 0) {
      const name = queue.shift()!
      if (reachableChildNames.has(name)) continue
      const artifact = childArtifacts.get(name)
      if (!artifact) continue // not a compiled child (e.g. an in-source sibling)
      reachableChildNames.add(name)
      for (const dep of artifact.dependencies) queue.push(dep)
    }
  }
  const childTemplates: string[] = []
  const childTypeBlocks: string[] = []
  for (const name of reachableChildNames) {
    const artifact = childArtifacts.get(name)
    if (!artifact) continue
    childTemplates.push(...artifact.defines)
    if (artifact.typeBlock) childTypeBlocks.push(artifact.typeBlock)
  }

  // Generate types for the entry-point component first, then append
  // types for every sibling component in the same source file so the
  // generated `types.go` is self-contained (multi-component test
  // fixtures otherwise lose helper-component struct definitions).
  let goTypes = adapter.generateTypes(ir)
  if (!goTypes) throw new Error('generateTypes() returned null')

  // Replace package declaration to match main.go
  goTypes = goTypes.replace(/^package \w+/, 'package main')

  // Collect sibling-component type definitions (multi-component source).
  const siblingTypeBlocks: string[] = []
  for (const siblingIR of irs) {
    if (siblingIR === ir) continue
    let siblingTypes = adapter.generateTypes(siblingIR)
    if (!siblingTypes) continue
    siblingTypes = siblingTypes.replace(/^package \w+\n*/, '')
    siblingTypes = siblingTypes.replace(/import\s*\([^)]*\)\n*/g, '')
    siblingTypeBlocks.push(siblingTypes.trim())
  }

  // Merge entry + sibling + child type blocks through the same
  // `deduplicateGoTypes` helper `vite.ts`'s `combineGoTypes` uses. Duplicates arise in two
  // ways (#1896): a multi-component file emits its module-scope shared
  // types (a context-value struct, a data `type Payment = …`) once per
  // component IR — both across the entry source's own sibling exports
  // (data-table-demo's `Payment redeclared`) and across a child file's
  // components (radio-group's context value). The dedup helper re-inserts
  // type definitions at the top of its input, so the entry's
  // `package main` + import header is split off first and re-prepended.
  if (siblingTypeBlocks.length > 0 || childTypeBlocks.length > 0) {
    const headerMatch = goTypes.match(/^package main\n+import \([\s\S]*?\)\n+/)
    const header = headerMatch ? headerMatch[0] : ''
    const body = goTypes.slice(header.length)
    goTypes =
      header +
      deduplicateGoTypes(
        [body, ...siblingTypeBlocks, ...childTypeBlocks].join('\n\n'),
      )
  }

  // Sibling / child type blocks have their own `import (...)` stripped above
  // (their package decl + imports are merged into the entry component's
  // single `types.go` block). When a sibling's generated constructor uses a
  // standard-library symbol the entry component doesn't — e.g. CheckIcon's
  // `NewCheckIconProps` calls `fmt.Sprint(...)` for a `Record[key]` spread
  // lookup (#checkbox icon) — that import would be lost, producing
  // `undefined: fmt`. Re-add any such import to the entry component's import
  // block so the combined compilation unit resolves the symbol. Only `fmt`
  // is needed today; extend `MERGED_STDLIB_IMPORTS` if a future sibling pulls
  // in another stdlib package.
  goTypes = ensureMergedStdlibImports(goTypes)

  const componentName = ir.metadata.componentName
  // Concatenate all templates (child define blocks + parent)
  const template = [...childTemplates, templateFile.content].join('\n')

  // Build temp directory with Go files
  const tempDir = resolve(
    RENDER_TEMP_DIR,
    `go-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  await mkdir(tempDir, { recursive: true })

  try {
    // go.mod with replace directive pointing to local runtime
    const goMod = [
      'module render-temp',
      '',
      'go 1.25.6',
      '',
      'require github.com/barefootjs/runtime/bf v0.0.0',
      '',
      `replace github.com/barefootjs/runtime/bf => ${GO_RUNTIME_DIR}`,
    ].join('\n')
    await Bun.write(resolve(tempDir, 'go.mod'), goMod)

    // types.go — generated struct definitions
    await Bun.write(resolve(tempDir, 'types.go'), goTypes)

    // The template as its own file, embedded byte for byte (production
    // reads `.tmpl` files the same way, with `ParseFiles` / `ParseGlob`).
    // Not a Go raw string literal: the Go lexer discards every carriage
    // return inside one, and rejects a NUL, so a template whose static
    // text holds either would render differently here than in an app.
    await Bun.write(resolve(tempDir, 'template.tmpl'), template)

    // Build props initialization (typed against the generated Input struct so
    // an array-of-objects prop emits e.g. `[]ToggleSetting{…}`, not `[]any`).
    const propsInit = buildGoPropsInit(componentName, props, ir, goTypes)

    // The root's scope id: `__instanceId` names it when a string (shared
    // fixtures pin `<ComponentName>_test`; default 'test'), and a `null`
    // (`MINT_ROOT_PROPS`) asks the runtime to mint it, as it does for a root a
    // host places (no call path, occurrence number from the render's scope set).
    // A Go host cannot name an id, so naming one is this harness's own feature.
    const rootScopeId = harnessRootScopeId(props?.__instanceId)

    // (#2209 part 2) The route handler's part of the child-component-loop
    // contract: `inputLines` complete the caller's Input before the
    // constructor runs, `propsLines` fill a handler-populated Props slice
    // after it — see buildDynamicChildLoopSeeding's docstring.
    const { inputLines, propsLines } = buildDynamicChildLoopSeeding(ir, template, goTypes, props)

    // main.go — render program
    const mainGo = `package main

import (
	_ "embed"
	"encoding/json"
	"html/template"
	"os"

	bf "github.com/barefootjs/runtime/bf"
)

// Silence unused import for bf if only FuncMap is used
var _ = bf.FuncMap

// Used only by the island mode below.
var _ = json.Marshal

// Merge StreamingFuncMap into the base FuncMap so fixtures using
// <Async> (which compiles to a bfAsyncBoundary call) can be parsed
// by the test harness. See packages/adapter-go-template/runtime/streaming.go
// for the recommended merge recipe.
func bfTestFuncMap() template.FuncMap {
	funcMap := bf.FuncMap()
	for k, v := range bf.StreamingFuncMap() {
		funcMap[k] = v
	}
	return funcMap
}

//go:embed template.tmpl
var tmplContent string

func main() {
	// Two-step Funcs: bf_tmpl (children defines, #1896) needs a closure
	// over the same template set the defines are parsed into.
	root := template.New("").Funcs(bfTestFuncMap())
	root = root.Funcs(bf.TemplateFuncMap(root))
	tmpl := template.Must(root.Parse(tmplContent))
	// The caller's Input: the fixture's props, plus any child-component loop
	// rows a route handler derives from them (buildDynamicChildLoopSeeding's
	// inputLines). The generated constructor then builds every row it owns —
	// nothing below overwrites what it computed.
	in := ${componentName}Input{
${propsInit}
	}
${inputLines.length > 0 ? inputLines.join('\n') + '\n' : ''}	props := New${componentName}Props(in)
	// Mirrors production's Renderer.renderComponentInto (bf.go), which marks
	// the top-level component so BfPropsAttr emits bf-p: this harness calls
	// tmpl.ExecuteTemplate directly instead of going through Renderer, so
	// nothing else sets this flag. Without it every fixture's bf-p attribute
	// is silently absent regardless of what the adapter itself does.
	props.BfIsRoot = true
	// Also mirrors renderComponentInto's portal-collector wiring: a real
	// app gets this via Renderer.Render/RenderFragment, but this harness
	// calls tmpl.ExecuteTemplate directly. Without a live, RECURSIVELY
	// propagated collector here, both the explicit <Portal> component's
	// .Portals.Add and the ref-callback SSR-portal pattern's
	// .Portals.AddElement (#3119) would call a method on a nil
	// *bf.PortalCollector for any portal-owning element that isn't a
	// DIRECT field of the top-level Props struct (which is the common
	// case — DialogOverlay/DialogContent live inside Dialog, itself a
	// child of the page's own demo component). Safe either way (both are
	// nil-receiver-safe, runtime/bf.go) but silent: every portal fixture
	// would render as if it had no portal content at all. bf.PropagatePortals
	// is the exported (capital P) twin of renderComponentInto's own
	// unexported recursive propagation, provided for exactly this
	// direct-ExecuteTemplate harness shape.
	portalCollector := bf.NewPortalCollector()
	bf.PropagatePortals(&props, portalCollector)
${propsLines.length > 0 ? propsLines.join('\n') + '\n' : ''}	// Likewise the scope ids: renderComponentInto assigns every id of the
	// tree from its position, against the render's scope set, once the tree is
	// built (the route handler's rows above included).
	scopes := bf.NewScopeSet()
	if err := ${assignScopesCall(rootScopeId)}; err != nil {
		os.Stderr.WriteString("scope error: " + err.Error() + "\\n")
		os.Exit(1)
	}
	// Also renderComponentInto's, and after the ids: what a server component's
	// template reads (its host link, #4100) follows from the host link the walk
	// assigned. No script collector, as in the rest of this harness.
	bf.PropagateServer(&props, nil)
${islandMainGo(componentName, islandCalls)}	if err := tmpl.ExecuteTemplate(os.Stdout, "${componentName}", props); err != nil {
		os.Stderr.WriteString("template error: " + err.Error() + "\\n")
		os.Exit(1)
	}
	// Outlet: mirrors an app's own layout placing <BfPortals/> (Hono) /
	// {{.Portals.Render}} (Go) right after the component root, near
	// </body> — the collected portal content (both the explicit <Portal>
	// component's wrapped entries and the ref-callback SSR-portal
	// pattern's unwrapped elements, #3119) is otherwise collected but
	// never emitted anywhere, since this harness renders no layout at all.
	os.Stdout.WriteString(string(portalCollector.Render()))
}
`
    await Bun.write(resolve(tempDir, 'main.go'), mainGo)

    // Check if Go is available
    if (!await isGoAvailable()) {
      throw new GoNotAvailableError('go command not found — skipping Go Template rendering')
    }

    // Build into the temp dir, then run the binary. Not `go run .`: since Go
    // 1.24 it caches every linked executable in GOCACHE, and each fixture's
    // main.go is unique, so a full conformance run used to leave several GB of
    // never-reused binaries behind. `go build -o` caches only the compiled
    // packages; the binary lives in tempDir and goes with it in `finally`.
    // GOTOOLCHAIN=local prevents Go from downloading a newer toolchain
    // when go.mod specifies a patch version newer than the installed one.
    // Honour a caller-supplied GOTOOLCHAIN env var so CI / dev environments
    // with an older system Go can opt into Go's auto-download behaviour
    // (e.g. `GOTOOLCHAIN=go1.25.6 bun test`).
    const env = { ...process.env, GOTOOLCHAIN: process.env.GOTOOLCHAIN ?? 'local' }
    const binPath = resolve(tempDir, 'render')
    // `-s -w` skips writing the symbol table and DWARF, which this run-once
    // binary never reads (~0.37 s → ~0.28 s per build, measured in #3671).
    // Panic traces still carry file:line, which come from pclntab, not DWARF.
    const build = await spawnCollect(['go', 'build', '-ldflags=-s -w', '-o', binPath, '.'], tempDir, env)
    if (build.exitCode !== 0) {
      throw new Error(`go build failed (exit ${build.exitCode}):\n${build.stderr}${typesGoContext(build.stderr, goTypes)}`)
    }
    const run = await spawnCollect([binPath], tempDir, env)
    if (run.exitCode !== 0) {
      throw new Error(`go render program failed (exit ${run.exitCode}):\n${run.stderr}`)
    }

    return run.stdout
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

async function spawnCollect(
  cmd: string[],
  cwd: string,
  env: Record<string, string | undefined>,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const proc = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe', env })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { stdout, stderr, exitCode: await proc.exited }
}

/**
 * The offending `types.go` lines (with two lines of context) for each
 * `./types.go:NN` the compiler reported — the temp dir is deleted in
 * `finally`, so without this the merged unit that actually failed is
 * unrecoverable (#1896 debugging aid).
 */
function typesGoContext(stderr: string, goTypes: string): string {
  const typeLines = goTypes.split('\n')
  const context: string[] = []
  const seen = new Set<number>()
  for (const m of stderr.matchAll(/\.\/types\.go:(\d+)/g)) {
    const n = Number(m[1])
    for (let i = Math.max(1, n - 2); i <= Math.min(typeLines.length, n + 2); i++) {
      if (seen.has(i)) continue
      seen.add(i)
      context.push(`${i === n ? '>' : ' '} types.go:${i}: ${typeLines[i - 1]}`)
    }
  }
  return context.length > 0 ? `\n${context.join('\n')}` : ''
}

/**
 * Split a marked-template file's content into per-component `{{define "X"}}…
 * {{end}}` blocks, keyed by component name. A child file that exports multiple
 * components yields one entry per component so the harness can emit only the
 * referenced ones (#checkbox). Non-define preamble (e.g. `export type {...}`)
 * is ignored — it isn't valid Go template text and the entry component carries
 * its own.
 */
function splitTemplateDefines(content: string): Map<string, string> {
  const out = new Map<string, string>()
  // Block actions that open a scope closed by `{{end}}`. A `{{define}}` body
  // can contain nested `{{if}}` / `{{range}}` / `{{with}}` / `{{block}}`, so a
  // non-greedy `.*?{{end}}` would stop at the first inner `{{end}}`. Track
  // nesting depth and capture from each `{{define}}` to its matching `{{end}}`.
  const actionRe = /\{\{[-\s]*(define|if|range|with|block|end)\b/g
  let m: RegExpExecArray | null
  let openName: string | null = null
  let openStart = 0
  let depth = 0
  while ((m = actionRe.exec(content)) !== null) {
    const kw = m[1]
    if (kw === 'end') {
      if (openName !== null) {
        depth--
        if (depth === 0) {
          // Extend to the close of this `{{...end...}}` action.
          const closeIdx = content.indexOf('}}', m.index)
          const end = closeIdx === -1 ? content.length : closeIdx + 2
          out.set(openName, content.slice(openStart, end))
          openName = null
        }
      }
      continue
    }
    if (kw === 'define' && openName === null) {
      const nameMatch = content.slice(m.index).match(/^\{\{[-\s]*define\s+"([^"]+)"/)
      openName = nameMatch ? nameMatch[1] : null
      openStart = m.index
      depth = 1
      continue
    }
    // Any opening action while inside a define deepens the nesting.
    if (openName !== null) depth++
  }
  return out
}

function* propComponentReferences(props: readonly { value: AttrValue }[]): Generator<string> {
  for (const { value } of props) {
    if (value.kind === 'jsx-children') {
      for (const child of value.children) yield* componentReferences(child)
    }
  }
}

/** Same-file calls have no import declaration. Read their names from the rendered IR. */
function* componentReferences(node: IRNode): Generator<string> {
  if ('children' in node) {
    for (const child of node.children) yield* componentReferences(child)
  }
  switch (node.type) {
    case 'component':
      yield node.name
      yield* propComponentReferences(node.props)
      break
    case 'conditional':
      yield* componentReferences(node.whenTrue)
      yield* componentReferences(node.whenFalse)
      break
    case 'if-statement':
      yield* componentReferences(node.consequent)
      if (node.alternate) yield* componentReferences(node.alternate)
      break
    case 'async':
      yield* componentReferences(node.fallback)
      break
    case 'loop':
      yield* loopReferences(node)
      break
  }
}

function* loopReferences(node: IRLoop): Generator<string> {
  for (const call of [node.childComponent, ...(node.nestedComponents ?? [])]) {
    if (!call) continue
    yield call.name
    yield* propComponentReferences(call.props)
    for (const child of call.children) yield* componentReferences(child)
  }
  const segments = [...(node.preamble?.segments ?? []), ...(node.flatMapCallback?.segments ?? [])]
  for (const segment of segments) {
    if (segment.kind === 'jsx') yield* componentReferences(segment.ir)
  }
}

/**
 * Component names a component IR imports from sibling source files — i.e.
 * non-type imports from relative (`./` / `../`) specifiers, plus any
 * specifier the harness was explicitly handed a child source for
 * (`childSpecifiers`, the `components` map keys). The latter is how
 * demo-corpus roots reach their children: they import primitives through
 * the `@ui/components/ui/<name>` alias (#1467), which the relative-only
 * test would silently drop — emitting a parent that references
 * `New<Child>Props` without the child's type block. Used to compute the
 * transitive set of child components the combined Go unit needs.
 */
function collectImportedComponentNames(
  ir: ComponentIR,
  childSpecifiers?: ReadonlySet<string>,
): string[] {
  const names: string[] = []
  for (const imp of ir.metadata.imports ?? []) {
    if (imp.isTypeOnly) continue
    if (!imp.source.startsWith('.') && !childSpecifiers?.has(imp.source)) continue
    for (const spec of imp.specifiers ?? []) {
      if (spec.isNamespace) continue
      // #2822: push `spec.name` (the child's own declared name), not
      // `spec.alias ?? spec.name` — `childArtifacts` is keyed by each
      // child's declared name, not the caller-local JSX/import binding.
      names.push(spec.name)
    }
  }
  return names
}

/**
 * Register a child/sibling component's cross-component shape on the adapter
 * when it supports the `registerChildComponentShape` hook (Go template). A
 * no-op on adapters without it. Lets the parent's static-child-init codegen
 * route a non-param attribute into the child's rest bag (#checkbox).
 */
function registerChildShape(adapter: TemplateAdapter, ir: ComponentIR): void {
  const hook = (adapter as { registerChildComponentShape?: (ir: ComponentIR) => void })
    .registerChildComponentShape
  if (typeof hook === 'function') hook.call(adapter, ir)
}

/**
 * Standard-library packages that a merged sibling/child type block may
 * reference but the entry component's own import block omits. Each entry maps
 * the import path to a `<pkg>.` usage probe.
 */
const MERGED_STDLIB_IMPORTS: Array<{ path: string; usage: RegExp }> = [
  { path: 'fmt', usage: /\bfmt\./ },
  // A child whose constructor bakes static JSX children references
  // `template.HTML(...)` (#1896 — the `command` demo's Kbd child); the
  // entry component may not use html/template itself.
  { path: 'html/template', usage: /\btemplate\.HTML\(/ },
]

/**
 * Ensure any standard-library import a merged sibling/child block needs is
 * present in the entry component's `import (...)` block. Sibling/child blocks
 * have their own imports stripped during merge, so a symbol they reference
 * (e.g. `fmt.Sprint`) is otherwise `undefined` in the combined unit.
 */
function ensureMergedStdlibImports(goTypes: string): string {
  const importMatch = goTypes.match(/import\s*\(([^)]*)\)/)
  if (!importMatch) return goTypes
  const block = importMatch[1]
  const additions: string[] = []
  for (const { path, usage } of MERGED_STDLIB_IMPORTS) {
    if (!usage.test(goTypes)) continue
    // Already imported? (quoted path present in the import block)
    if (block.includes(`"${path}"`)) continue
    additions.push(`\t"${path}"`)
  }
  if (additions.length === 0) return goTypes
  const newBlock = `import (\n${additions.join('\n')}\n${block.replace(/^\n+/, '')})`
  return goTypes.replace(/import\s*\([^)]*\)/, newBlock)
}

/**
 * Recursively resolve `expr` (a loop's `arrayParsed`) down through
 * `call`/`member` chains to the base signal getter it reads
 * (`todos().filter(...)` → `todos`), or `null` when the base isn't a
 * signal getter call. Structural `ParsedExpr` walk, not string/regex
 * parsing (see CLAUDE.md's "never parse JS with regex" rule).
 */
function findBaseSignalGetter(expr: ParsedExpr | undefined, signalGetters: ReadonlySet<string>): string | null {
  if (!expr) return null
  switch (expr.kind) {
    case 'identifier':
      return signalGetters.has(expr.name) ? expr.name : null
    case 'call':
      return findBaseSignalGetter(expr.callee, signalGetters)
    case 'member':
      return findBaseSignalGetter(expr.object, signalGetters)
    default:
      return null
  }
}

/**
 * (#2630) Resolve a `isPropDerived` loop's `arrayParsed` to the JS-level
 * prop name it reads. `isArrayExprDirectPropRef` (`jsx-to-ir.ts`) is what
 * sets `isPropDerivedArray` in the first place, and — even after #2724
 * taught it to resolve a bare `const x = y` alias-hop chain (including one
 * that reaches the WHOLE props object, e.g. `const p = props; p.items`) —
 * `arrayParsed` (this function's input) is `loop.array`'s own written
 * structure, not the alias-resolved origin: a hop through a destructured
 * prop's alias ends up here as a bare identifier (the LOCAL alias name, not
 * the prop's own name — resolved below via `propsParams`), and a hop that
 * lands on `props.<key>` OR `<aliasOfProps>.<key>` both end up here as the
 * same member shape (`.property` is the source key either way; this
 * function never inspects `.object.name`, so it doesn't matter whether the
 * object identifier IS `props` or an alias of it).
 *
 * `renderLoop`'s own BF101 gate (`go-template-adapter.ts`, the
 * `arrayName`/`localConstants` check) refuses a BARE-IDENTIFIER loop array
 * that is a local computed value — including an alias-hop identifier —
 * before this function would ever see one for that shape. But that gate's
 * `arrayName` regex (`^[A-Za-z_$][\w$]*$`) never matches a MEMBER-ACCESS
 * array text at all, so a `<propsAlias>.<key>` loop array (unlike a bare
 * identifier one) is NOT screened by BF101 and can reach this function for
 * real — which is fine: the member branch below resolves it correctly
 * regardless, per the previous paragraph. Unlike `findBaseSignalGetter`
 * there is no `call`/chain walking to do here either way — whatever hop
 * resolution happened, already happened in `isArrayExprDirectPropRef`.
 * Returns the prop's LOCAL binding name; the caller resolves it to the
 * CALLER-FACING field (`sourceName ?? name`) via `propsParams`, matching
 * how `generateInputStruct`/`generateNewPropsFunction` key the Go field and
 * how `buildGoPropsInit` keys the harness's own prop initializer (both by
 * the JS `props` object's key, not the local destructure binding).
 */
function findLoopPropField(expr: ParsedExpr | undefined): string | null {
  if (!expr) return null
  if (expr.kind === 'identifier') return expr.name
  if (expr.kind === 'member' && expr.object.kind === 'identifier') return expr.property
  return null
}

/**
 * (#3044) Resolve a prop-derived loop array one hop DEEPER than
 * `findLoopPropField` reaches: `data.entries`, where `data` — not
 * `entries` — is itself the destructured prop. Such an array has no
 * top-level Go field of its own to `range` over (unlike `props.entries`/
 * a bare `entries`, both of which name a field directly) — `data`'s own
 * field carries the WHOLE prop value, and nothing in the real adapter's
 * `NewXxxProps` walks into it to populate `<Name>s`, because it never
 * needs to: `<Name>s` is documented as a plain caller-populated Input
 * field regardless of what JS expression the loop originally read (see
 * `generateNewPropsFunction`'s doc comment) — a real route handler would
 * derive it from `data.entries` itself, same as this harness now does.
 *
 * So instead of naming a Go field to `range`, resolve the array's actual
 * JS VALUE directly from the fixture's own `props` test data and let the
 * caller bake each row as a Go literal — exactly what a real handler's
 * own derivation would produce, just computed here in TS instead of Go.
 * Returns null for the one-hop shape (`findLoopPropField` already names a
 * field for that one) or when the nested value isn't a concrete array.
 */
function resolveNestedPropDerivedArrayValue(
  expr: ParsedExpr | undefined,
  propsParams: ReadonlyArray<{ name: string; sourceName?: string }>,
  props: Record<string, unknown> | undefined,
): unknown[] | null {
  if (!expr || expr.kind !== 'member' || expr.object.kind !== 'identifier' || !props) return null
  const objectName = expr.object.name
  const property = expr.property
  const param = propsParams.find(p => p.name === objectName)
  if (!param) return null
  const root = props[param.sourceName ?? param.name]
  if (!root || typeof root !== 'object') return null
  const value = (root as Record<string, unknown>)[property]
  return Array.isArray(value) ? value : null
}

/** JS property name a loop-body child prop's value reads off the loop row (`entry.id` → `'id'`, or a name destructured from it), or null for anything else. TS-side counterpart of `goItemExprForLoopProp`, for baking a literal from an actual JS row instead of emitting a Go expression over a ranged `item`. */
function loopItemPropertyName(parsed: ParsedExpr, row: LoopRowBinding): string | null {
  const path = rowItemPath(parsed, row)
  return path?.length === 1 && path[0].kind === 'field' ? path[0].key : null
}

/** Go scalar literal for a JS value, or null when `value` isn't a scalar this harness's baked rows need to express. */
function goScalarLiteral(value: unknown): string | null {
  if (typeof value === 'string') return goStringLit(value)
  if (typeof value === 'number') return goNumberLit(value)
  if (typeof value === 'boolean') return String(value)
  return null
}

/**
 * Resolve a loop-body child prop's VALUE expression to the Go expression
 * that reads it off the per-row `item` local: a bare pass-through of the
 * loop param (`todo={todo}` → `item`) or a member access on it
 * (`variant={entry.variant}` → `item.Variant`, #2630 — the
 * `static-array-from-props-with-component-precomputed` fixture's `<Tag
 * id={entry.id} variant={entry.variant} />`). `null` for anything else (a
 * prop that doesn't derive from the loop row at all). A name destructured
 * from the row (`({ tone }) => … tone={tone}`) resolves the same way, through
 * the shared `rowItemPath` (#3313).
 */
function goItemExprForLoopProp(parsed: ParsedExpr, row: LoopRowBinding): string | null {
  const path = rowItemPath(parsed, row)
  return path ? goItemAccessor(path) : null
}

/**
 * A loop-body child prop that reads an outer signal rather than the row
 * (`once={flag()}`): the value a route handler passes every row is the
 * parent's own signal field (`props.Flag`), the one the parent's constructor
 * seeds. `null` for anything but a zero-argument call of a signal getter.
 */
function goOuterSignalExprForLoopProp(parsed: ParsedExpr, signalGetters: ReadonlySet<string>): string | null {
  if (parsed.kind !== 'call' || parsed.args.length > 0) return null
  if (parsed.callee.kind !== 'identifier' || !signalGetters.has(parsed.callee.name)) return null
  return `props.${capitalizeFieldName(parsed.callee.name)}`
}

/**
 * Whether the harness stands in for a route handler on this rows field: the
 * template ranges over it, and it isn't a loop over a prop's
 * `Object.entries/keys/values(…)`, whose rows the constructor builds from the
 * map (an `interface{}` field this harness couldn't range over). A deeper
 * `keys` / `values` path is still seeded.
 */
function seedsRowsField(nested: NestedComponentInfo, template: string, rowsField: string): boolean {
  const fromMap = nested.isPropDerived && !!nested.loopObjectIteration
    && (nested.loopObjectIteration === 'entries' || findLoopPropField(nested.loopArrayParsed) !== null)
  return template.includes(`:= .${rowsField}}}`) && !fromMap
}

/**
 * (#2209 part 2, extended by #2630 and #3044) Play the ROUTE HANDLER's part
 * of the child-component-loop contract in the generated `main.go` — and
 * only that part. What a caller supplies differs by loop shape, and so does
 * where this harness supplies it; everything the generated `NewXxxProps`
 * computes itself (row construction, `BfParent`, `BfMount`, `BfDataKey`) is
 * left to it, so conformance EXECUTES the constructor's loop instead of
 * only compiling it. Two outputs:
 *
 *  - `inputLines` — statements run BEFORE `NewXxxProps`, completing the
 *    caller's `<Parent>Input` (`in`) for a **prop-backed static** loop
 *    (`isPropDerived`). The documented caller contract for such a loop is
 *    that the caller fills the parent Input's `<Name>s []<Name>Input` slice
 *    with the child's own Input rows; `NewXxxProps` then ranges `in.<Name>s`
 *    and builds each `<Name>Props` row itself (the `for i, item := range
 *    in.<Name>s` block in `generateNewPropsFunction`). `buildGoPropsInit`
 *    only populates fields from the JS `props` object's own keys, so
 *    `<Name>s` (a separate Input field from the driving prop whenever the
 *    child's plural doesn't coincide with the prop's own name) is derived
 *    here from the same test data, one `<Name>Input` per row:
 *      - one hop (`props.entries.map(...)`, #2630): range the driving
 *        prop's own Go field (`in.Entries`, already populated by
 *        `buildGoPropsInit`) and read each child prop off the row.
 *      - two hops (`data.entries.map(...)` where `data` — not `entries` —
 *        is the destructured prop, #3044): there is no Go field for
 *        `entries` to range, only `Data` (the WHOLE prop), so
 *        `resolveNestedPropDerivedArrayValue` resolves the array's JS value
 *        from the fixture's `props` and each row is baked as a
 *        `<Name>Input{...}` literal — the same rows a real handler would
 *        derive from `data.entries` itself, computed here in TS.
 *  - `propsLines` — statements run AFTER `NewXxxProps`, for a
 *    **signal- or memo-backed dynamic** loop (`isDynamic && !isPropDerived`,
 *    e.g. `todos().map(...)`, `shown().map(...)`). Here the constructor only seeds the loop's DATUM
 *    slice (`.Todos`); the child Props slice the template ranges over
 *    (`.TodoItems`) is documented as handler-populated and never touched by
 *    `NewXxxProps` at all (see `emitNewPropsDocComment`'s NOTE), so the
 *    handler's whole row construction — `New<Name>Props`, `BfParent`,
 *    `BfMount` and the row key — is the caller's job and is done here,
 *    ranging the datum field the constructor seeded.
 *
 * Deliberately NOT seeded (the generated constructor is the only thing that
 * builds these rows, and conformance executes it as-is):
 *
 *  - a static loop over a compile-time-resolvable array (baked by the
 *    constructor, `getBakedStaticChildLoop`) — neither dynamic nor
 *    prop-derived;
 *  - a loop whose row has forwarded body children (`emitStaticBodyWrappers`
 *    / `emitDynamicBodyWrappers` build the wrapper rows).
 *
 * Deliberately narrow otherwise: only fires for a loop whose (a) array
 * source resolves to a signal getter, or a memo whose seeded Go field is a
 * typed slice (dynamic), or a direct/one-more-hop prop
 * reference (prop-derived) — never a `call`/member chain beyond what each
 * shape's own resolver recognizes, (b) generated Go TEMPLATE text actually
 * ranges over `.<Name>s` (a plain substring check on GENERATED GO OUTPUT —
 * not JS parsing — so a `/* @client *\/`-marked loop, whose SSR template has
 * no such range, is untouched by construction), and (c) every resolved
 * child prop is either a bare pass-through of the loop item (`todo={todo}`)
 * or a member access on it (`variant={entry.variant}`) — the two-hop baked
 * path narrows this further to a member access only (see
 * `loopItemPropertyName`), or — on the signal-backed path only — a read of
 * an outer signal every row receives alike (`once={flag()}`,
 * `goOuterSignalExprForLoopProp`; its value is the parent's seeded Props
 * field, which doesn't exist yet when a prop-backed loop's Input rows are
 * built). A loop outside that narrow set stays unseeded and renders loudly
 * empty rather than with half-populated rows.
 *
 * The Hono reference needs none of this because it materializes children by
 * literally executing the component.
 */
function buildDynamicChildLoopSeeding(
  ir: ComponentIR,
  template: string,
  goTypes: string,
  props?: Record<string, unknown>,
): { inputLines: string[]; propsLines: string[] } {
  const signalGetters = new Set(ir.metadata.signals.map(s => s.getter))
  // A memo's seeded Go field is a datum source just like a signal's, when it
  // is a typed slice (an untyped memo's `interface{}` field can't be ranged).
  const datumGetters = new Set([
    ...signalGetters,
    ...ir.metadata.memos
      .map(m => m.name)
      .filter(name => new RegExp(`\\n\\t${capitalizeFieldName(name)} \\[\\]`).test(goTypes)),
  ])
  const propsParams = ir.metadata.propsParams
  const inputLines: string[] = []
  const propsLines: string[] = []
  const nestedSites = findNestedComponents(ir.root) as NestedComponentInfo[]
  const rowsFields = allocateRowsFields(
    nestedSites,
    propsParams,
    [...ir.metadata.signals.map(s => s.getter), ...ir.metadata.memos.map(m => m.name)],
  )
  for (const nested of nestedSites) {
    if (nested.bodyChildren && nested.bodyChildren.length > 0) continue
    if (!nested.loopParam) continue
    const row: LoopRowBinding = { param: nested.loopParam, paramBindings: nested.loopParamBindings }
    const rowsField = rowsFields.get(rowsFieldSiteKey(nested))!.field
    if (!seedsRowsField(nested, template, rowsField)) continue

    if (nested.isPropDerived) {
      // The constructor builds these rows from the array prop itself
      // (`propArrayLoopRowSource`): the Input has no `<Name>s` field for a
      // route handler to fill.
      if (!inputStructHasField(goTypes, ir.metadata.componentName, rowsField)) continue
      const localName = findLoopPropField(nested.loopArrayParsed)
      const param = localName ? propsParams.find(p => p.name === localName) : undefined
      const datumField = param ? (param.sourceName ?? param.name) : null

      if (datumField) {
        // One hop (#2630): derive each child Input row from the driving
        // prop's own (already caller-populated) Go field.
        const rowReads = trackRowReads(parsed => goItemExprForLoopProp(parsed, row))
        const inputFields = loopRowChildInputFields(nested, rowReads.resolve, goTypes)
        if (!inputFields) continue
        const datum = `in.${capitalizeFieldName(datumField)}`
        inputLines.push(`\tin.${rowsField} = make([]${nested.name}Input, len(${datum}))`)
        inputLines.push(`\tfor i, ${rowValueBinding(rowReads.read)} := range ${datum} {`)
        inputLines.push(`\t\tin.${rowsField}[i] = ${nested.name}Input{${inputFields.join(', ')}}`)
        inputLines.push(`\t}`)
        continue
      }

      // Two hops (#3044): bake each child Input row from the resolved JS
      // row values — there is no Go field to `range` for this shape.
      const nestedArrayValue = resolveNestedPropDerivedArrayValue(nested.loopArrayParsed, propsParams, props)
      if (!nestedArrayValue || nestedArrayValue.length === 0) continue
      const rows: string[] = []
      for (const item of nestedArrayValue) {
        if (!item || typeof item !== 'object') break
        const fields = loopRowChildInputFields(nested, parsed => {
          const propertyName = loopItemPropertyName(parsed, row)
          return propertyName === null ? null : goScalarLiteral((item as Record<string, unknown>)[propertyName])
        })
        if (!fields) break
        rows.push(`${nested.name}Input{${fields.join(', ')}}`)
      }
      if (rows.length !== nestedArrayValue.length) continue
      inputLines.push(`\tin.${rowsField} = []${nested.name}Input{${rows.join(', ')}}`)
      continue
    }

    if (!nested.isDynamic) continue
    const datumField = findBaseSignalGetter(nested.loopArrayParsed, datumGetters)
    if (!datumField) continue
    const lines = signalLoopRowsSeeding(nested, row, {
      rowsField, datumField, goTypes, signalGetters, componentName: ir.metadata.componentName,
    })
    if (lines) propsLines.push(...lines)
  }
  return { inputLines, propsLines }
}

/**
 * The statements that build a signal-backed loop's rows after construction
 * (the route handler's part), or null when a child prop cannot be built.
 */
function signalLoopRowsSeeding(
  nested: NestedComponentInfo,
  row: LoopRowBinding,
  site: { rowsField: string; datumField: string; goTypes: string; signalGetters: ReadonlySet<string>; componentName: string },
): string[] | null {
  const { rowsField, datumField, goTypes, signalGetters, componentName } = site
  const lines: string[] = []
  const rowReads = trackRowReads(parsed => goItemExprForLoopProp(parsed, row), parsed => goOuterSignalExprForLoopProp(parsed, signalGetters))
  const inputFields = loopRowChildInputFields(nested, rowReads.resolve, goTypes)
  if (!inputFields) return null
  const key = loopKeyToGoRowExpr(nested.loopKey, { ...row, index: nested.loopIndex }, scalarRowShape(goTypes, componentName, datumField))

  // Signal-backed dynamic: the handler builds the whole Props slice after
  // construction (the constructor never touches it). The row value is
  // bound only when a child prop or the key reads it (`key={i}` with
  // constant props reads neither, and Go rejects an unused `item`).
  const datum = `props.${capitalizeFieldName(datumField)}`
  lines.push(`\tprops.${rowsField} = make([]${nested.name}Props, len(${datum}))`)
  lines.push(`\tfor i, ${rowValueBinding(rowReads.read || !!key?.readsRow)} := range ${datum} {`)
  lines.push(`\t\tprops.${rowsField}[i] = New${nested.name}Props(${nested.name}Input{${inputFields.join(', ')}})`)
  lines.push(`\t\tprops.${rowsField}[i].BfMount = ${JSON.stringify(nested.slotId ?? '')}`)
  if (key) {
    lines.push(`\t\tprops.${rowsField}[i].BfDataKey = bf.RowKey(${key.go})`)
  }
  lines.push(`\t}`)
  return lines
}

/** The row loop's value variable: `item` when something reads it, else `_` (Go rejects an unused one). */
function rowValueBinding(read: boolean): string {
  return read ? 'item' : '_'
}

/**
 * A child-prop resolver that records whether any value it resolved reads the
 * row variable `item`: `fromRow` reads it, `other` (an outer signal) does
 * not. The row loop binds `item` only when one did.
 */
function trackRowReads(
  fromRow: (parsed: ParsedExpr) => string | null,
  other: (parsed: ParsedExpr) => string | null = () => null,
): { resolve: (parsed: ParsedExpr) => string | null; readonly read: boolean } {
  const state = {
    read: false,
    resolve: (parsed: ParsedExpr): string | null => {
      const value = fromRow(parsed)
      if (value !== null) {
        state.read = true
        return value
      }
      return other(parsed)
    },
  }
  return state
}

/**
 * The row shape of a signal-backed loop whose datum is a slice of scalars
 * (`[]string`): its row variable `item` is the value itself, so a key that
 * reads the row as a whole (`key={x}`) lowers to `item`, as the
 * constructor-built rows' key does. Empty for a slice of structs.
 */
function scalarRowShape(goTypes: string, componentName: string, datumField: string): LoopRowShape {
  const sliceType = goStructFieldTypes(goTypes, `${componentName}Props`)?.get(capitalizeFieldName(datumField))
  const elementType = sliceType?.startsWith('[]') ? sliceType.slice(2) : null
  if (!elementType || !SCALAR_ROW_GO_TYPES.has(elementType)) return {}
  return { scalar: true, readGoType: segments => (segments.length === 0 ? elementType : null) }
}

const SCALAR_ROW_GO_TYPES: ReadonlySet<string> = new Set(['string', 'int', 'int64', 'float64', 'bool'])

/** Whether the generated `<Component>Input` struct declares `field`. */
function inputStructHasField(goTypes: string, componentName: string, field: string): boolean {
  const start = goTypes.indexOf(`type ${componentName}Input struct {`)
  if (start < 0) return false
  const body = goTypes.slice(start, goTypes.indexOf('\n}', start))
  return body.includes(`\n\t${field} `)
}

/**
 * `Field: value` initializers for one loop row's `<Name>Input`, resolving
 * each SSR-relevant child prop's value expression through `resolve`.
 * All-or-nothing (Copilot review on #2630's PR): a prop that is legitimately
 * SSR-irrelevant (event handler, `key`, dashed debug attrs) is exempt, but
 * any OTHER prop `resolve` can't express means the row would carry a Go
 * zero value for it — silently wrong SSR instead of the loudly-empty host
 * the unseeded path produces — so return null and the caller seeds nothing
 * for the whole loop. Also null when no prop resolves at all.
 */
function loopRowChildInputFields(
  nested: NestedComponentInfo,
  resolve: (parsed: ParsedExpr) => string | null,
  goTypes?: string,
): string[] | null {
  const fields: string[] = []
  const restBagEntries: string[] = []
  // With the generated types at hand, deliver each value the way a route
  // handler must: a prop the child's Input doesn't declare goes into its
  // rest bag, and a value for a field the child typed as its OWN struct
  // (`Value BadgeValue`) is rebuilt as that struct from the row's
  // same-named fields — the parent's row struct (`Entry`) isn't assignable.
  const childInput = goTypes ? goStructFieldTypes(goTypes, `${nested.name}Input`) : null
  const restBagField = childInput ? soleRestBagField(childInput) : null
  for (const prop of nested.props) {
    if (prop.isEventHandler) continue
    if (prop.name === 'key' || prop.name.includes('-')) continue
    const field = capitalizeFieldName(prop.name)
    const fieldType = childInput?.get(field)
    const undeclared = !!childInput && fieldType === undefined
    // A prop the child neither declares nor collects in a rest bag is
    // dropped, as JS ignores it. It is skipped before it is resolved, so a
    // row read it holds (`extra={item}`) does not count as one the row loop
    // must bind `item` for.
    if (undeclared && !restBagField) continue
    const { value, constant } = rowPropGoValue(prop.value, resolve)
    if (value === null) return null
    if (undeclared) {
      restBagEntries.push(`${JSON.stringify(prop.name)}: ${value}`)
      continue
    }
    // A constant is an untyped Go value (`[]any`, `map[string]any`), which
    // only `bf.Coerce` makes assignable to a required concrete field.
    fields.push(`${field}: ${constant ? coercedChildField(nested.name, field, value) : childRowFieldValue(nested.name, field, fieldType, value, goTypes)}`)
  }
  if (restBagEntries.length > 0) fields.push(`${restBagField}: map[string]any{${restBagEntries.join(', ')}}`)
  return fields.length > 0 ? fields : null
}

/** A row's child prop value in Go: read through `resolve`, else a constant (`constant: true`). */
function rowPropGoValue(
  value: NestedComponentInfo['props'][number]['value'],
  resolve: (parsed: ParsedExpr) => string | null,
): { value: string | null; constant: boolean } {
  const resolved = value.kind === 'expression' && value.parsed ? resolve(value.parsed) : null
  if (resolved !== null) return { value: resolved, constant: false }
  const constant = constantPropGoValue(value)
  return { value: constant, constant: constant !== null }
}

/**
 * A loop-body child prop whose value is the same constant on every row
 * (`n={1}`, `on`, `label="x"`, `tags={['t']}`): the Go value a route handler
 * passes each row, or null for anything else. An array of constants goes as
 * `[]any` and an object as `map[string]any`, which `bf.Coerce` reshapes into
 * the child's field type.
 */
function constantPropGoValue(value: NestedComponentInfo['props'][number]['value']): string | null {
  switch (value.kind) {
    case 'literal':
      return goStringLit(value.value)
    case 'boolean-attr':
    case 'boolean-shorthand':
      return 'true'
    case 'expression':
      return value.parsed ? constantParsedGoValue(value.parsed) : null
    default:
      return null
  }
}

function constantParsedGoValue(parsed: ParsedExpr): string | null {
  switch (parsed.kind) {
    case 'literal':
      return parsed.literalType === 'null' ? null : constantScalarGoValue(parsed.value)
    case 'array-literal': {
      const elements = parsed.elements.map(constantParsedGoValue)
      return elements.every(e => e !== null) ? `[]any{${elements.join(', ')}}` : null
    }
    case 'object-literal': {
      const entries: string[] = []
      for (const p of parsed.properties) {
        const value = p.kind === 'prop' && !p.shorthand ? constantParsedGoValue(p.value) : null
        if (p.kind !== 'prop' || value === null) return null
        entries.push(`${goStringLit(p.key)}: ${value}`)
      }
      return `map[string]any{${entries.join(', ')}}`
    }
    default:
      return null
  }
}

/**
 * A constant scalar in an `any` position (the `bf.Coerce` argument, an
 * element of `[]any`, a value of `map[string]any`). A number is a JS number,
 * so it goes as `float64`: an untyped Go constant there defaults to `int`,
 * which overflows past the int64 range (`12345678901234567890`) and is not
 * the JS value's type anyway.
 */
function constantScalarGoValue(value: string | number | boolean | null): string | null {
  if (typeof value === 'number') return `float64(${goNumberLit(value)})`
  return goScalarLiteral(value)
}

/** `value` as the child Input's `field`, through `bf.Coerce` as the generated constructors do. */
function coercedChildField(childName: string, field: string, value: string): string {
  return `bf.Coerce(${childName}Input{}.${field}, ${value})`
}

/**
 * The value of a child Input field built from a row: a `bf.Opt[T]` field
 * (or one whose type the harness can't see) takes it through `bf.Coerce`,
 * as the generated constructors do; a struct field is rebuilt as the
 * child's own struct (`goValueAsStruct`).
 */
function childRowFieldValue(childName: string, field: string, fieldType: string | undefined, value: string, goTypes?: string): string {
  if (fieldType === undefined || optElemOf(fieldType) !== null) return coercedChildField(childName, field, value)
  return goTypes ? goValueAsStruct(goTypes, fieldType, value) : value
}

/**
 * Field name → Go type of the struct `typeName` declared in `goTypes`, or
 * null when no such struct is declared.
 */
function goStructFieldTypes(goTypes: string, typeName: string): Map<string, string> | null {
  const start = goTypes.indexOf(`type ${typeName} struct {`)
  if (start < 0) return null
  const body = goTypes.slice(start, goTypes.indexOf('\n}', start))
  const fields = new Map<string, string>()
  for (const line of body.split('\n').slice(1)) {
    const match = /^\t(\w+)\s+(\S+)/.exec(line)
    if (match) fields.set(match[1]!, match[2]!)
  }
  return fields
}

/**
 * The child Input's open-ended rest bag field (`Rest map[string]any`),
 * when it has exactly one map-typed field to be it; null otherwise.
 */
function soleRestBagField(childInput: ReadonlyMap<string, string>): string | null {
  const maps = [...childInput].filter(([, type]) => type === 'map[string]any' || type === 'map[string]interface{}')
  return maps.length === 1 ? maps[0]![0] : null
}

/**
 * `expr` as a value of Go type `goType`: rebuilt field by field when
 * `goType` is a struct declared in `goTypes` (`BadgeValue{Label: item.Label}`),
 * otherwise `expr` itself.
 */
function goValueAsStruct(goTypes: string, goType: string, expr: string, depth = 0): string {
  const fields = depth < 4 ? goStructFieldTypes(goTypes, goType) : null
  if (!fields || fields.size === 0) return expr
  const inits = [...fields].map(([name, type]) => `${name}: ${goValueAsStruct(goTypes, type, `${expr}.${name}`, depth + 1)}`)
  return `${goType}{${inits.join(', ')}}`
}

/**
 * Build Go struct field initializers from props.
 */
function buildGoPropsInit(
  componentName: string,
  props?: Record<string, unknown>,
  ir?: ComponentIR,
  goTypes?: string,
): string {
  if (!props) return ''

  // A `{...props}` rest spread on a component means props that are NOT
  // declared as named params don't get their own top-level Input struct
  // field — they flow through the open-ended rest bag (`Props map[string]any`,
  // the `Capitalize(restPropsName)` field). Without routing them there, a
  // fixture passing e.g. `placeholder` to the `Input` component (whose only
  // declared params are `className` / `type`) emits a top-level
  // `Placeholder:` initializer and Go fails with `unknown field Placeholder
  // in struct literal of type InputInput`. (#1467 Phase 2b)
  // `key` is caller-facing (what the fixture's caller supplied), so this
  // set must be built from `sourceName ?? name` — a local-only set routes
  // an aliased param into the rest bag.
  const declaredParams = new Set(
    (ir?.metadata.propsParams ?? []).map(p => p.sourceName ?? p.name),
  )
  const restPropsName = ir?.metadata.restPropsName ?? null
  // The bag's field is the adapter's own choice (`restBagField`).
  const restBagField = restPropsName ? restBagFieldOf(ir!.metadata) : null

  const lines: string[] = []
  const restBagEntries: Array<[string, unknown]> = []
  const inputFields = parseGoStructFields(goTypes, `${componentName}Input`)
  for (const [key, value] of Object.entries(props)) {
    // Skip internal hydration markers — `__instanceId` / `__bfScope`
    // / `__bfChild` are routed by the framework (consumed via the
    // separate `ScopeID` struct field for `__instanceId` and never
    // appear on the user-facing input struct). Including them produces
    // `unknown field __instanceId in struct literal of type XxxInput`.
    // A DECLARED prop spelled with a leading `__` (`__bf_root_value`,
    // #3336) is user data and does reach the input struct.
    if (key.startsWith('__') && !declaredParams.has(key)) continue
    // A prop that isn't a declared named param on a rest-spread component
    // belongs in the rest bag, not a top-level field. A key that literally
    // matches `restPropsName` already carries a pre-formed bag object and
    // maps straight onto the `Capitalize(restPropsName)` field, so it falls
    // through to the normal (object → map literal) emit below.
    if (restBagField && key !== restPropsName && !declaredParams.has(key)) {
      restBagEntries.push([key, value])
      continue
    }
    // Same Go-initialism-aware capitalizer as the real adapter (`id` → `ID`,
    // not the naive `Id`) — see `goMapLiteralFromObject`'s identical fix.
    const goField = capitalizeFieldName(key)
    const field = goFieldInit(value, inputFields?.get(goField), goTypes)
    if (field !== null) lines.push(`\t\t${goField}: ${field},`)
  }
  // Emit the collected rest-bag entries as the open-ended bag field. Skip
  // when a direct `restPropsName`-keyed prop already populated it above
  // (merging two sources isn't a shape any fixture needs).
  if (restBagField && restBagEntries.length > 0 && !(restPropsName! in props)) {
    const bag = Object.fromEntries(restBagEntries)
    lines.push(`\t\t${restBagField}: ${goMapLiteralFromObject(bag)},`)
  }
  return lines.join('\n')
}

/**
 * Emit a typed Go slice literal (`[]Elem{Elem{…}, …}`). Object elements become
 * keyed struct literals with PascalCase field names; scalar elements (for an
 * `[]string` / `[]int` field) are emitted bare. (#1297, toggle-shared)
 *
 * `goTypes` (when supplied) threads through to `goStructLiteral` so it can
 * look up each of ITS OWN fields' declared Go types — needed since #2674:
 * `elemType` may now be a synthesized struct (`TaggedListItemsItem`) with a
 * concretely-typed slice/nested-struct field (`Tags []string`), and a blind
 * `[]any{…}`/`map[string]interface{}{…}` for that field no longer compiles
 * against it the way it always did against the old `map[string]interface{}`
 * element type.
 *
 * An ARRAY element (`elemType` itself starting with `[]`, i.e. the field is
 * doubly-nested — `Rows [][]int`) recurses with the INNER element type
 * (`int`) instead of falling to `goArrayLiteralFromArray`'s generic
 * `[]any{…}` — #2677 widened the analyzer's destructured-parameter gate to
 * resolve a nested-array prop (`{ rows }: { rows: number[][] }`) to a real
 * `[][]int` field (previously `unknown` → `interface{}` → `[]any`, which
 * `goArrayLiteralFromArray`'s untyped literal always compiled against fine).
 * Without this, the harness's OWN convenience literal-builder — not the
 * production adapter's `typeInfoToGo`, which already recurses correctly —
 * bakes `[]any{1, 2}` for a `[1, 2]` row, and `[][]int{[]any{1, 2}, …}`
 * fails to compile against the now-concrete field.
 */
function goTypedSliceLiteralFromArray(arr: unknown[], elemType: string, goTypes?: string): string {
  const entries = arr.map(v => {
    if (v instanceof Date) return goStringLit(v.toISOString())
    if (Array.isArray(v)) {
      return elemType.startsWith('[]')
        ? goTypedSliceLiteralFromArray(v, elemType.slice(2), goTypes)
        : goArrayLiteralFromArray(v)
    }
    if (v && typeof v === 'object') {
      return goStructLiteral(v as Record<string, unknown>, elemType, goTypes)
    }
    if (typeof v === 'string') return goStringLit(v)
    if (typeof v === 'number') return goNumberLit(v)
    if (typeof v === 'boolean') return String(v)
    // An `undefined` element is a slot JS still iterates, like `null` (#3610).
    if (v === null || v === undefined) return 'nil'
    return goArrayLiteralFromArray(v as unknown[])
  })
  return `[]${elemType}{${entries.join(', ')}}`
}

/**
 * Emit a typed Go slice-of-map literal (`[]map[string]interface{}{map[string]any{…}, …}`)
 * for an untyped object-array Input field. Object elements become
 * `map[string]any{"Field": val, …}` literals with PascalCase keys — Go
 * template map lookup is case-sensitive, so `{{.Title}}` needs a capitalized
 * key, same as the untyped `goArrayLiteralFromArray` fallback's object
 * entries. `map[string]any` and `map[string]interface{}` are the identical
 * type (`any` is the builtin alias for `interface{}`), so the emitted
 * literal is assignable to `elemType` regardless of which spelling the
 * Input struct field carries. (#2075, search-params-derived-filter)
 */
function goTypedMapSliceLiteralFromArray(arr: unknown[], elemType: string): string {
  const entries = arr.map(v => {
    if (v instanceof Date) return goStringLit(v.toISOString())
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return goMapLiteralFromObject(v as Record<string, unknown>, true)
    }
    if (typeof v === 'string') return goStringLit(v)
    if (typeof v === 'number') return goNumberLit(v)
    if (typeof v === 'boolean') return String(v)
    // An `undefined` element is a slot JS still iterates, like `null` (#3610).
    if (v === null || v === undefined) return 'nil'
    return goArrayLiteralFromArray(v as unknown[])
  })
  return `[]${elemType}{${entries.join(', ')}}`
}

/**
 * Emit a JS string as a Go interpreted string literal. JSON string
 * escaping is a subset of Go's (`\"`, `\\`, `\n`, `\uXXXX` are all valid
 * Go escapes), so `JSON.stringify` is a correct emitter — unlike the
 * previous quote-only `.replace(/"/g, '\\"')`, it also survives
 * backslashes, newlines, and control characters (data-point conformance
 * caught the quote case: a `"` in a string prop broke the generated
 * `main.go` at compile time). Lone surrogates emit as `\uDXXX`, which Go
 * rejects — acceptable until a fixture needs malformed-UTF-16 props.
 */
function goStringLit(v: string): string {
  return JSON.stringify(v)
}

/**
 * #2674: parse a named Go struct's OWN field → declared-type map out of
 * `goTypes` (the generated `types.go` text), by struct name — the SAME
 * text-scrape strategy the props initializer uses for `<Component>Input`,
 * generalized to ANY struct name (a synthesized element type, `Row`, a
 * loop-body wrapper, …) so `goStructLiteral` can bake each of ITS fields
 * against what the struct ACTUALLY declares instead of guessing generically.
 * Returns `null` when `goTypes` is absent or the struct isn't found — callers
 * degrade to the pre-#2674 generic (`[]any` / `map[string]interface{}`)
 * baking for every field, same as before this existed.
 */
function parseGoStructFields(goTypes: string | undefined, typeName: string): Map<string, string> | null {
  if (!goTypes) return null
  const struct = goTypes.match(new RegExp(`type ${typeName} struct \\{([\\s\\S]*?)\\n\\}`))
  if (!struct) return null
  const fields = new Map<string, string>()
  // Field lines are always `\t<GoName> <GoType>[ \`json:"..."\`][ // comment]`
  // — GoType is one whitespace-free token in every shape this harness bakes
  // (`string`, `[]string`, `map[string]interface{}`, `[]TaggedListItemsItem`,
  // `interface{}`, `*RowMeta`). Optional nested objects retain pointers,
  // so an omitted field stays nil rather than a zero-valued object.
  const fieldRe = /\n[ \t]*(\w+)[ \t]+([\w.*[\]{}]+)/g
  let m: RegExpExecArray | null
  while ((m = fieldRe.exec(struct[1])) !== null) {
    fields.set(m[1], m[2])
  }
  return fields
}

/**
 * Emit a keyed Go struct literal (`Elem{Field: val, …}`) with PascalCase field
 * names. Only the keys the caller supplied are set, so an omitted optional prop
 * (e.g. `defaultOn` on the third toggle item) takes the Go zero value. (#1297)
 *
 * #2674: when `goTypes` is supplied, each field's VALUE bakes against what
 * `typeName` ACTUALLY declares for that field (via `parseGoStructFields`) —
 * a synthesized element struct can now carry a concretely-typed nested slice
 * (`Tags []string`) or nested struct (`RowUser`), not just scalars, and a
 * blind `[]any{…}` / `map[string]interface{}{…}` (this function's pre-#2674
 * behavior, still the fallback when `goTypes` is absent or the field is
 * unresolved/genuinely `interface{}`/`map[string]interface{}`-typed) no
 * longer compiles against those.
 */
function goStructLiteral(obj: Record<string, unknown>, typeName: string, goTypes?: string): string {
  if (typeName.startsWith('*')) {
    return `&${goStructLiteral(obj, typeName.slice(1), goTypes)}`
  }
  const fieldTypes = parseGoStructFields(goTypes, typeName)
  const fields: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    // `goFieldNameForKey`, not the bare `capitalizeFieldName` — a data-driven
    // key here can be non-identifier-shaped (`'data-x'`), and the real
    // adapter's own struct-literal baking (`parsed-literal-to-go.ts`)
    // sanitizes those to `DataX`, not `Data-x` (Copilot review, #2202).
    const goField = goFieldNameForKey(k)
    const field = goFieldInit(v, fieldTypes?.get(goField), goTypes, true)
    if (field !== null) fields.push(`${goField}: ${field}`)
  }
  return `${typeName}{${fields.join(', ')}}`
}

/** `T` of a `bf.Opt[T]` field type, or null for any other type. */
function optElemOf(goType: string | undefined): string | null {
  return goType?.startsWith('bf.Opt[') && goType.endsWith(']') ? goType.slice('bf.Opt['.length, -1) : null
}

/**
 * A JS value as the initializer of a struct field of Go type `fieldType`
 * (an Input prop, or a row struct's field), or null to leave the field out.
 * A `bf.Opt[T]` field (spec/js-undefined-value.md §3) takes `bf.Some[T](…)`
 * for a value, `bf.Null[T]()` for `null` and `bf.Undef[T]()` for a present
 * `undefined`; a plain field leaves both out (its zero value). `nilPlain`
 * (a row struct's field) keeps `nil` for a plain field's `null` and keys a
 * nested map by Go field names, as the row's own template reads it.
 */
function goFieldInit(value: unknown, fieldType: string | undefined, goTypes: string | undefined, nilPlain = false): string | null {
  const elem = optElemOf(fieldType)
  if (elem !== null) {
    if (value === undefined) return `bf.Undef[${elem}]()`
    if (value === null) return `bf.Null[${elem}]()`
    const lit = goValueLiteral(value, elem, goTypes, nilPlain)
    return lit === null ? null : `bf.Some[${elem}](${lit})`
  }
  if (value === undefined) return null
  if (value === null) return nilPlain ? 'nil' : null
  return goValueLiteral(value, fieldType, goTypes, nilPlain)
}

/** A JS number as a Go constant; NaN and the infinities through the runtime. */
function goNumberLit(n: number): string {
  return Number.isFinite(n) ? String(n) : `bf.Number(${goStringLit(String(n))})`
}

/**
 * A JS value as a Go literal of type `goType` (unknown when undefined), or
 * null when it has none.
 */
function goValueLiteral(value: unknown, goType: string | undefined, goTypes: string | undefined, capitalizeMapKeys = false): string | null {
  if (typeof value === 'string') return goStringLit(value)
  if (typeof value === 'number') return goNumberLit(value)
  if (typeof value === 'boolean') return String(value)
  // A Date prop crosses the language boundary as its ISO-8601 string; the
  // shared `date()` runtime helper (#2274/#2288) accepts an ISO string as
  // well as the backend's native date type. MUST come before
  // `Array.isArray`/plain-object below — those would otherwise
  // rebuild/inspect a Date's (non-enumerable) internals and silently erase it.
  if (value instanceof Date) return goStringLit(value.toISOString())
  if (Array.isArray(value)) {
    // A typed slice field (`[]ToggleSetting`) takes a matching typed literal;
    // `[]any` / unknown takes the generic one.
    const elem = goType?.startsWith('[]') ? goType.slice(2) : null
    if (!elem || elem === 'any' || elem === 'interface{}') return goArrayLiteralFromArray(value)
    // An untyped object-array field resolves to `[]map[string]interface{}`:
    // map-literal elements, not struct literals (#2075).
    if (elem.startsWith('map[')) return goTypedMapSliceLiteralFromArray(value, elem)
    return goTypedSliceLiteralFromArray(value, elem, goTypes)
  }
  if (value && typeof value === 'object') {
    // A synthesized or named struct field (#2674) takes a struct literal; an
    // untyped or map field a `map[string]any` literal.
    if (goType && goType !== 'interface{}' && goType !== 'any' && !goType.startsWith('map[')) {
      return goStructLiteral(value as Record<string, unknown>, goType, goTypes)
    }
    return goMapLiteralFromObject(value as Record<string, unknown>, capitalizeMapKeys)
  }
  return null
}

function goArrayLiteralFromArray(arr: unknown[]): string {
  const entries: string[] = []
  for (const v of arr) {
    if (typeof v === 'string') entries.push(goStringLit(v))
    else if (typeof v === 'number') entries.push(goNumberLit(v))
    else if (typeof v === 'boolean') entries.push(String(v))
    // An `undefined` element is a slot JS still iterates and renders as an
    // empty row, like `null`; dropping it lost the row (#3610).
    else if (v === null || v === undefined) entries.push('nil')
    else if (v instanceof Date) entries.push(goStringLit(v.toISOString()))
    else if (Array.isArray(v)) entries.push(goArrayLiteralFromArray(v))
    else if (v && typeof v === 'object') {
      // Objects inside arrays are accessed via Go-struct-style
      // template field paths (`{{.Name}}`) and sort projections
      // (`bf_sort ... "Price" ...`), both of which expect PascalCase
      // identifiers. html/template does case-sensitive map lookup,
      // so emit capitalized keys so `{{.Name}}` resolves directly
      // without relying on the runtime's case-fallback. (#1487)
      entries.push(goMapLiteralFromObject(v as Record<string, unknown>, true))
    }
  }
  return `[]any{${entries.join(', ')}}`
}

function goMapLiteralFromObject(
  obj: Record<string, unknown>,
  capitalizeKeys = false,
): string {
  const entries: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    // `goFieldNameForKey`, not a naive first-letter uppercase and not the
    // bare `capitalizeFieldName` — #2168 nested-loop-triple-depth: a naive
    // capitalize disagrees with the real adapter's Go-initialism-aware
    // field naming for a key like `id` (naive → "Id", adapter's generated
    // struct/template field → "ID"), so the harness baked a literal the
    // template's `{{.ID}}` lookup could never match — the fixture's
    // rendered fields came back empty at EVERY nesting depth for this
    // reason, not because of any depth limit. `capitalizeFieldName` alone
    // fixes the initialism case but still mis-bakes a non-identifier key
    // (`'data-x'` → `"Data-x"`, not the adapter's own `"DataX"` —
    // Copilot review, #2202); `goFieldNameForKey` is what the real adapter
    // uses for exactly this key-to-Go-field sanitization.
    const emittedKey = capitalizeKeys ? goFieldNameForKey(k) : k
    const key = JSON.stringify(emittedKey)
    if (typeof v === 'string') entries.push(`${key}: ${goStringLit(v)}`)
    else if (typeof v === 'number') entries.push(`${key}: ${goNumberLit(v)}`)
    else if (typeof v === 'boolean') entries.push(`${key}: ${v}`)
    else if (v === null) entries.push(`${key}: nil`)
    else if (v instanceof Date) entries.push(`${key}: ${goStringLit(v.toISOString())}`)
    else if (Array.isArray(v)) {
      // Array-valued field inside an object-in-array (e.g. the `tags`
      // of `items.flatMap(i => i.tags)`). Without this branch the field
      // was silently dropped, leaving an empty map so the template
      // rendered nothing for the projection (#1448 Tier C flatMap).
      entries.push(`${key}: ${goArrayLiteralFromArray(v)}`)
    }
    else if (v && typeof v === 'object') {
      entries.push(`${key}: ${goMapLiteralFromObject(v as Record<string, unknown>, capitalizeKeys)}`)
    }
  }
  return `map[string]any{${entries.join(', ')}}`
}

/**
 * The island-mode tail of the render program: render the constructor-built
 * props `calls` times through `Renderer.Island` (one shared `Islands`, as a
 * host page has), print the results as a JSON array, and exit before the
 * normal single render. Empty outside island mode.
 */
function islandMainGo(componentName: string, calls: number | undefined): string {
  if (calls === undefined) return ''
  return `\t{
\t\trenderer := bf.NewRenderer(tmpl, nil)
\t\tislands := bf.NewIslands()
\t\tout := make([]string, 0, ${calls})
\t\tfor i := 0; i < ${calls}; i++ {
\t\t\tout = append(out, string(renderer.Island(${JSON.stringify(componentName)}, props, islands)))
\t\t}
\t\tif err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
\t\t\tos.Stderr.WriteString("encode error: " + err.Error() + "\\n")
\t\t\tos.Exit(1)
\t\t}
\t\tos.Exit(0)
\t}
`
}

/**
 * Island conformance renderer. Go's `island` takes the Props value the
 * generated constructor builds (there is no manifest lookup), so this
 * compiles the fixture into the same render program `renderGoTemplateComponent`
 * builds and calls `Renderer.Island` on the constructor-built props once per
 * call. Every call must carry the same props: the program builds one value.
 */
export async function renderGoTemplateIslands(options: RenderIslandsOptions): Promise<string[]> {
  const [first, ...rest] = options.calls
  if (rest.some(p => JSON.stringify(p) !== JSON.stringify(first))) {
    throw new Error('renderGoTemplateIslands: every call must carry the same props')
  }
  const stdout = await renderGoTemplateComponent({
    source: options.source,
    adapter: options.adapter,
    props: first,
    components: options.components,
    componentName: options.componentName,
    islandCalls: options.calls.length,
  })
  return JSON.parse(stdout) as string[]
}
