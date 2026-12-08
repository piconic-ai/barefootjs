/**
 * Scope ids of shapes the shared corpus (`scope-id-corpus.ts`) does not hold
 * every adapter to: each renders with the Hono reference and through the
 * Blade runtime and compares every scope id raw, in document order. The
 * expectation is always Hono's (AGENTS.md, "Reference Adapter").
 *
 * The shapes are the ones where Blade decides something at render that Hono
 * decides from the DOM: a permanent key read from a memo, a computed key that
 * comes out empty inside another unit, a component whose root branches differ
 * in the unit they open, an index key after a `.filter()`, and a call written
 * around a layout inside a region.
 */

import { describe, test, expect } from 'bun:test'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { MINT_ROOT_PROPS, scopeRefsOf } from '../../../adapter-tests/src/scope-id-corpus'
import { BladeAdapter } from '../adapter'
import { renderBladeComponent, BladeNotAvailableError } from '../test-render'

const NOTE = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(v => v + 1)}>{label}{n()}</button>
}
`

const LAYOUT = `
export function Layout(props: { children?: any }) {
  return <div>{props.children}</div>
}
`

interface Shape {
  title: string
  componentName: string
  source: string
  components?: Record<string, string>
  props?: Record<string, unknown>
}

const refs = (html: string) => scopeRefsOf(html).map(r => `${r.marker}=${r.id}`)

async function idsOf(shape: Shape): Promise<{ hono: string[]; jinja: string[]; again: string[] }> {
  const props = { ...(shape.props ?? {}), ...MINT_ROOT_PROPS }
  const common = { source: shape.source, components: { './note.tsx': NOTE, './layout.tsx': LAYOUT, ...shape.components }, componentName: shape.componentName, props }
  const hono = await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
  const once = () => renderBladeComponent({ ...common, adapter: new BladeAdapter() })
  const first = await once()
  return { hono: refs(hono), jinja: refs(first), again: refs(await once()) }
}

const SHAPES: Shape[] = [
  {
    title: 'a permanent key read from a memo names the unit the first render shows',
    componentName: 'Panel',
    props: { name: 'news' },
    source: `
'use client'
import { createMemo } from '@barefootjs/client'
import { Note } from './note'
export function Panel({ name }: { name: string }) {
  const key = createMemo(() => 'dock-' + name)
  return (
    <div data-bf-permanent={key()}>
      <Note label="x" />
    </div>
  )
}
`,
  },
  ...[true, false].map((on): Shape => ({
    title: `an inner permanent key that is ${on ? 'set' : 'empty'} keeps the enclosing permanent unit`,
    componentName: 'Nested',
    props: { dock: on ? 'inner' : '' },
    source: `
'use client'
import { Note } from './note'
export function Nested({ dock }: { dock: string }) {
  return (
    <section data-bf-permanent="outer">
      <div data-bf-permanent={dock}>
        <Note label="x" />
      </div>
    </section>
  )
}
`,
  })),
  ...[true, false].map((pinned): Shape => ({
    title: `a component whose root branches differ in their unit renders the ${pinned ? 'permanent' : 'plain'} branch`,
    componentName: 'Dock',
    props: { pinned },
    source: `
'use client'
import { Note } from './note'
export function Dock({ pinned }: { pinned: boolean }) {
  if (pinned) {
    return (
      <div data-bf-permanent="dock">
        <Note label="x" />
      </div>
    )
  }
  return (
    <div>
      <Note label="x" />
    </div>
  )
}
`,
  })),
  ...[true, false].map((pinned): Shape => ({
    title: `a varying root with a nested element renders the ${pinned ? 'permanent' : 'plain'} branch`,
    componentName: 'Dock',
    props: { pinned },
    source: `
'use client'
import { Note } from './note'
export function Dock({ pinned }: { pinned: boolean }) {
  if (pinned) {
    return (
      <div data-bf-permanent="dock">
        <section>
          <Note label="x" />
        </section>
      </div>
    )
  }
  return (
    <div>
      <section>
        <Note label="x" />
      </section>
    </div>
  )
}
`,
  })),
  {
    title: 'a loop below a permanent root that reuses the key variable name keeps the root unit',
    componentName: 'Rack',
    props: { dock: 'outer', items: ['row'] },
    source: `
'use client'
import { Note } from './note'
export function Rack({ dock, items }: { dock: string; items: string[] }) {
  return (
    <main data-bf-permanent={dock}>
      {items.map(dock => <Note key={dock} label={dock} />)}
    </main>
  )
}
`,
  },
  {
    title: 'an index key after a filter is the index of the filtered list',
    componentName: 'Shelf',
    props: { items: ['skip', 'keep', 'also'] },
    source: `
'use client'
import { Note } from './note'
export function Shelf({ items }: { items: string[] }) {
  return (
    <ul>
      {items.filter(x => x !== 'skip').map((x, i) => <Note key={i} label={x} />)}
    </ul>
  )
}
`,
  },
  {
    title: 'a layout inside a region leaves its children in the region',
    componentName: 'Shell',
    source: `
'use client'
import { Region } from '@barefootjs/client'
import { Layout } from './layout'
import { Note } from './note'
export function Shell() {
  return (
    <div>
      <Region id="main">
        <Layout>
          <Note label="x" />
        </Layout>
      </Region>
    </div>
  )
}
`,
  },
  {
    title: 'a client child written directly inside a region keeps the region unit',
    componentName: 'Shell',
    source: `
'use client'
import { Region } from '@barefootjs/client'
import { Note } from './note'
export function Shell() {
  return (
    <div>
      <Region id="main">
        <Note label="x" />
      </Region>
    </div>
  )
}
`,
  },
  {
    title: 'a loop inside a region keys its rows in the region unit',
    componentName: 'Feed',
    props: { items: ['a', 'b'] },
    source: `
'use client'
import { Region } from '@barefootjs/client'
import { Note } from './note'
export function Feed({ items }: { items: string[] }) {
  return (
    <div>
      <Region id="feed">
        {items.map((x, i) => <Note key={x} label={x} />)}
      </Region>
    </div>
  )
}
`,
  },
  {
    title: 'two loops in one component keep their rows apart by call site',
    componentName: 'Pair',
    props: { left: ['a', 'b'], right: ['a', 'b'] },
    source: `
'use client'
import { Note } from './note'
export function Pair({ left, right }: { left: string[]; right: string[] }) {
  return (
    <div>
      <ul>{left.map((x, i) => <Note key={i} label={x} />)}</ul>
      <ol>{right.map((x, i) => <Note key={i} label={x} />)}</ol>
    </div>
  )
}
`,
  },
]

describe('blade scope ids: shapes where the template decides at render', () => {
  for (const shape of SHAPES) {
    test(shape.title, async () => {
      let ids
      try {
        ids = await idsOf(shape)
      } catch (err) {
        if (err instanceof BladeNotAvailableError) return
        throw err
      }
      expect(ids.jinja).toEqual(ids.hono)
      expect(ids.again).toEqual(ids.jinja)
    }, 60_000)
  }
})
