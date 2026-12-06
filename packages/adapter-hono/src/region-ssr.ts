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

interface RegionProps {
  id?: string
  asChild?: boolean
  children?: unknown
}

type SeamHolder = { __bf_regionRenderer?: (props: RegionProps) => unknown }

function regionError(message: string): Error {
  return new Error(`[barefootjs] ${message} (spec/router.md "Regions")`)
}

/** The single element child of `<Region asChild>`, blank text ignored. */
function onlyElementChild(children: unknown): unknown {
  const list = (Array.isArray(children) ? children.flat(Infinity) : [children])
    .filter(c => c !== null && c !== undefined && c !== false && !(typeof c === 'string' && c.trim() === ''))
  const only = list[0]
  if (list.length !== 1 || !isValidElement(only) || typeof (only as { tag?: unknown }).tag !== 'string') {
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
  if (asChild) return cloneElement(onlyElementChild(children) as Parameters<typeof cloneElement>[0], marker)
  return jsx('div', marker, ...((Array.isArray(children) ? children : [children]) as never[]))
}

;(globalThis as unknown as SeamHolder).__bf_regionRenderer = renderRegion
