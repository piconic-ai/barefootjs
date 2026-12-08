/**
 * Scope ids of shapes the shared corpus (`scope-id-corpus.ts`) does not hold
 * every adapter to: each renders with the Hono reference and through the
 * Xslate runtime and compares every scope id raw, in document order. The
 * expectation is always Hono's (AGENTS.md, "Reference Adapter").
 *
 * The shapes are the ones where Xslate decides something at render that Hono
 * decides from the DOM: a permanent key read from a memo, a computed key that
 * comes out empty inside another unit, a component whose root branches differ
 * in the unit they open, an index key after a `.filter()`, and a call written
 * around a layout inside a region.
 */

import { describe, test, expect } from 'bun:test'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { MINT_ROOT_PROPS, scopeRefsOf } from '../../../adapter-tests/src/scope-id-corpus'
import { XslateAdapter } from '../adapter'
import { renderXslateComponent, XslateNotAvailableError } from '../test-render'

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

async function idsOf(shape: Shape): Promise<{ hono: string[]; xslate: string[]; again: string[] }> {
  const props = { ...(shape.props ?? {}), ...MINT_ROOT_PROPS }
  const common = { source: shape.source, components: { './note.tsx': NOTE, './layout.tsx': LAYOUT, ...shape.components }, componentName: shape.componentName, props }
  const hono = await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
  const once = () => renderXslateComponent({ ...common, adapter: new XslateAdapter() })
  const first = await once()
  return { hono: refs(hono), xslate: refs(first), again: refs(await once()) }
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
  {
    title: 'rows of a component whose root branches differ keep the id each branch reserves',
    componentName: 'Board',
    props: { items: [{ k: 'a', pin: true }, { k: 'a', pin: false }, { k: 'a', pin: true }] },
    components: {
      './dock.tsx': `
'use client'
export function Dock({ pinned }: { pinned: boolean }) {
  if (pinned) {
    return <div data-bf-permanent="dock">pinned</div>
  }
  return <div>plain</div>
}
`,
    },
    source: `
'use client'
import { Dock } from './dock'
export function Board({ items }: { items: { k: string; pin: boolean }[] }) {
  return (
    <section>
      {items.map(x => (
        <Dock key={x.k} pinned={x.pin} />
      ))}
    </section>
  )
}
`,
  },
  ...['', 'inner'].map((inner): Shape => ({
    title: `a loop below nested permanent keys reads the enclosing key outside the loop binding (inner key ${inner === '' ? 'empty' : 'set'})`,
    componentName: 'Shell',
    props: { dock: 'café-☃', inner, items: ['skip', 'two'] },
    source: `
'use client'
import { Note } from './note'
export function Shell({ dock, inner, items }: { dock: string; inner: string; items: string[] }) {
  return (
    <div>
      <section data-bf-permanent={dock}>
        <div data-bf-permanent={inner}>
          {items.map(dock => (
            <Note key={dock} label={dock} />
          ))}
        </div>
      </section>
    </div>
  )
}
`,
  })),
  ...['', 'inner'].map((inner): Shape => ({
    title: `a loop in the children of a call with a computed permanent key reads the enclosing key outside the loop binding (call key ${inner === '' ? 'empty' : 'set'})`,
    componentName: 'Shell',
    props: { dock: 'café-☃', inner, items: ['skip', 'two'] },
    source: `
'use client'
import { Layout } from './layout'
import { Note } from './note'
export function Shell({ dock, inner, items }: { dock: string; inner: string; items: string[] }) {
  return (
    <div>
      <section data-bf-permanent={dock}>
        <Layout data-bf-permanent={inner}>
          {items.map(dock => (
            <Note key={dock} label={dock} />
          ))}
        </Layout>
      </section>
    </div>
  )
}
`,
  })),
  {
    title: 'a loop binding named like a generated local keeps its own value',
    componentName: 'Shell',
    props: { dock: 'outer', inner: '', items: ['row'] },
    source: `
'use client'
import { Note } from './note'
export function Shell({ dock, inner, items }: { dock: string; inner: string; items: string[] }) {
  return (
    <div>
      <section data-bf-permanent={dock}>
        <section data-bf-permanent={inner}>
          {items.map(_bf_u0 => (
            <Note key={_bf_u0} label={_bf_u0} />
          ))}
        </section>
      </section>
    </div>
  )
}
`,
  },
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
    props: { dock: 'outer', inner: '', items: ['row'] },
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
]

describe('xslate scope ids: shapes where the template decides at render', () => {
  for (const shape of SHAPES) {
    test(shape.title, async () => {
      let ids
      try {
        ids = await idsOf(shape)
      } catch (err) {
        if (err instanceof XslateNotAvailableError) return
        throw err
      }
      expect(ids.xslate).toEqual(ids.hono)
      expect(ids.again).toEqual(ids.xslate)
    }, 60_000)
  }
})

describe('xslate scope ids: a prop that cannot cross a unit', () => {
  // A signal read passed into a region is data the region's own root cannot
  // hold: Hono throws while rendering, so the runtime must fail the render too
  // (spec/scope-ids.md "Ownership across units"), not warn and write a root
  // with an empty id.
  const SHELL = `
'use client'
import { Region, createSignal } from '@barefootjs/client'
import { Note } from './note'
export function Shell() {
  const [n] = createSignal('a')
  return (
    <div>
      <Region id="r">
        <Note label={n()} />
      </Region>
    </div>
  )
}
`
  test('the render fails, as the reference does', async () => {
    const common = { source: SHELL, components: { './note.tsx': NOTE }, componentName: 'Shell', props: { ...MINT_ROOT_PROPS } }
    await expect(renderHonoComponent({ ...common, adapter: new HonoAdapter() })).rejects.toThrow()
    try {
      await expect(renderXslateComponent({ ...common, adapter: new XslateAdapter() })).rejects.toThrow(/is rendered in the region/)
    } catch (err) {
      if (err instanceof XslateNotAvailableError) return
      throw err
    }
  }, 60_000)
})
