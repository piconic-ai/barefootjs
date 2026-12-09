// @jsxRuntime automatic
// @jsxImportSource hono/jsx
//
// Both pragmas must stay as the first lines of the file. The runtime
// pragma enables the React-17-style import transform — without it
// esbuild drops the import-source pragma on the floor and the JSX
// compiles against the consumer's tsconfig runtime. In the scaffold's
// case that's `@barefootjs/hono/jsx` (the marked-template adapter),
// which doesn't register Hono's request context, so
// `useRequestContext()` throws, the catch below swallows it, and
// BfScripts returns null on every request — pages render server HTML
// but never hydrate. esbuild also only looks for these pragmas in the
// FIRST comment block in the file; a JSDoc above them silently wins.

/**
 * BfScripts Component
 *
 * Renders collected script tags at the end of the document body.
 * BarefootJS components collect their script URLs during SSR render,
 * and this component outputs them all at once to avoid DOM traversal issues.
 *
 * Usage:
 * ```tsx
 * import { BfScripts } from '@barefoot/hono/scripts'
 *
 * <html>
 *   <body>
 *     {children}
 *     <BfScripts manifest={manifest} base="/static/components/" />
 *   </body>
 * </html>
 * ```
 *
 * Pass `manifest` + `base` to follow stub references emitted by the
 * 'use client' import rewriter (#1241). Without those props the
 * component falls back to the JSX-driven script set, which misses
 * components reached only through imperative `createComponent()`
 * stub calls — see issue #1243.
 */

import { useRequestContext } from 'hono/jsx-renderer'
import { raw } from 'hono/html'
import { Fragment } from 'hono/jsx'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { relPathFromComponentsBase, type BarefootBuildManifest } from './app.ts'
import { flushPortalsBeforeScripts } from './portal-outlet.ts'

export type CollectedScript = {
  src: string
}

export type CollectedPreload = {
  href: string
}

export interface BfScriptsProps {
  /**
   * Build manifest from `dist/components/manifest.json`. When supplied
   * alongside `base`, the component follows each rendered entry's
   * `stubDeps` transitively and emits a `<script>` for every reachable
   * `.client.js` — necessary for pages that only touch a child
   * component through an imperative stub call (issue #1243).
   *
   * When omitted, behavior matches the pre-#1243 collector: only
   * components whose SSR function executed get a script tag.
   */
  manifest?: BarefootBuildManifest
  /**
   * URL base where the component bundles are served (e.g.
   * `/static/components/`). Required when `manifest` is supplied —
   * stubDep entries store dist-relative paths and the component
   * needs the URL prefix to emit a working `<script src>`.
   */
  base?: string
  /**
   * Extra manifest keys to treat as walk roots in addition to the
   * SSR-rendered set. Use this for pages that mount a `'use client'`
   * component via an inline `<script type="module">import "X.client.js"; render(root, "X", …)`
   * instead of SSR'ing `<X />` directly. Without `entryRoots`, the
   * walker has no anchor for `X`'s `stubDeps` and any sibling `'use
   * client'` `.tsx` reached only through the imperative
   * `createComponent` stub rewrite (#1240) never ships as a
   * `<script>`, leaving the runtime registry empty and rendering
   * `[ComponentName]` placeholders.
   *
   * The caller's inline `<script type="module">import …</script>`
   * already loads the root bundle, so the root itself is *not*
   * emitted as a separate `<script src>` — only the transitively
   * reached `stubDeps` are. See #1431.
   */
  entryRoots?: string[]
}

/**
 * Renders all collected BarefootJS script tags.
 * Place this component at the end of your <body> element.
 *
 * If portal content was collected and no `<BfPortals />` rendered before
 * this, it is rendered here, ahead of the scripts, with a one-time warning.
 *
 * After rendering, sets 'bfScriptsRendered' flag to true.
 * Components rendered after BfScripts (e.g., inside Suspense boundaries)
 * will check this flag and output their scripts inline instead of
 * collecting them here.
 */
export function BfScripts(props: BfScriptsProps = {}) {
  try {
    const c = useRequestContext()

    // A layout without `<BfPortals />` would otherwise drop the collected
    // portal content from the page. It renders to a string first, so the
    // components in it register their scripts before the list below is
    // built, as they would at a `<BfPortals />` placed before this.
    const portals = flushPortalsBeforeScripts(c)
    if (portals != null) {
      const html = (portals as { toString(): string | Promise<string> }).toString()
      const withScripts = (h: string): JSX.Element => <Fragment>{raw(h)}{BfScripts(props)}</Fragment>
      return html instanceof Promise ? html.then(withScripts) : withScripts(html)
    }

    // Mark that BfScripts has been rendered.
    // Components rendered after this point (e.g., inside Suspense)
    // should output their scripts inline.
    c.set('bfScriptsRendered', true)

    const scripts: CollectedScript[] = c.get('bfCollectedScripts') || []
    const preloads: CollectedPreload[] = c.get('bfCollectedPreloads') || []
    const outputSet: Set<string> = c.get('bfOutputScripts') || new Set()
    const { manifest, base, entryRoots } = props
    // `entryRoots` extends both the walk-root set AND the `excluded` set.
    // Walk-root so the root's `stubDeps` get visited (the manually-mounted
    // component never SSR'd, so it isn't in `bfOutputScripts`). Excluded
    // so the root's own `.client.js` isn't re-emitted — the caller's
    // inline `<script type="module">import "X.client.js"; render(...)`
    // already loaded it. See #1431.
    const roots = entryRoots && entryRoots.length > 0
      ? new Set([...outputSet, ...entryRoots])
      : outputSet
    if (entryRoots) for (const r of entryRoots) outputSet.add(r)
    const stubScripts = manifest && base
      ? collectStubDepScripts(manifest, base, roots, outputSet)
      : new Map<string, CollectedScript>()
    // Record stub-derived names on the same context flag so any later
    // SSR pass (e.g. a Suspense boundary that renders after this point)
    // won't double-emit the same `.client.js`. The flag's name keeps
    // it symmetric with the snippet in `addScriptCollection`.
    if (stubScripts.size > 0) c.set('bfOutputScripts', outputSet)

    // Reverse script order so child components load before parents.
    // During SSR, parent components render first and collect their scripts,
    // then child components add their scripts. But for hydration, children
    // need to register their templates before parents try to use createComponent().
    // barefoot.js must stay first since it provides the runtime.
    //
    // Stub-derived scripts must come BEFORE the component scripts in the
    // emitted order — `<script type="module">` tags evaluate in document
    // order with microtask checkpoints between them, so a parent's
    // `hydrate()`-scheduled walk fires (and its `init` calls
    // `createComponent(...)` against the stub) before any later module
    // script has registered. Within stubScripts, `collectStubDepScripts`
    // already returns DFS post-order (deps before their dependent), so
    // a chain A→B→C ships C, B, then the component bundle that stubs A.
    const barefootScript = scripts.find(s => s.src.includes('barefoot.js'))
    const componentScripts = scripts.filter(s => !s.src.includes('barefoot.js'))
    const finalScripts = [
      ...(barefootScript ? [barefootScript] : []),
      ...stubScripts.values(),
      ...componentScripts.reverse(),
    ]

    // Preloads carry no execution-order constraint the way scripts do (they
    // are just hints, not code that runs) — insertion order is emitted as-
    // is, ahead of every `<script type="module">` tag, so the browser sees
    // the hint before it would otherwise discover the same chunk as an
    // import of one of those scripts.
    return (
      <Fragment>
        {preloads.map(({ href }) => (
          <link rel="modulepreload" crossorigin="" href={href} />
        ))}
        {finalScripts.map(({ src }) => (
          <script type="module" src={src} />
        ))}
      </Fragment>
    )
  } catch {
    // Context unavailable (e.g., not using jsxRenderer)
    return null
  }
}

/**
 * Register `urls` (a component's resolved script URLs for THIS render) into
 * the same request-context collector `BfScripts` reads, and return the
 * subset that must be rendered INLINE right here instead — see
 * `BfScripts`'s docstring on `bfScriptsRendered` (a component rendering
 * after `<BfScripts />` has already run, e.g. inside a Suspense boundary,
 * can't rely on the end-of-body collector; its scripts have to ship inline
 * at the point of render for streaming to deliver them at all).
 *
 * `HonoAdapter.generate()` calls this directly from CODEGEN — one call per
 * rendered component, with `urls` baked in as
 * `AdapterGenerateOptions.scriptAssets` (the Vite plugin's already-resolved,
 * manifest-hashed or dev-origin URL list). Two properties follow from that:
 *
 * - No separate `barefoot.js` runtime registration: `scriptAssets` under
 *   Vite is just the component's own bundled entry (see
 *   `@barefootjs/vite`'s `resolveScriptAssets` docstring) — the
 *   `@barefootjs/client` runtime arrives as a shared ESM chunk that entry
 *   imports, which the browser follows on its own with no extra
 *   `<script src>` needed. Go's `.Scripts.Register` calls (generated by
 *   `GoTemplateAdapter`) make exactly the same simplification for the same
 *   reason.
 * - Dedup keys on the URL itself (there is no separate `componentId` to key
 *   by): rendering the SAME component N times (e.g. inside a `.map()`) or
 *   two different components that happen to share a chunk both correctly
 *   collapse to one `<script>` tag.
 *
 * Swallows a missing request context (no `jsxRenderer` in the render path),
 * returning `[]` — SSR still renders, just without hydration scripts.
 */
export function registerComponentScripts(urls: string[]): string[] {
  try {
    const c = useRequestContext()
    const scripts: CollectedScript[] = c.get('bfCollectedScripts') || []
    const outputScripts: Set<string> = c.get('bfOutputScripts') || new Set()
    const rendered = c.get('bfScriptsRendered')
    const inline: string[] = []
    for (const src of urls) {
      if (outputScripts.has(src)) continue
      outputScripts.add(src)
      if (rendered) inline.push(src)
      else scripts.push({ src })
    }
    c.set('bfCollectedScripts', scripts)
    c.set('bfOutputScripts', outputScripts)
    return inline
  } catch {
    return []
  }
}

/**
 * Register `urls` (a component's resolved TRANSITIVE-chunk preload URLs for
 * THIS render, per `AdapterGenerateOptions.preloadAssets`) into the same
 * request-context collector `BfScripts` reads, and return the subset that
 * must be rendered INLINE right here instead — same
 * already-rendered-`<BfScripts />` escape hatch as `registerComponentScripts`
 * (see that function's docstring), and the same reasons apply: a component
 * whose SSR happens inside a Suspense boundary that renders after
 * `<BfScripts />` has already flushed can't rely on the end-of-body
 * collector.
 *
 * Kept as a SEPARATE collector (`bfCollectedPreloads` / `bfOutputPreloads`)
 * from `registerComponentScripts`'s `bfCollectedScripts` /
 * `bfOutputScripts` — a preload URL and a script URL are never the same
 * concern (preloads are the entry's TRANSITIVE deps, never the entry
 * itself — see `AdapterGenerateOptions.preloadAssets`), so there is no
 * cross-dedup to do between the two sets; keeping them separate avoids
 * conflating "this was preloaded" with "this was registered as a script".
 *
 * Dedup keys on the URL itself, same as `registerComponentScripts`:
 * rendering the SAME component N times (e.g. inside a `.map()`), or two
 * different components that happen to share a transitive chunk, both
 * correctly collapse to one `<link rel="modulepreload">` tag.
 *
 * Swallows a missing request context, returning `[]` — SSR still renders,
 * just without preload hints.
 */
export function registerComponentPreloads(urls: string[]): string[] {
  try {
    const c = useRequestContext()
    const preloads: CollectedPreload[] = c.get('bfCollectedPreloads') || []
    const outputPreloads: Set<string> = c.get('bfOutputPreloads') || new Set()
    const rendered = c.get('bfScriptsRendered')
    const inline: string[] = []
    for (const href of urls) {
      if (outputPreloads.has(href)) continue
      outputPreloads.add(href)
      if (rendered) inline.push(href)
      else preloads.push({ href })
    }
    c.set('bfCollectedPreloads', preloads)
    c.set('bfOutputPreloads', outputPreloads)
    return inline
  } catch {
    return []
  }
}

/**
 * Wrap `jsx` with a leading `<link rel="modulepreload">` per entry in
 * `inlinePreloads` and a trailing `<script type="module">` per entry in
 * `inlineScripts` (the return values of `registerComponentPreloads` and
 * `registerComponentScripts` respectively) — a single shared function
 * every generated component imports, rather than per-file duplicated
 * inline-asset logic. Returns `jsx` unchanged when both are empty (the
 * common case: collected, not inline).
 *
 * `inlinePreloads` defaults to `[]` so existing generated call sites that
 * only ever pass `inlineScripts` (a component with `scriptAssets` but no
 * `preloadAssets`) keep compiling and behaving exactly as before.
 */
export function wrapWithInlineScripts(jsx: unknown, inlineScripts: string[], inlinePreloads: string[] = []): JSX.Element {
  if (inlineScripts.length === 0 && inlinePreloads.length === 0) return jsx as JSX.Element
  return (
    <Fragment>
      {inlinePreloads.map(href => <link rel="modulepreload" crossorigin="" href={href} />)}
      {jsx as never}
      {inlineScripts.map(src => <script type="module" src={src} />)}
    </Fragment>
  )
}

/**
 * Walk stub-rewrite edges from each manifest entry in `roots`,
 * returning the script URLs for every transitively reachable
 * `.client.js` in **DFS post-order** — every dep precedes its
 * dependent in iteration order. Skips any name already present in
 * `excluded` (these have a script tag elsewhere). Mutates `excluded`
 * to record every dep that's been resolved so the caller can pass
 * it to the next SSR pass without double-emitting. Exported for tests.
 *
 * Typical call shape: `roots` ⊆ `excluded`. The caller passes the
 * set of components whose SSR function already pushed a `<script>`
 * (`bfOutputScripts`) as BOTH arguments — "these are already
 * emitted, now walk their stubDeps." A `roots` value already in
 * `excluded` is still walked (we need its `stubDeps`); a `dep`
 * already in `excluded` is recorded as visited but not re-emitted.
 *
 * Why post-order: `<script type="module">` tags evaluate in document
 * order with microtask checkpoints between them, so the first
 * script's `hydrate()`-scheduled walk fires before any later
 * module loads. A chain A→B→C must ship C, B, then A's bundle —
 * BFS order (B, C) would let B's hydration call
 * `createComponent('C', ...)` against an empty registry. Post-order
 * also handles DAG edges like A→B, A→C, C→B correctly
 * (deepest-first, dependencies-first).
 *
 * Cycle-safe: a visited set short-circuits any A → B → A loop.
 */
export function collectStubDepScripts(
  manifest: BarefootBuildManifest,
  base: string,
  roots: Iterable<string>,
  excluded: Set<string>,
): Map<string, CollectedScript> {
  const result = new Map<string, CollectedScript>()
  const prefix = base.endsWith('/') ? base : base + '/'
  const visited = new Set<string>()

  function visit(name: string): void {
    if (name === '__barefoot__') return
    if (visited.has(name)) return
    visited.add(name)
    const entry = manifest[name]
    if (entry?.stubDeps) {
      // Recurse FIRST so deps are emitted before this node — that's
      // what produces post-order. Cycles short-circuit at the
      // `visited.has(name)` check at the top of each call.
      for (const dep of entry.stubDeps) visit(dep)
    }
    if (excluded.has(name)) return
    excluded.add(name)
    if (entry?.clientJs) {
      const src = prefix + relPathFromComponentsBase(entry.clientJs)
      result.set(name, { src })
    }
  }

  for (const name of roots) visit(name)
  return result
}
