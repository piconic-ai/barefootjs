/**
 * Scope ids of shapes the shared corpus (`scope-id-corpus.ts`) does not hold
 * every adapter to: each renders with the Hono reference and through the
 * Rust runtime and compares every scope id raw, in document order. The
 * expectation is always Hono's (AGENTS.md, "Reference Adapter").
 *
 * The shapes are the ones where the template decides something at render that Hono
 * decides from the DOM: a permanent key read from a memo, a computed key that
 * comes out empty inside another unit, a component whose root branches differ
 * in the unit they open, an index key after a `.filter()`, and a call written
 * around a layout inside a region.
 */

import { describe, test, expect } from 'bun:test'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { MINT_ROOT_PROPS, scopeRefsOf } from '../../../adapter-tests/src/scope-id-corpus'
import { MinijinjaAdapter } from '../adapter'
import { renderMinijinjaComponent, RustNotAvailableError } from '../test-render'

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
  const once = () => renderMinijinjaComponent({ ...common, adapter: new MinijinjaAdapter() })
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
    title: 'a loop parameter spelled like a local the template generates keeps the root unit',
    componentName: 'Rack',
    props: { dock: 'outer', inner: 'inner', items: ['row'] },
    source: `
'use client'
import { Note } from './note'
export function Rack({ dock, inner, items }: { dock: string; inner: string; items: string[] }) {
  return (
    <main data-bf-permanent={dock}>
      <section data-bf-permanent={inner}>
        {items.map(__bf_unit_0 => <Note key={__bf_unit_0} label={__bf_unit_0} />)}
      </section>
    </main>
  )
}
`,
  },
  ...[true, false].flatMap((pinned) => ['wrapped', 'opened'].map((how): Shape => ({
    title: `a varying root that names the unit its call ${how === 'opened' ? 'opens' : 'sits in'} renders the ${pinned ? 'permanent' : 'plain'} branch`,
    componentName: 'Page',
    props: { pinned },
    components: {
      './dock.tsx': `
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
    },
    source: `
'use client'
import { Dock } from './dock'
export function Page({ pinned }: { pinned: boolean }) {
  return (
    ${how === 'opened' ? '<Dock pinned={pinned} data-bf-permanent="dock" />' : '<section data-bf-permanent="dock"><Dock pinned={pinned} /></section>'}
  )
}
`,
  }))),
  ...(['null', 'undefined'] as const).map((empty): Shape => ({
    title: `a row key that is ${empty} is not the empty string`,
    componentName: 'Shelf',
    props: { items: ['a', ''] },
    source: `
'use client'
import { Note } from './note'
export function Shelf({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((x) => <Note key={x ? x : ${empty}} label={x} />)}
    </ul>
  )
}
`,
  })),
  {
    title: 'a prop an author names like a placement key is only a prop',
    componentName: 'Page',
    source: `
'use client'
import { Note } from './note'
export function Page() {
  return (
    <section>
      <Note label="x" _bf_own="keep" _bf_unit="u" _bf_slot="s9" />
    </section>
  )
}
`,
  },
  {
    title: 'an imported child with a computed permanent key nested in its root',
    componentName: 'Page',
    props: { dock: 'inner' },
    components: {
      './rack.tsx': `
'use client'
import { Note } from './note'
export function Rack({ dock }: { dock: string }) {
  return (
    <main>
      <div data-bf-permanent={dock}>
        <Note label="x" />
      </div>
    </main>
  )
}
`,
    },
    source: `
'use client'
import { Rack } from './rack'
export function Page({ dock }: { dock: string }) {
  return (
    <section>
      <Rack dock={dock} />
    </section>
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
  ...[['a', 'b'], ['b', 'a']].map((order): Shape => ({
    title: `a row key read from a callback argument that shadows the root props object (rows ${order.join(', ')})`,
    componentName: 'Rows',
    props: { rows: order.map(id => ({ id })) },
    source: `
'use client'
import { Note } from './note'
export function Rows(props: { rows: { id: string }[] }) {
  return (
    <ul>
      {props.rows.map(props => <Note key={props.id} label={props.id} />)}
    </ul>
  )
}
`,
  })),
]

describe('minijinja scope ids: shapes where the template decides at render', () => {
  for (const shape of SHAPES) {
    test(shape.title, async () => {
      let ids
      try {
        ids = await idsOf(shape)
      } catch (err) {
        if (err instanceof RustNotAvailableError) return
        throw err
      }
      expect(ids.jinja).toEqual(ids.hono)
      expect(ids.again).toEqual(ids.jinja)
    }, 60_000)
  }
})

const DOCK = `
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
`

// A wrapper that hands its props on, as a layout or a slot component does.
const SLOT = `
'use client'
import { Dock } from './dock'
export function Slot(props: { pinned: boolean; onPick?: () => void }) {
  return <Dock {...props} />
}
`

const PAGE = (pinned: boolean, attrs: string, via: 'Dock' | 'Slot', decl: string) => `
'use client'
import { ${via} } from './${via.toLowerCase()}'
export function Page(props: { enabled?: boolean; rest?: Record<string, unknown>; before?: Record<string, unknown>; after?: Record<string, unknown>; onPick?: null }) {
  ${decl}
  return (
    <section>
      <${via} ${attrs.includes('$PINNED') ? attrs.replaceAll('$PINNED', String(pinned)) : `pinned={${pinned}} ${attrs}`} />
    </section>
  )
}
`

// Props apply left to right: a spread after the callback may replace it, a callback after the spread wins.
const CALLBACK_VARIANTS: { title: string; attrs: string; via?: 'Slot'; decl?: string; rest: Record<string, unknown>; before?: Record<string, unknown>; after?: Record<string, unknown>; own?: Record<string, unknown>; refusedWhenPinned: boolean }[] = [
  { title: 'a callback', attrs: 'onPick={() => {}}', rest: {}, refusedWhenPinned: true },
  { title: 'a block-bodied callback', attrs: 'onPick={() => { void 0 }}', rest: {}, refusedWhenPinned: true },
  { title: 'a callback and a later spread without it', attrs: 'onPick={() => {}} {...props.rest}', rest: {}, refusedWhenPinned: true },
  { title: 'a callback replaced by a later spread', attrs: 'onPick={() => {}} {...props.rest}', rest: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback after a spread that carries the prop', attrs: '{...props.rest} onPick={() => {}}', rest: { onPick: null }, refusedWhenPinned: true },
  { title: 'a callback between two spreads, the first carrying the prop', attrs: '{...props.before} onPick={() => {}} {...props.after}', rest: {}, before: { onPick: null }, after: {}, refusedWhenPinned: true },
  { title: 'a callback between two copies of one spread that carries the prop', attrs: '{...props.before} onPick={() => {}} {...props.before}', rest: {}, before: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback between two spreads of the props object, which carries the prop', attrs: '{...props} onPick={() => {}} {...props} pinned={$PINNED}', rest: {}, own: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback between two spreads, the last carrying the prop', attrs: '{...props.before} onPick={() => {}} {...props.after}', rest: {}, before: {}, after: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback a wrapper hands on', attrs: 'onPick={() => {}}', via: 'Slot', rest: {}, refusedWhenPinned: true },
  { title: 'a callback a wrapper hands on, replaced by a later spread', attrs: 'onPick={() => {}} {...props.rest}', via: 'Slot', rest: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback selected by a conditional that selects it', attrs: 'onPick={props.enabled ? () => {} : undefined}', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a callback selected by a conditional that selects nothing', attrs: 'onPick={props.enabled ? () => {} : undefined}', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a callback behind && that holds', attrs: 'onPick={props.enabled && (() => {})}', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a callback behind && that does not hold', attrs: 'onPick={props.enabled && (() => {})}', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a declared function and undefined', attrs: 'onPick={handler && undefined}', rest: {}, refusedWhenPinned: false },
  { title: 'a declared function or undefined', attrs: 'onPick={handler || undefined}', rest: {}, refusedWhenPinned: true },
  { title: 'a declared function and a nullish fallback', attrs: 'onPick={handler ?? undefined}', rest: {}, refusedWhenPinned: true },
  { title: 'a nullish prop with a callback fallback that is used', attrs: 'onPick={props.onPick ?? (() => {})}', rest: {}, refusedWhenPinned: true },
  { title: 'a nullish prop with a callback fallback that is not used', attrs: 'onPick={props.enabled ?? (() => {})}', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a logical expression whose operand is itself a conditional callback', attrs: 'onPick={(props.enabled ? () => {} : undefined) && (() => {})}', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a conditional whose test is a conditional callback that is selected', attrs: 'onPick={(props.enabled ? () => {} : undefined) ? handler : undefined}', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a const arrow selected by a conditional', attrs: 'onPick={props.enabled ? handler : undefined}', decl: 'const handler = () => 1', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a const arrow not selected by a conditional', attrs: 'onPick={props.enabled ? handler : undefined}', decl: 'const handler = () => 1', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a block-bodied const arrow', attrs: 'onPick={handler}', decl: 'const handler = () => { void 0 }', rest: {}, refusedWhenPinned: true },
  { title: 'a block-bodied const arrow selected by a conditional', attrs: 'onPick={props.enabled ? handler : undefined}', decl: 'const handler = () => { void 0 }', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a block-bodied const arrow not selected by a conditional', attrs: 'onPick={props.enabled ? handler : undefined}', decl: 'const handler = () => { void 0 }', rest: {}, own: { enabled: false }, refusedWhenPinned: false },
  { title: 'a function expression const', attrs: 'onPick={handler}', decl: 'const handler = function () { void 0 }', rest: {}, refusedWhenPinned: true },
  { title: 'a guard chain on a declared function', attrs: 'onPick={(handler && props.enabled && props.rest && props.before) ? handler : undefined}', rest: { x: 1 }, before: { x: 1 }, own: { enabled: true }, refusedWhenPinned: true },
  { title: 'a conditional callback a wrapper hands on', attrs: 'onPick={props.enabled ? () => {} : undefined}', via: 'Slot', rest: {}, own: { enabled: true }, refusedWhenPinned: true },
]

/** A call that hands a callee a callback, spelled as the props it passes and the declaration it reads. */
interface CallbackCase {
  attrs: string
  via?: 'Slot'
  decl?: string
  rest: Record<string, unknown>
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  own?: Record<string, unknown>
}

const outcome = async (variant: CallbackCase, pinned: boolean, adapter: 'hono' | 'minijinja'): Promise<{ result: string; message: string }> => {
  const common = {
    source: PAGE(pinned, variant.attrs, variant.via ?? 'Dock', variant.decl ?? 'function handler() { void 0 }'),
    components: { './note.tsx': NOTE, './dock.tsx': DOCK, './slot.tsx': SLOT },
    componentName: 'Page',
    props: { ...MINT_ROOT_PROPS, rest: variant.rest, before: variant.before ?? {}, after: variant.after ?? {}, ...variant.own },
  }
  try {
    const html = adapter === 'hono'
      ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
      : await renderMinijinjaComponent({ ...common, adapter: new MinijinjaAdapter() })
    return { result: refs(html).join('|'), message: '' }
  } catch (err) {
    if (err instanceof RustNotAvailableError) return { result: 'skipped', message: '' }
    return { result: 'refused', message: (err as Error).message }
  }
}

describe('minijinja scope ids: a callback given to a callee whose selected root opens a unit', () => {
  for (const variant of CALLBACK_VARIANTS) {
    for (const pinned of [true, false]) {
      test(`${variant.title}, ${pinned ? 'the permanent branch' : 'the plain branch'}`, async () => {
        const reference = await outcome(variant, pinned, 'hono')
        const actual = await outcome(variant, pinned, 'minijinja')
        if (actual.result === 'skipped') return
        const refused = pinned && variant.refusedWhenPinned
        expect(reference.result === 'refused').toBe(refused)
        expect(actual.result).toBe(reference.result)
        if (refused) expect(actual.message).toContain("'onPick' (function)")
      }, 60_000)
    }
  }
})

// The decision "is the value this prop selects a function, and so refused where
// the call crosses a unit" is made in one place (`callbackMarkEntry`). Every
// operand kind meets every way of selecting it, directly and through a wrapper
// that hands its props on, and each outcome is Hono's.
const OPERANDS: { name: string; decl: string; fn: string }[] = [
  { name: 'a declared function', decl: 'function handler() { void 0 }', fn: 'handler' },
  { name: 'a const arrow', decl: 'const handler = () => 1', fn: 'handler' },
  { name: 'a block-bodied const arrow', decl: 'const handler = () => { void 0 }', fn: 'handler' },
  { name: 'a const function expression', decl: 'const handler = function () { void 0 }', fn: 'handler' },
  { name: 'an inline arrow', decl: '', fn: '(() => 1)' },
  { name: 'an inline block-bodied arrow', decl: '', fn: '(() => { void 0 })' },
]

const COMBINATORS: { name: string; expr: (fn: string) => string }[] = [
  { name: 'alone', expr: (fn) => fn },
  { name: 'selected by a conditional', expr: (fn) => `props.enabled ? ${fn} : undefined` },
  { name: 'the other branch of a conditional', expr: (fn) => `props.enabled ? undefined : ${fn}` },
  { name: 'the right of &&', expr: (fn) => `props.enabled && ${fn}` },
  { name: 'the left of &&', expr: (fn) => `${fn} && undefined` },
  { name: 'the right of ||', expr: (fn) => `props.onPick || ${fn}` },
  { name: 'the left of ||', expr: (fn) => `${fn} || undefined` },
  { name: 'the right of ??', expr: (fn) => `props.onPick ?? ${fn}` },
  { name: 'the left of ??', expr: (fn) => `${fn} ?? undefined` },
  { name: 'a nested conditional in a conditional test', expr: (fn) => `(props.enabled ? ${fn} : undefined) ? ${fn} : undefined` },
  { name: 'a guard chain', expr: (fn) => `(${fn} && props.enabled && props.rest) ? ${fn} : undefined` },
]

describe('minijinja scope ids: every callback operand, every way of selecting it', () => {
  let refusals = 0
  for (const operand of OPERANDS) {
    for (const combinator of COMBINATORS) {
      for (const via of [undefined, 'Slot'] as const) {
        for (const enabled of [true, false]) {
          for (const pinned of via ? [true] : [true, false]) {
            const title = `${operand.name} as ${combinator.name}${via ? ', handed on by a wrapper' : ''}, enabled ${enabled}, ${pinned ? 'permanent' : 'plain'} root`
            test(title, async () => {
              const variant: CallbackCase = { attrs: `onPick={${combinator.expr(operand.fn)}}`, via, decl: operand.decl, rest: {}, own: { enabled } }
              const reference = await outcome(variant, pinned, 'hono')
              // Counted from the reference, so a machine without cargo (which skips
              // the Rust side) still sees both outcomes in the matrix.
              if (reference.result === 'refused') refusals++
              const actual = await outcome(variant, pinned, 'minijinja')
              if (actual.result === 'skipped') return
              expect(actual.result).toBe(reference.result)
              if (reference.result === 'refused') expect(actual.message).toContain("'onPick' (function)")
            }, 60_000)
          }
        }
      }
    }
  }
  test('the matrix reaches both outcomes', () => {
    expect(refusals).toBeGreaterThan(0)
  })
})
