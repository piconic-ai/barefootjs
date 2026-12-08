/**
 * Scope-id parity of shapes the shared corpus does not hold yet: each source is
 * rendered with the Hono reference and with the ERB adapter, minting the root
 * (`__instanceId: null`), and the `bf-s` ids must be equal in document order
 * (spec/scope-ids.md). These pin the placement the ERB adapter emits from the
 * IR (`src/adapter/scope-placement.ts`): the unit a call renders in, and the row
 * a loop passes down.
 */

import { describe, test, expect } from 'bun:test'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter'
import { ErbAdapter } from '../adapter'
import { renderErbComponent, ErbNotAvailableError } from '../test-render'

const LEAF = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Leaf({ name }: { name: string }) {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(v => v + 1)}>{name}{n()}</button>
}
`

interface Shape {
  name: string
  source: string
  props?: Record<string, unknown>
}

const SHAPES: Shape[] = [
  {
    // A permanent node whose key is computed and comes out empty opens no
    // unit: the child is in the region around it.
    name: 'an empty permanent key inside a region keeps the region',
    source: `
'use client'
import { createSignal, Region } from '@barefootjs/client'
import { Leaf } from './leaf'
export function Shell({ marker }: { marker: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Region id="main">
        <section data-bf-permanent={marker}>
          <Leaf name="a" />
        </section>
      </Region>
    </div>
  )
}
`,
    props: { marker: '' },
  },
  {
    name: 'a non-empty permanent key inside a region is the permanent unit',
    source: `
'use client'
import { createSignal, Region } from '@barefootjs/client'
import { Leaf } from './leaf'
export function Shell({ marker }: { marker: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Region id="main">
        <section data-bf-permanent={marker}>
          <Leaf name="a" />
        </section>
      </Region>
    </div>
  )
}
`,
    props: { marker: 'dock' },
  },
  {
    // The map index counts the rows that pass the filter, as in JS.
    name: 'a row index after a filter counts the rows that pass',
    source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Leaf } from './leaf'
export function Shell({ rows }: { rows: { name: string; show: boolean }[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {rows.filter(r => r.show).map(r => <><Leaf name={r.name} /></>)}
    </ul>
  )
}
`,
    props: { rows: [{ name: 'a', show: false }, { name: 'b', show: true }, { name: 'c', show: true }] },
  },
  {
    name: 'an index key after a filter is the post-filter index',
    source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Leaf } from './leaf'
export function Shell({ rows }: { rows: { name: string; show: boolean }[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {rows.filter(r => r.show).map((r, i) => <li key={i}><Leaf name={r.name} /></li>)}
    </ul>
  )
}
`,
    props: { rows: [{ name: 'a', show: false }, { name: 'b', show: true }, { name: 'c', show: true }] },
  },
  {
    // The outer key is read where its element opens: a loop below binds the
    // same name again.
    name: 'an enclosing permanent key is read where its element opens',
    source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Leaf } from './leaf'
export function Shell({ item, marker, rows }: { item: string; marker: string; rows: { name: string }[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <section data-bf-permanent={item}>
        <div data-bf-permanent={marker}>
          {rows.map(item => <Leaf key={item.name} name={item.name} />)}
        </div>
      </section>
    </div>
  )
}
`,
    props: { item: 'outer', marker: '', rows: [{ name: 'a' }, { name: 'b' }] },
  },
]

const scopeIds = (html: string): string[] => [...html.matchAll(/ bf-s="([^"]+)"/g)].map(m => m[1]!)
const dataKeys = (html: string): string[] => [...html.matchAll(/ data-key="([^"]*)"/g)].map(m => m[1]!)

describe('erb scope-id parity with the reference', () => {
  for (const shape of SHAPES) {
    test(shape.name, async () => {
      const base = { source: shape.source, components: { './leaf.tsx': LEAF }, componentName: 'Shell' }
      const props = { ...(shape.props ?? {}), __instanceId: null }
      const hono = await renderHonoComponent({ ...base, adapter: new HonoAdapter(), props: structuredClone(props) })
      let erb: string
      try {
        erb = await renderErbComponent({ ...base, adapter: new ErbAdapter(), props: structuredClone(props) })
      } catch (e) {
        if (e instanceof ErbNotAvailableError) return
        throw e
      }
      expect(scopeIds(erb)).toEqual(scopeIds(hono))
      expect(dataKeys(erb)).toEqual(dataKeys(hono))
    })
  }
})
