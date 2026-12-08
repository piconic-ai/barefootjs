/**
 * Scope ids of shapes the shared corpus (`scope-id-corpus.ts`) does not hold
 * every adapter to: each renders with the Hono reference and through the
 * Pebble runtime and compares every scope id raw, in document order. The
 * expectation is always Hono's (AGENTS.md, "Reference Adapter").
 *
 * The shapes are the ones where Pebble decides something at render that Hono
 * decides from the DOM: a permanent key read from a memo, a computed key that
 * comes out empty inside another unit, a component whose root branches differ
 * in the unit they open, an index key after a `.filter()`, and a call written
 * around a layout inside a region.
 */

import { describe, test, expect } from 'bun:test'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { MINT_ROOT_PROPS, scopeRefsOf } from '../../../adapter-tests/src/scope-id-corpus'
import { PebbleAdapter } from '../adapter'
import { renderPebbleComponent, JavaNotAvailableError } from '../test-render'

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

async function idsOf(shape: Shape): Promise<{ hono: string[]; pebble: string[]; again: string[] }> {
  const props = { ...(shape.props ?? {}), ...MINT_ROOT_PROPS }
  const common = { source: shape.source, components: { './note.tsx': NOTE, './layout.tsx': LAYOUT, ...shape.components }, componentName: shape.componentName, props }
  const hono = await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
  const once = () => renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
  const first = await once()
  return { hono: refs(hono), pebble: refs(first), again: refs(await once()) }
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

describe('pebble scope ids: shapes where the template decides at render', () => {
  for (const shape of SHAPES) {
    test(shape.title, async () => {
      let ids
      try {
        ids = await idsOf(shape)
      } catch (err) {
        if (err instanceof JavaNotAvailableError) return
        throw err
      }
      expect(ids.pebble).toEqual(ids.hono)
      expect(ids.again).toEqual(ids.pebble)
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

const PAGE = (pinned: boolean, attrs: string) => `
'use client'
import { Dock } from './dock'
export function Page(props: { rest?: Record<string, unknown>; before?: Record<string, unknown>; after?: Record<string, unknown>; onPick?: null }) {
  return (
    <section>
      <Dock ${attrs.includes('$PINNED') ? attrs.replaceAll('$PINNED', String(pinned)) : `pinned={${pinned}} ${attrs}`} />
    </section>
  )
}
`

// Props apply left to right: a spread after the callback may replace it, a callback after the spread wins.
const CALLBACK_VARIANTS: { title: string; attrs: string; rest: Record<string, unknown>; before?: Record<string, unknown>; after?: Record<string, unknown>; own?: Record<string, unknown>; refusedWhenPinned: boolean }[] = [
  { title: 'a callback', attrs: 'onPick={() => {}}', rest: {}, refusedWhenPinned: true },
  { title: 'a block-bodied callback', attrs: 'onPick={() => { void 0 }}', rest: {}, refusedWhenPinned: true },
  { title: 'a callback and a later spread without it', attrs: 'onPick={() => {}} {...props.rest}', rest: {}, refusedWhenPinned: true },
  { title: 'a callback replaced by a later spread', attrs: 'onPick={() => {}} {...props.rest}', rest: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback after a spread that carries the prop', attrs: '{...props.rest} onPick={() => {}}', rest: { onPick: null }, refusedWhenPinned: true },
  { title: 'a callback between two spreads, the first carrying the prop', attrs: '{...props.before} onPick={() => {}} {...props.after}', rest: {}, before: { onPick: null }, after: {}, refusedWhenPinned: true },
  { title: 'a callback between two copies of one spread that carries the prop', attrs: '{...props.before} onPick={() => {}} {...props.before}', rest: {}, before: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback between two spreads of the props object, which carries the prop', attrs: '{...props} onPick={() => {}} {...props} pinned={$PINNED}', rest: {}, own: { onPick: null }, refusedWhenPinned: false },
  { title: 'a callback between two spreads, the last carrying the prop', attrs: '{...props.before} onPick={() => {}} {...props.after}', rest: {}, before: {}, after: { onPick: null }, refusedWhenPinned: false },
]

describe('pebble scope ids: a callback given to a callee whose selected root opens a unit', () => {
  const outcome = async (variant: (typeof CALLBACK_VARIANTS)[number], pinned: boolean, adapter: 'hono' | 'pebble'): Promise<{ result: string; message: string }> => {
    const common = {
      source: PAGE(pinned, variant.attrs),
      components: { './note.tsx': NOTE, './dock.tsx': DOCK },
      componentName: 'Page',
      props: { ...MINT_ROOT_PROPS, rest: variant.rest, before: variant.before ?? {}, after: variant.after ?? {}, ...variant.own },
    }
    try {
      const html = adapter === 'hono'
        ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
        : await renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
      return { result: refs(html).join('|'), message: '' }
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return { result: 'skipped', message: '' }
      return { result: 'refused', message: (err as Error).message }
    }
  }
  for (const variant of CALLBACK_VARIANTS) {
    for (const pinned of [true, false]) {
      test(`${variant.title}, ${pinned ? 'the permanent branch' : 'the plain branch'}`, async () => {
        const reference = await outcome(variant, pinned, 'hono')
        const actual = await outcome(variant, pinned, 'pebble')
        if (actual.result === 'skipped') return
        const refused = pinned && variant.refusedWhenPinned
        expect(reference.result === 'refused').toBe(refused)
        expect(actual.result).toBe(reference.result)
        if (refused) expect(actual.message).toContain("'onPick' (function)")
      }, 60_000)
    }
  }
})

// A callback the caller selects by an expression is still a function when the
// expression picks one: the conditional's branches decide, as the value does in JS.
const SELECTED_CALLBACKS: { title: string; attrs: string; setup?: string; loop?: boolean; props: Record<string, unknown>; refusedWhenPinned: boolean }[] = [
  { title: 'a conditional that selects a setter', attrs: 'onPick={props.enabled ? setN : undefined}', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a conditional that selects undefined', attrs: 'onPick={props.enabled ? setN : undefined}', props: { enabled: false }, refusedWhenPinned: false },
  { title: 'a conditional that selects an arrow in its other branch', attrs: 'onPick={props.enabled ? undefined : () => {}}', props: { enabled: false }, refusedWhenPinned: true },
  { title: 'a logical and that selects a setter', attrs: 'onPick={props.enabled && setN}', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a logical and that does not select', attrs: 'onPick={props.enabled && setN}', props: { enabled: false }, refusedWhenPinned: false },
  { title: 'a read of a setter from a local object', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: setN }', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a read of a member a test in the object picks a block-bodied handler for', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: props.enabled ? () => { setN(n() + 1) } : undefined }', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a read of a member a test in the object leaves without a handler', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: props.enabled ? () => { setN(n() + 1) } : undefined }', props: { enabled: false }, refusedWhenPinned: false },
  { title: 'a read of a member a test in the object leaves as void 0', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: props.enabled ? setN : void 0 }', props: { enabled: false }, refusedWhenPinned: false },
  { title: 'a read of a member a test in the object picks a setter beside void 0', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: props.enabled ? setN : void 0 }', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a nullish fallback that picks the setter', attrs: 'value={props.label ?? setN}', props: {}, refusedWhenPinned: true },
  { title: 'a nullish fallback that is not reached', attrs: 'value={props.label ?? setN}', props: { label: 'x' }, refusedWhenPinned: false },
  { title: 'a selected setter in a call inside a loop row', attrs: 'onPick={props.enabled ? setN : undefined}', loop: true, props: { enabled: true }, refusedWhenPinned: true },
  { title: 'an unselected setter in a call inside a loop row', attrs: 'onPick={props.enabled ? setN : undefined}', loop: true, props: { enabled: false }, refusedWhenPinned: false },
  { title: 'a source call named like the reader\'s own spread test', attrs: 'value={$has_key() ? setN : \'Ready\'}', setup: 'const [$has_key] = createSignal(false)', props: {}, refusedWhenPinned: false },
  { title: 'a read of a member a later spread of the object overwrote', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { pick: setN, ...{ pick: undefined } }', props: { enabled: true }, refusedWhenPinned: false },
  { title: 'a read of a member an earlier spread of the object left to a later entry', attrs: 'onPick={callbacks.pick}', setup: 'const callbacks = { ...{ pick: undefined }, pick: setN }', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a read of a member a spread of a named object leaves alone', attrs: 'onPick={callbacks.pick}', setup: 'const extra = { other: true }\n  const callbacks = { pick: setN, ...extra }', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a read of a member a spread of a named object overwrote', attrs: 'onPick={callbacks.pick}', setup: 'const extra = { pick: undefined }\n  const callbacks = { pick: setN, ...extra }', props: { enabled: true }, refusedWhenPinned: false },
  { title: 'a data prop selected beside a setter (the setter branch)', attrs: 'value={props.enabled ? setN : \'Ready\'}', props: { enabled: true }, refusedWhenPinned: true },
  { title: 'a data prop selected beside a setter (the data branch)', attrs: 'value={props.enabled ? setN : \'Ready\'}', props: { enabled: false }, refusedWhenPinned: false },
]

// A callee that takes a data prop (`value`) beside the handler, so the data a call selects is rendered and serialized.
const VALUE_DOCK = `
'use client'
import { Note } from './note'
export function Dock({ pinned, value }: { pinned: boolean; value?: string }) {
  if (pinned) {
    return (
      <div data-bf-permanent="dock">
        <Note label={value ?? 'Default'} />
      </div>
    )
  }
  return (
    <div>
      <Note label={value ?? 'Default'} />
    </div>
  )
}
`

const SELECT_PAGE = (pinned: boolean, v: (typeof SELECTED_CALLBACKS)[number]) => `
'use client'
import { createSignal } from '@barefootjs/client'
import { Dock } from './dock'
export function Page(props: { enabled?: boolean; label?: string }) {
  const [n, setN] = createSignal(0)
  ${v.setup ?? ''}
  return (
    <section>
      <button onClick={() => setN(n() + 1)}>{n()}</button>
      ${v.loop ? `{[1, 2].map(i => <Dock key={i} pinned={${pinned}} ${v.attrs} />)}` : `<Dock pinned={${pinned}} ${v.attrs} />`}
    </section>
  )
}
`

// The `bf-p` payloads of the independent roots a call crossed a unit to (the tags that name a `bf-call`), with the
// attribute's escaping undone: a prop such a root takes must serialize the same.
const payloadsOf = (html: string) =>
  [...html.matchAll(/<[^<>]*>/g)]
    .map(m => m[0])
    .filter(tag => tag.includes('bf-call='))
    .flatMap(tag => [...tag.matchAll(/bf-p=(['"])(.*?)\1/g)].map(m => m[2]!.replaceAll('&quot;', '"').replaceAll('&#39;', "'")))
    // A Pebble map literal does not keep the order of its keys: compare the payload by its entries.
    .map(json => `bf-p=${JSON.stringify(Object.entries(JSON.parse(json) as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))}`)

describe('pebble scope ids: a callback the caller selects by an expression', () => {
  const outcome = async (v: (typeof SELECTED_CALLBACKS)[number], pinned: boolean, adapter: 'hono' | 'pebble'): Promise<{ result: string; message: string }> => {
    const common = {
      source: SELECT_PAGE(pinned, v),
      components: { './note.tsx': NOTE, './dock.tsx': VALUE_DOCK },
      componentName: 'Page',
      props: { ...MINT_ROOT_PROPS, ...v.props },
    }
    try {
      const html = adapter === 'hono'
        ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
        : await renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
      return { result: [...refs(html), ...payloadsOf(html)].join('|'), message: '' }
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return { result: 'skipped', message: '' }
      return { result: 'refused', message: (err as Error).message }
    }
  }
  for (const v of SELECTED_CALLBACKS) {
    for (const pinned of [true, false]) {
      test(`${v.title}, ${pinned ? 'the permanent branch' : 'the plain branch'}`, async () => {
        const reference = await outcome(v, pinned, 'hono')
        const actual = await outcome(v, pinned, 'pebble')
        if (actual.result === 'skipped') return
        const refused = pinned && v.refusedWhenPinned
        expect(reference.result === 'refused').toBe(refused)
        expect(actual.result).toBe(reference.result)
        if (refused) expect(actual.message).toMatch(/'(onPick|value)' \(function\)/)
      }, 60_000)
    }
  }
})

// A function read through a local object whose initializer holds a test: the test is read with the bindings of the
// object's declaration, so it is followed where the call rebinds none of the names the initializer uses.
describe('pebble scope ids: a callback read through a local object whose initializer holds a test', () => {
  const PAGE = (param: string) => `
'use client'
import { createSignal } from '@barefootjs/client'
import { Dock } from './dock'
export function Page(props: { enabled?: boolean; rows: { enabled: boolean }[] }) {
  const [n, setN] = createSignal(0)
  const extra = { pick: props.enabled ? setN : 'Ready' }
  const callbacks = { ...extra }
  return (
    <section>
      <button onClick={() => setN(n() + 1)}>{n()}</button>
      {props.rows.map(${param} => <Dock key="r" pinned={true} value={callbacks.pick} />)}
    </section>
  )
}
`
  const run = async (source: string, outer: boolean, row: boolean, adapter: 'hono' | 'pebble', ids: boolean): Promise<string> => {
    const common = {
      source,
      components: { './note.tsx': NOTE, './dock.tsx': VALUE_DOCK },
      componentName: 'Page',
      props: { ...MINT_ROOT_PROPS, enabled: outer, rows: [{ enabled: row }] },
    }
    try {
      const html = adapter === 'hono'
        ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
        : await renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
      // What a template cannot hold (the object's setter) is not compared where the call rebinds a name.
      return (ids ? [...refs(html), ...payloadsOf(html)] : refs(html)).join('|')
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return 'skipped'
      return 'refused'
    }
  }
  for (const [outer, row] of [[false, true], [true, false], [false, false], [true, true]] as const) {
    test(`a differently named row parameter, outer flag ${outer}, row flag ${row}`, async () => {
      const actual = await run(PAGE('row'), outer, row, 'pebble', true)
      if (actual === 'skipped') return
      expect(actual).toBe(await run(PAGE('row'), outer, row, 'hono', true))
    }, 60_000)
  }
  // With the row parameter named `props` the call rebinds a name the initializer uses: nothing is refused that Hono
  // renders (ids equal); the setter Hono refuses for the outer flag is not seen.
  for (const [outer, row] of [[false, true], [false, false]] as const) {
    test(`a row parameter that shadows props, outer flag ${outer}, row flag ${row}`, async () => {
      const actual = await run(PAGE('props'), outer, row, 'pebble', false)
      if (actual === 'skipped') return
      expect(actual).toBe(await run(PAGE('props'), outer, row, 'hono', false))
    }, 60_000)
  }
})

// The decision "is the value this prop selects a function, and so refused where the call crosses a unit" is made in
// one place (`callbackMarkEntry`). Every operand kind meets every way of selecting it, and each outcome (the ids, the
// payload and the refusal) is Hono's. `other` is what a branch that selects no function leaves the prop with.
const OPERANDS: { name: string; decl: string; fn: string }[] = [
  { name: 'a declared function', decl: 'function handler() { void 0 }', fn: 'handler' },
  { name: 'a const arrow', decl: 'const handler = () => 1', fn: 'handler' },
  { name: 'a block-bodied const arrow', decl: 'const handler = () => { void 0 }', fn: 'handler' },
  { name: 'a const function expression', decl: 'const handler = function () { void 0 }', fn: 'handler' },
  { name: 'a signal setter', decl: '', fn: 'setN' },
  { name: 'an inline arrow', decl: '', fn: '(() => 1)' },
  { name: 'an inline block-bodied arrow', decl: '', fn: '(() => { void 0 })' },
  { name: 'an inline arrow with a destructured array parameter', decl: '', fn: '(([x]: [string]) => x)' },
]

const COMBINATORS: { name: string; expr: (fn: string, other: string) => string }[] = [
  { name: 'alone', expr: fn => fn },
  { name: 'selected by a conditional', expr: (fn, other) => `props.enabled ? ${fn} : ${other}` },
  { name: 'the other branch of a conditional', expr: (fn, other) => `props.enabled ? ${other} : ${fn}` },
  { name: 'the right of &&', expr: fn => `props.enabled && ${fn}` },
  { name: 'the left of &&', expr: (fn, other) => `${fn} && ${other}` },
  { name: 'the right of ||', expr: fn => `props.label || ${fn}` },
  { name: 'the left of ||', expr: (fn, other) => `${fn} || ${other}` },
  { name: 'the right of ??', expr: fn => `props.label ?? ${fn}` },
  { name: 'the left of ??', expr: (fn, other) => `${fn} ?? ${other}` },
  { name: 'the right of ?? after void 0', expr: fn => `void 0 ?? ${fn}` },
  { name: 'a conditional in a conditional test', expr: (fn, other) => `(props.enabled ? ${fn} : ${other}) ? ${fn} : ${other}` },
  { name: 'a guard chain', expr: (fn, other) => `(${fn} && props.enabled && props.label) ? ${fn} : ${other}` },
]

describe('pebble scope ids: every callback operand, every way of selecting it', () => {
  let refusals = 0
  const run = async (source: string, enabled: boolean, adapter: 'hono' | 'pebble'): Promise<{ result: string; message: string }> => {
    const common = {
      source,
      components: { './note.tsx': NOTE, './dock.tsx': VALUE_DOCK },
      componentName: 'Page',
      props: { ...MINT_ROOT_PROPS, enabled },
    }
    try {
      const html = adapter === 'hono'
        ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
        : await renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
      return { result: [...refs(html), ...payloadsOf(html)].join('|'), message: '' }
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return { result: 'skipped', message: '' }
      return { result: 'refused', message: (err as Error).message }
    }
  }
  const page = (decl: string, attrs: string) => `
'use client'
import { createSignal } from '@barefootjs/client'
import { Dock } from './dock'
export function Page(props: { enabled?: boolean; label?: string }) {
  const [n, setN] = createSignal(0)
  ${decl}
  return (
    <section>
      <button onClick={() => setN(n() + 1)}>{n()}</button>
      <Dock pinned={true} ${attrs} />
    </section>
  )
}
`
  for (const [prop, other, operands] of [['onPick', 'undefined', OPERANDS], ['value', "'Ready'", OPERANDS.filter(o => o.fn === 'setN' || o.fn.startsWith('('))]] as const) {
    for (const operand of operands) {
      for (const combinator of COMBINATORS) {
        for (const enabled of [true, false]) {
          test(`${prop}: ${operand.name} as ${combinator.name}, enabled ${enabled}`, async () => {
            const source = page(operand.decl, `${prop}={${combinator.expr(operand.fn, other)}}`)
            const reference = await run(source, enabled, 'hono')
            // Counted from the reference, so a machine without Java (which skips the Pebble side) still sees both outcomes.
            if (reference.result === 'refused') refusals++
            const actual = await run(source, enabled, 'pebble')
            if (actual.result === 'skipped') return
            expect(actual.result).toBe(reference.result)
            if (reference.result === 'refused') expect(actual.message).toMatch(/'(onPick|value)' \(function\)/)
          }, 60_000)
        }
      }
    }
  }
  test('the matrix reaches both outcomes', () => {
    expect(refusals).toBeGreaterThan(0)
  })
})

// A spread of an object the template cannot read may overwrite any key: an entry before it is not known to survive.
describe('pebble scope ids: a callback read through local objects with an unreadable spread', () => {
  const PAGE_SPREAD = (setup: string) => `
'use client'
import { createSignal } from '@barefootjs/client'
import { Dock } from './dock'
export function Page(props: { extra?: Record<string, unknown> }) {
  const [n, setN] = createSignal(0)
  ${setup}
  return (
    <section>
      <button onClick={() => setN(n() + 1)}>{n()}</button>
      <Dock pinned={true} onPick={callbacks.pick} />
    </section>
  )
}
`
  const run = async (source: string, extra: Record<string, unknown>, adapter: 'hono' | 'pebble'): Promise<string> => {
    const common = { source, components: { './note.tsx': NOTE, './dock.tsx': DOCK }, componentName: 'Page', props: { ...MINT_ROOT_PROPS, extra } }
    try {
      const html = adapter === 'hono'
        ? await renderHonoComponent({ ...common, adapter: new HonoAdapter() })
        : await renderPebbleComponent({ ...common, adapter: new PebbleAdapter() })
      return refs(html).join('|')
    } catch (err) {
      if (err instanceof JavaNotAvailableError) return 'skipped'
      return 'refused'
    }
  }
  const SETUPS = [
    ['a nested literal spread', 'const extra = { ...props.extra }\n  const callbacks = { pick: setN, ...extra }'],
    ['a direct spread', 'const callbacks = { pick: setN, ...props.extra }'],
    ['a two-level nested spread', 'const first = { ...props.extra }\n  const second = { ...first }\n  const callbacks = { pick: setN, ...second }'],
    ['a spread of a literal that does not hold the key', 'const other = { unrelated: 1 }\n  const callbacks = { pick: setN, ...other }'],
    ['an unreadable spread before the function', 'const callbacks = { ...props.extra, pick: setN }'],
  ] as const
  // What the caller's object holds decides what Hono does: a key it overwrites (even with null) hides the function,
  // a key it does not hold leaves it. A template reads that at render.
  for (const [title, setup] of SETUPS) {
    for (const extra of [{}, { other: 1 }, { pick: null }, { pick: 'Ready' }]) {
      test(`${title}, the caller passes ${JSON.stringify(extra)}`, async () => {
        const actual = await run(PAGE_SPREAD(setup), extra, 'pebble')
        if (actual === 'skipped') return
        expect(actual).toBe(await run(PAGE_SPREAD(setup), extra, 'hono'))
      }, 60_000)
    }
  }
})
