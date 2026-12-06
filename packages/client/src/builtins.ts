/**
 * Compiler built-in JSX tags: `<Async>` and `<Region>`.
 *
 * These are recognised by the BarefootJS compiler **structurally** — by
 * their import from `@barefootjs/client` (`ir.metadata.imports`), never by
 * a bare capitalized tag-name match — and are compiled away: `<Async>`
 * lowers to a streaming boundary (e.g. Hono `<Suspense>`) and `<Region>`
 * lowers to a `bf-region` page-lifecycle boundary (spec/router.md). No
 * runtime value survives in the emitted output; the compiler also elides
 * the import on emit so it never lingers as a phantom runtime import.
 *
 * The real exports here exist so authors can `import { Async, Region }`
 * with full prop-checking and completion, the same way Solid imports
 * `<Show>` / `<Suspense>` from `solid-js`. Importing them is what tells the
 * compiler the tag is the built-in (and keeps a user's own `<Async>` /
 * `<Region>` component from colliding with it).
 *
 * If one of these ever executes, the JSX was rendered outside the
 * BarefootJS compiler pipeline — that's a bug. See
 * piconic-ai/barefootjs#1915.
 */

function compiledAway(name: string): never {
  throw new Error(
    `[barefootjs] <${name}> is a compiler built-in and is compiled away. ` +
      `If you are seeing this at runtime, the JSX was rendered without going ` +
      `through the BarefootJS compiler — please report a bug.`,
  )
}

/**
 * Props of the `<Async>` built-in.
 *
 * @since 0.15.0
 * @stability beta
 */
export interface AsyncProps {
  /** UI rendered while the streamed children resolve. */
  fallback: unknown
  /** Content streamed in once resolved. */
  children?: unknown
}

/**
 * Props of the `<Region>` built-in.
 *
 * @since 0.15.0
 * @stability beta
 */
export interface RegionProps {
  /**
   * The region id, as a string literal (letters, digits, `_ . : -`). The
   * router matches a region across pages by it. Omitted, the compiler derives
   * one from the file and the region's position in it.
   *
   * @since 0.43.0
   */
  id?: string
  /**
   * Put the region marker on the single HTML element child instead of a
   * wrapper `<div>`. A navigation swaps the region's children and keeps that
   * element, so its own attributes stay as first rendered.
   *
   * @since 0.43.0
   */
  asChild?: boolean
  /** The page-lifecycle subtree the router disposes / re-hydrates on navigation. */
  children?: unknown
}

/**
 * Streaming async boundary. Lowered by the compiler to the adapter's
 * streaming primitive (Hono `<Suspense>`); `fallback` is shown until the
 * children resolve. Compiled away — never executes at runtime.
 *
 * @example
 * ```tsx
 * import { Async } from '@barefootjs/client'
 *
 * export function Page() {
 *   return (
 *     <Async fallback={<p>Loading comments…</p>}>
 *       <Comments />
 *     </Async>
 *   )
 * }
 * ```
 *
 * @since 0.15.0
 * @stability beta
 */
// Return type is `any` so the built-in satisfies every adapter's
// `JSX.Element` regardless of the active `jsxImportSource`.
export function Async(_props: AsyncProps): any {
  return compiledAway('Async')
}

/**
 * Page-lifecycle boundary (spec/router.md). Lowered by the compiler to a
 * wrapper element carrying a deterministic `bf-region` marker the client
 * router matches on. In a compiled tree it is compiled away. In a
 * hand-written template (no compiler) it renders through the adapter's
 * runtime renderer and needs an explicit `id`.
 *
 * @example
 * ```tsx
 * import { Region } from '@barefootjs/client'
 *
 * // The router disposes and re-hydrates only what is inside <Region> on a
 * // navigation; the header outside it survives untouched.
 * export function Layout(props: { children?: unknown }) {
 *   return (
 *     <>
 *       <SiteHeader />
 *       <Region>{props.children}</Region>
 *     </>
 *   )
 * }
 * ```
 *
 * @since 0.15.0
 * @stability beta
 */
// Return type is `any` so the built-in satisfies every adapter's
// `JSX.Element` regardless of the active `jsxImportSource`.
export function Region(props: RegionProps): any {
  // A hand-written template (no compiler) renders through the renderer its
  // adapter publishes on this seam (`@barefootjs/hono` does, in
  // `region-ssr.ts`). Without one, `<Region>` was meant to be compiled away.
  const render = (globalThis as { __bf_regionRenderer?: (props: RegionProps) => unknown }).__bf_regionRenderer
  if (typeof render === 'function') return render(props)
  return compiledAway('Region')
}
