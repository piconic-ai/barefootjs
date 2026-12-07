/**
 * `<Region>` in a hand-written hono/jsx template (spec/router.md "Regions").
 *
 * A compiled tree never calls `Region`: the compiler lowers it to a
 * `bf-region` marker. A hand-written layout (a `jsxRenderer` shell, a page
 * rendered with `renderToHtml`) is plain hono/jsx, so it does call the
 * `@barefootjs/client` export. That export delegates to the renderer this
 * module publishes on the `globalThis.__bf_regionRenderer` seam, without
 * importing `@barefootjs/client` (which would risk a second client instance).
 *
 * Without the compiler there is no file to derive an id from, so `id` is
 * required. `asChild` puts the marker on the single element child instead of a
 * wrapper `<div>`, as in a compiled tree.
 *
 * Side-effect module: imported by `app.ts` and `render.ts`, so any Hono app or
 * `renderToHtml` host has it.
 */

import { BF_REGION, isValidRegionId } from '@barefootjs/shared'
import { cloneElement, isValidElement, jsx } from 'hono/jsx'
import { bfRegionUnit, linkChildren, unitNode } from './scope-ids.ts'

interface RegionProps {
  id?: string
  asChild?: boolean
  children?: unknown
}

type SeamHolder = { __bf_regionRenderer?: (props: RegionProps) => unknown }

function regionError(message: string): Error {
  return new Error(`[barefootjs] ${message} (spec/router.md "Regions")`)
}

/**
 * Hono builds a few intrinsic tags (`<form>`, `<button>`, `<link>`, …) as
 * function-backed nodes so it can hoist or enhance them. Their `tag` is then
 * Hono's own function, not a string. The set holds those functions by
 * identity (asked of `jsx` itself, so a minifier renaming them is harmless);
 * any other function tag is a user component.
 */
const FUNCTION_BACKED_INTRINSICS: ReadonlySet<unknown> = new Set(
  ['form', 'button', 'input', 'link', 'meta', 'script', 'style', 'title']
    .map(name => (jsx(name, {}) as { tag: unknown }).tag)
    .filter(tag => typeof tag === 'function'),
)

function isHtmlElement(node: unknown): boolean {
  if (!isValidElement(node)) return false
  const tag = (node as { tag?: unknown }).tag
  return typeof tag === 'string' ? tag !== '' : FUNCTION_BACKED_INTRINSICS.has(tag)
}

/**
 * The single element child of `<Region asChild>`. The JSX transform already
 * drops formatting whitespace, so any text that reaches here was written on
 * purpose and counts as a child, as the compiler counts it (BF028).
 */
function onlyElementChild(children: unknown): unknown {
  const list = (Array.isArray(children) ? children.flat(Infinity) : [children])
    .filter(c => c !== null && c !== undefined && typeof c !== 'boolean' && c !== '')
  const only = list[0]
  if (list.length !== 1 || !isHtmlElement(only)) {
    throw regionError('<Region asChild> needs exactly one HTML element child')
  }
  return only
}

export function renderRegion(props: RegionProps): unknown {
  const { id, asChild, children } = props
  if (typeof id !== 'string' || id === '') {
    throw regionError('<Region> in a hand-written template needs an explicit id')
  }
  if (!isValidRegionId(id)) {
    throw regionError(`<Region> id "${id}" may only contain letters, digits, '_', '.', ':' and '-'`)
  }
  const marker = { [BF_REGION]: id }
  // The region's children render inside its unit, and the tree they are
  // linked into starts here (their call paths count from this element).
  const inside = (content: unknown) => unitNode(bfRegionUnit(id), content)
  if (asChild) {
    const only = onlyElementChild(children) as { props: { children?: unknown } }
    const region = cloneElement(only as Parameters<typeof cloneElement>[0], marker, inside(only.props.children))
    linkChildren(region)
    return region
  }
  const region = jsx('div', marker, inside(children) as never)
  linkChildren(region)
  return region
}

;(globalThis as unknown as SeamHolder).__bf_regionRenderer = renderRegion
