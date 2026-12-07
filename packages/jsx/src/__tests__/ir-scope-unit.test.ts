/**
 * Scope units on the IR (`scope-units.ts`, spec/compiler.md "Scope units").
 *
 * The compiler decides, once, which unit each component call is written in or
 * opens, which calls are arguments of another call, where a component renders
 * what it receives, and which props of a marked call cannot reach an
 * independent root. Backends read those facts to mint scope ids
 * (spec/scope-ids.md); these tests pin the facts and the errors the compiler
 * can already prove.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { ErrorCodes } from '../errors'
import { crossesUnit, resolveCallUnit, type ResolvedUnit } from '../scope-units'
import type { ComponentIR, IRComponent, IRNode, IRScopeUnits } from '../types'

class CaptureAdapter extends TestAdapter {
  captured = new Map<string, ComponentIR>()
  override generate(ir: ComponentIR) {
    this.captured.set(ir.metadata.componentName, ir)
    return super.generate(ir)
  }
}

const HEAD = `'use client'\nimport { Region, createSignal, createMemo } from '@barefootjs/client'\n`

function compile(source: string, file = '/virtual/Page.tsx') {
  const adapter = new CaptureAdapter()
  const result = compileJSX(HEAD + source, file, { adapter })
  return { adapter, errors: result.errors, ir: (name: string) => adapter.captured.get(name)! }
}

function calls(node: IRNode | null | undefined, into: IRComponent[] = []): IRComponent[] {
  if (!node) return into
  switch (node.type) {
    case 'component':
      into.push(node)
      for (const c of node.children) calls(c, into)
      for (const p of node.props) if (p.value.kind === 'jsx-children') for (const c of p.value.children) calls(c, into)
      break
    case 'element': case 'fragment': case 'provider': case 'loop':
      for (const c of node.children) calls(c, into)
      break
    case 'async':
      calls(node.fallback, into)
      for (const c of node.children) calls(c, into)
      break
    case 'conditional':
      calls(node.whenTrue, into)
      calls(node.whenFalse, into)
      break
    case 'if-statement':
      calls(node.consequent, into)
      calls(node.alternate, into)
      break
  }
  return into
}

function callOf(ir: ComponentIR, name: string, nth = 0): IRComponent {
  const found = calls(ir.root).filter(c => c.name === name)[nth]
  if (!found) throw new Error(`no <${name}> call`)
  return found
}

const unitErrors = (errors: { code: string }[]) =>
  errors.filter(e => [ErrorCodes.DUPLICATE_PERMANENT_KEY, ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP, ErrorCodes.PERMANENT_KEY_SHADOWED].includes(e.code as never))

const CHILDREN = `function Leaf(props: { n?: number }) { return <i /> }\n`

describe('the unit a call is written in', () => {
  test('inside <Region id>', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Leaf /><Region id="main"><Leaf /></Region></div> }`)
    expect(callOf(ir('Page'), 'Leaf', 0).inUnit).toBeUndefined()
    expect(callOf(ir('Page'), 'Leaf', 1).inUnit).toEqual({ kind: 'region', id: 'main' })
  })

  test('inside <Region asChild>', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Region id="side" asChild><aside><Leaf /></aside></Region></div> }`)
    expect(callOf(ir('Page'), 'Leaf').inUnit).toEqual({ kind: 'region', id: 'side' })
  })

  test('inside a region with a derived id', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Region><Leaf /></Region></div> }`)
    expect(callOf(ir('Page'), 'Leaf').inUnit).toEqual({ kind: 'region', id: expect.stringMatching(/^[0-9a-f]{8}:0$/) })
  })

  test('inside an element with data-bf-permanent', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><section data-bf-permanent="player"><Leaf /></section></div> }`)
    expect(callOf(ir('Page'), 'Leaf').inUnit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'player' } })
  })

  test('a call that carries data-bf-permanent opens the unit itself', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Leaf data-bf-permanent="player" /></div> }`)
    const leaf = callOf(ir('Page'), 'Leaf')
    expect(leaf.opens).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'player' } })
    expect(leaf.inUnit).toBeUndefined()
  })

  test('what a call that opens a unit is given as children is inside it', () => {
    const { ir } = compile(CHILDREN + `function Box(props: { children?: unknown }) { return <div>{props.children}</div> }
      export function Page() { return <div><Box data-bf-permanent="box"><Leaf /></Box></div> }`)
    const leaf = callOf(ir('Page'), 'Leaf')
    // Written in Box's argument, so the unit around the argument is the link's `outer`.
    expect(leaf.inUnit).toBeUndefined()
    expect(leaf.passedVia).toEqual([{ component: 'Box', slot: 'children', outer: { kind: 'permanent', key: { kind: 'literal', value: 'box' } } }])
  })

  test('a call outside every unit has none: it is in the unit of its host', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Leaf /></div> }`)
    const leaf = callOf(ir('Page'), 'Leaf')
    expect(leaf.inUnit).toBeUndefined()
    expect(leaf.opens).toBeUndefined()
    expect(leaf.passedVia).toBeUndefined()
    expect(leaf.rowPath).toBeUndefined()
  })

  test('nested units: the innermost wins', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return (
      <div>
        <section data-bf-permanent="p"><Region id="in-p"><Leaf /></Region></section>
        <Region id="out"><aside data-bf-permanent="q"><Leaf /></aside></Region>
        <Region id="a"><Region id="b"><Leaf /></Region></Region>
      </div>) }`)
    const page = ir('Page')
    expect(callOf(page, 'Leaf', 0).inUnit).toEqual({ kind: 'region', id: 'in-p' })
    expect(callOf(page, 'Leaf', 1).inUnit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'q' } })
    expect(callOf(page, 'Leaf', 2).inUnit).toEqual({ kind: 'region', id: 'b' })
  })
})

describe('the unit a component opens and renders what it receives in', () => {
  test('a permanent root element is the unit of the component itself, not of the calls below it', () => {
    const { ir } = compile(CHILDREN + `export function Player() { return <div data-bf-permanent="player"><Leaf /></div> }`)
    const player = ir('Player')
    expect(player.metadata.scopeUnits?.root).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'player' } })
    expect(callOf(player, 'Leaf').inUnit).toBeUndefined()
  })

  test('<Region asChild> as the root opens a region for the component', () => {
    const { ir } = compile(CHILDREN + `export function Main() { return <Region id="main" asChild><main><Leaf /></main></Region> }`)
    expect(ir('Main').metadata.scopeUnits?.root).toEqual({ kind: 'region', id: 'main' })
    expect(callOf(ir('Main'), 'Leaf').inUnit).toBeUndefined()
  })

  test('a component whose root opens nothing has no root unit', () => {
    const { ir } = compile(CHILDREN + `export function Page() { return <div><Region id="main"><Leaf /></Region></div> }`)
    expect(ir('Page').metadata.scopeUnits?.root).toBeUndefined()
  })

  test('children rendered inside a region: the placement is the region', () => {
    const { ir } = compile(`export function Layout(props: { children?: unknown }) {
      return <div><header /><Region id="main">{props.children}</Region></div> }
      export function Plain(props: { children?: unknown }) { return <div>{props.children}</div> }`)
    expect(ir('Layout').metadata.scopeUnits?.slots).toEqual([{ slot: 'children', unit: { kind: 'region', id: 'main' } }])
    expect(ir('Plain').metadata.scopeUnits?.slots).toEqual([{ slot: 'children' }])
  })

  test('a named slot prop rendered inside a permanent element', () => {
    const { ir } = compile(`export function Shell({ sidebar, children }: { sidebar?: unknown; children?: unknown }) {
      return <div><aside data-bf-permanent="side">{sidebar}</aside><main>{children}</main></div> }`)
    expect(ir('Shell').metadata.scopeUnits?.slots).toEqual([
      { slot: 'sidebar', unit: { kind: 'permanent', key: { kind: 'literal', value: 'side' } } },
      { slot: 'children' },
    ])
  })

  test('a slot read through an alias, a renamed binding or the props object is the same slot', () => {
    const { ir } = compile(`export function A({ children: kids }: { children?: unknown }) { return <div><Region id="a">{kids}</Region></div> }
      export function B(props: { footer?: unknown }) { const f = props.footer; return <div><Region id="b">{f}{props.footer}</Region></div> }
      export function C({ footer: foot }: { footer?: unknown }) { return <div><Region id="c">{foot}</Region></div> }`)
    expect(ir('A').metadata.scopeUnits?.slots).toEqual([{ slot: 'children', unit: { kind: 'region', id: 'a' } }])
    expect(ir('B').metadata.scopeUnits?.slots).toEqual([
      { slot: 'footer', unit: { kind: 'region', id: 'b' } },
      { slot: 'footer', unit: { kind: 'region', id: 'b' } },
    ])
    expect(ir('C').metadata.scopeUnits?.slots).toEqual([{ slot: 'footer', unit: { kind: 'region', id: 'c' } }])
  })

  test('a loop row or callback binding that shadows the prop is not a slot read', () => {
    const { ir } = compile(`export function List({ items, footer }: { items: string[]; footer?: unknown }) {
      return <ul>{items.map(footer => <li key={footer}>{footer}</li>)}</ul> }`)
    expect(ir('List').metadata.scopeUnits?.slots).toEqual([])
  })

  test('a slot handed on to another component continues there: forwarded as children, and as a prop', () => {
    const { ir } = compile(`function Frame(props: { children?: unknown; head?: unknown }) { return <div>{props.head}{props.children}</div> }
      export function Forward({ children, head }: { children?: unknown; head?: unknown }) {
        return <Frame head={head}>{children}</Frame> }`)
    expect(ir('Forward').metadata.scopeUnits?.slots).toEqual([
      { slot: 'head', via: [{ component: 'Frame', slot: 'head' }] },
      { slot: 'children', via: [{ component: 'Frame', slot: 'children' }] },
    ])
  })

  test('a slot read inside the JSX a prop carries is found too', () => {
    const { ir } = compile(`function Frame(props: { head?: unknown }) { return <div>{props.head}</div> }
      export function Forward({ children }: { children?: unknown }) {
        return <Frame head={<h1><Region id="t">{children}</Region></h1>} /> }`)
    expect(ir('Forward').metadata.scopeUnits?.slots).toEqual([
      { slot: 'children', unit: { kind: 'region', id: 't' }, via: [{ component: 'Frame', slot: 'head' }] },
    ])
  })
})

describe('a call that is an argument of another call', () => {
  test('lists the calls it is written in, innermost first', () => {
    const { ir } = compile(CHILDREN + `function Box(props: { children?: unknown; head?: unknown }) { return <div>{props.head}{props.children}</div> }
      export function Page() { return <Box head={<Leaf n={1} />}><Box><Leaf n={2} /></Box></Box> }`)
    const page = ir('Page')
    const leaf = (n: string) => calls(page.root).find(c => c.name === 'Leaf' && c.props.some(p => p.name === 'n' && JSON.stringify(p.value).includes(`"${n}"`)))!
    expect(leaf('1').passedVia).toEqual([{ component: 'Box', slot: 'head' }])
    expect(leaf('2').passedVia).toEqual([{ component: 'Box', slot: 'children' }, { component: 'Box', slot: 'children' }])
    expect(callOf(page, 'Box', 0).passedVia).toBeUndefined()
  })

  test('holds through elements, loops and conditionals between the two', () => {
    const { ir } = compile(CHILDREN + `function Box(props: { children?: unknown }) { return <div>{props.children}</div> }
      export function Page({ on, rows }: { on: boolean; rows: string[] }) {
        return <Box>{on ? <p>{rows.map(r => <Leaf key={r} />)}</p> : null}</Box> }`)
    expect(callOf(ir('Page'), 'Leaf').passedVia).toEqual([{ component: 'Box', slot: 'children' }])
  })
})

/** Resolve a call against the components compiled in the same file, as a backend that sees them all would. */
function resolved(compiled: ReturnType<typeof compile>, host: string, callee: string, nth = 0): { unit: ResolvedUnit; crosses: boolean | null } {
  const lookup = (name: string): IRScopeUnits | undefined => compiled.adapter.captured.get(name)?.metadata.scopeUnits
  const hostIR = compiled.ir(host)
  const unit = resolveCallUnit(callOf(hostIR, callee, nth), lookup)
  return { unit, crosses: crossesUnit(unit, hostIR.metadata.scopeUnits?.root) }
}

const LAYOUT = `export function Layout(props: { children?: unknown }) { return <div><Region id="main">{props.children}</Region></div> }
  function Post() { return <article /> }\n`

describe('which calls cross a unit boundary (spec/scope-ids.md "Ownership across units")', () => {
  test('a region child with a shell host: the call site shows the region', () => {
    const c = compile(`function Post() { return <article /> }
      export function Shell() { return <div><Region id="main"><Post /></Region></div> }`)
    expect(resolved(c, 'Shell', 'Post')).toEqual({ unit: { kind: 'unit', unit: { kind: 'region', id: 'main' } }, crosses: true })
  })

  test('a region child passed through a layout: only the layout knows', () => {
    const c = compile(LAYOUT + `export function PostPage() { return <Layout><Post /></Layout> }`)
    const post = callOf(c.ir('PostPage'), 'Post')
    expect(post.inUnit).toBeUndefined()
    expect(post.passedVia).toEqual([{ component: 'Layout', slot: 'children' }])
    expect(resolved(c, 'PostPage', 'Post')).toEqual({ unit: { kind: 'unit', unit: { kind: 'region', id: 'main' } }, crosses: true })
  })

  test('a permanent child in a region, host in the shell', () => {
    const c = compile(`function Player() { return <div /> }
      export function Shell() { return <div><Region id="main"><Player data-bf-permanent="player" /></Region></div> }`)
    expect(resolved(c, 'Shell', 'Player').unit).toEqual({ kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'player' } } })
    expect(resolved(c, 'Shell', 'Player').crosses).toBe(true)
  })

  test('a permanent child in a region, host in the same region outside the node', () => {
    const c = compile(`function Player() { return <div /> }
      export function Main() { return <Region id="main" asChild><main><div data-bf-permanent="p"><Player /></div></main></Region> }`)
    expect(callOf(c.ir('Main'), 'Player').inUnit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'p' } })
    expect(resolved(c, 'Main', 'Player').crosses).toBe(true)
  })

  test('a permanent child in the shell, host in the shell outside the node', () => {
    const c = compile(`function Player() { return <div /> }
      export function Shell() { return <div><section data-bf-permanent="p"><Player /></section></div> }`)
    expect(resolved(c, 'Shell', 'Player').crosses).toBe(true)
  })

  test('no mark when host and child share a unit', () => {
    const c = compile(`function Leaf() { return <i /> }
      export function InRegion() { return <Region id="main" asChild><main><Leaf /></main></Region> }
      export function InPermanent() { return <div data-bf-permanent="p"><Leaf /></div> }
      export function Plain() { return <div><Leaf /></div> }`)
    for (const host of ['InRegion', 'InPermanent', 'Plain']) {
      const leaf = callOf(c.ir(host), 'Leaf')
      expect(leaf.inUnit).toBeUndefined()
      expect(leaf.opens).toBeUndefined()
      expect(leaf.passedVia).toBeUndefined()
      expect(resolved(c, host, 'Leaf')).toEqual({ unit: { kind: 'host' }, crosses: false })
    }
  })

  test('a callee that opens a unit at its root puts its instance in it', () => {
    const c = compile(`export function Player() { return <div data-bf-permanent="player" /> }
      export function Shell() { return <div><Player /></div> }`)
    expect(resolved(c, 'Shell', 'Player')).toEqual({
      unit: { kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'player' } } },
      crosses: true,
    })
  })

  test('the deepest unit wins: the layout\'s region over the permanent node the call is written in', () => {
    const c = compile(LAYOUT + `export function PostPage() { return <main><div data-bf-permanent="wrap"><Layout><Post /></Layout></div></main> }`)
    const post = callOf(c.ir('PostPage'), 'Post')
    expect(post.passedVia).toEqual([{ component: 'Layout', slot: 'children', outer: { kind: 'permanent', key: { kind: 'literal', value: 'wrap' } } }])
    expect(resolved(c, 'PostPage', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'region', id: 'main' } })
  })

  test('a unit written inside the slot argument is deeper than the unit the layout places the slot in', () => {
    const c = compile(LAYOUT + `export function PostPage() { return <main><Layout><section data-bf-permanent="p"><Post /></section></Layout></main> }`)
    const post = callOf(c.ir('PostPage'), 'Post')
    expect(post.inUnit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'p' } })
    expect(resolved(c, 'PostPage', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'p' } } })
  })

  test('a slot read keeps the unit of the root branch it is under: a layout whose branches differ', () => {
    const c = compile(`function Post() { return <article /> }
      export function Layout({ left, children }: { left: boolean; children?: unknown }) {
        if (left) return <section data-bf-permanent="left">{children}</section>
        return <div>{children}</div> }
      export function Same({ left, children }: { left: boolean; children?: unknown }) {
        if (left) return <section data-bf-permanent="k">{children}</section>
        return <aside data-bf-permanent="k">{children}</aside> }
      export function Only({ left, children }: { left: boolean; children?: unknown }) {
        if (left) return <section data-bf-permanent="only">{children}</section>
        return <section data-bf-permanent="only" id="x">{children}</section> }
      export function A() { return <main><Layout left><Post /></Layout></main> }
      export function B() { return <main><Same left><Post /></Same></main> }
      export function C() { return <main><Only left><Post /></Only></main> }`)
    // Two reads under different roots: the unit depends on the branch taken.
    expect(c.ir('Layout').metadata.scopeUnits?.slots).toEqual([
      { slot: 'children', root: { kind: 'permanent', key: { kind: 'literal', value: 'left' } } },
      { slot: 'children' },
    ])
    expect(resolved(c, 'A', 'Post')).toEqual({ unit: { kind: 'unknown', reason: 'ambiguous' }, crosses: null })
    // Branches that agree resolve to their root.
    expect(resolved(c, 'B', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'k' } } })
    expect(resolved(c, 'C', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'only' } } })
  })

  test('a callee whose root branches disagree on the unit is named only at render', () => {
    const c = compile(`export function Panel({ left }: { left: boolean }) {
        if (left) return <section data-bf-permanent="left" />
        return <div /> }
      export function Page() { return <main><Panel left /></main> }`)
    expect(c.ir('Panel').metadata.scopeUnits?.rootVaries).toBe(true)
    expect(c.ir('Panel').metadata.scopeUnits?.root).toBeUndefined()
    expect(resolved(c, 'Page', 'Panel')).toEqual({ unit: { kind: 'unknown', reason: 'ambiguous' }, crosses: null })
  })

  test('a callee whose root varies still carries the props that cannot cross, and its placement still proves the crossing', () => {
    const { errors, ir } = compile(`function Counter(props: { onSave?: () => void; flip?: boolean }) {
        const [n, setN] = createSignal(0)
        if (props.flip) return <button data-bf-permanent="counter" onClick={() => setN(n() + 1)}>{n()}</button>
        return <button onClick={() => setN(n() + 1)}>{n()}</button> }
      function Side({ children }: { children?: unknown }) { return <aside data-bf-permanent="side">{children}</aside> }
      export function Direct() {
        const [x, setX] = createSignal(0)
        return <main><Counter onSave={() => setX(1)} /></main> }
      export function Placed() {
        const [x, setX] = createSignal(0)
        return <main><Side><Counter onSave={() => setX(1)} /></Side></main> }`)
    // Direct: nothing shows the crossing except a branch of the callee: left to the render, but marked.
    expect(callOf(ir('Direct'), 'Counter').unsendableProps).toEqual([{ name: 'onSave', why: 'function' }])
    // Placed: every branch is inside the layout's unit or deeper, so it crosses whichever root is rendered.
    const found = errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)
    expect(found).toHaveLength(1)
    expect(found[0].message).toContain('"side"')
  })

  test('an interactive child in a slot that only one branch puts in a unit is not silently sent across', () => {
    const { errors, ir } = compile(`function Counter(props: { onSave?: () => void }) {
        const [n, setN] = createSignal(0)
        return <button onClick={() => setN(n() + 1)}>{n()}</button> }
      function Layout({ left, children }: { left: boolean; children?: unknown }) {
        if (left) return <section data-bf-permanent="left">{children}</section>
        return <div>{children}</div> }
      function Same({ children }: { children?: unknown }) {
        return <section data-bf-permanent="always">{children}</section> }
      export function Shell() {
        const [x, setX] = createSignal(0)
        return <main><Same><Counter onSave={() => setX(1)} /></Same></main> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toHaveLength(1)
    expect(callOf(ir('Shell'), 'Counter').unsendableProps).toEqual([{ name: 'onSave', why: 'function' }])
  })

  test('the same order holds through a forwarded slot: a wrapper inside the argument, and one outside it', () => {
    const c = compile(`function Frame(props: { children?: unknown }) { return <div data-bf-permanent="frame">{props.children}</div> }
      function Inside(props: { children?: unknown }) { return <div><Frame><Region id="inside">{props.children}</Region></Frame></div> }
      function Outside(props: { children?: unknown }) { return <div><Region id="outside"><Frame>{props.children}</Frame></Region></div> }
      function Post() { return <article /> }
      export function A() { return <main><Inside><Post /></Inside></main> }
      export function B() { return <main><Outside><Post /></Outside></main> }`)
    expect(resolved(c, 'A', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'region', id: 'inside' } })
    expect(resolved(c, 'B', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'permanent', key: { kind: 'literal', value: 'frame' } } })
  })

  test('through a component that forwards its children: the next layout decides', () => {
    const c = compile(LAYOUT + `function Wrap(props: { children?: unknown }) { return <section>{props.children}</section> }
      function Via(props: { children?: unknown }) { return <Wrap>{props.children}</Wrap> }
      export function PostPage() { return <Via><Post /></Via> }
      export function Home() { return <Via><Layout><Post /></Layout></Via> }`)
    expect(resolved(c, 'PostPage', 'Post').unit).toEqual({ kind: 'host' })
    expect(resolved(c, 'Home', 'Post').unit).toEqual({ kind: 'unit', unit: { kind: 'region', id: 'main' } })
  })

  test('an unknown callee, or two reads that disagree, are left to the render', () => {
    const c = compile(`function Post() { return <article /> }
      export function Either(props: { on: boolean; children?: unknown }) {
        return <div>{props.on ? <Region id="r">{props.children}</Region> : props.children}</div> }
      export function Page() { return <Either on><Post /></Either> }
      export function Other() { return <Elsewhere><Post /></Elsewhere> }`)
    expect(resolved(c, 'Page', 'Post')).toEqual({ unit: { kind: 'unknown', reason: 'ambiguous' }, crosses: null })
    expect(resolved(c, 'Other', 'Post')).toEqual({ unit: { kind: 'unknown', reason: 'callee' }, crosses: null })
  })

  test('a unit whose key is computed in the callee is named only at render', () => {
    const c = compile(`export function Slot({ id, children }: { id: string; children?: unknown }) { return <div data-bf-permanent={id}>{children}</div> }
      function Post() { return <article /> }
      export function Page() { return <Slot id="x"><Post /></Slot> }`)
    // The key is computed, so it may come out empty: only a render knows.
    expect(resolved(c, 'Page', 'Post').crosses).toBeNull()
    expect(resolved(c, 'Page', 'Post').unit.kind).toBe('unit-at-render')
  })

  test('slot forwarding that loops back does not hang the resolver', () => {
    const lookup = (name: string): IRScopeUnits | undefined =>
      name === 'A' ? { slots: [{ slot: 'children', via: [{ component: 'A', slot: 'children' }] }] } : undefined
    expect(resolveCallUnit({ name: 'A', passedVia: [{ component: 'A', slot: 'children' }] }, name => (name === 'A' ? lookup('A') : undefined)).kind).toBe('unknown')
  })
})

describe('props that cannot reach an independent root', () => {
  const CHILD = `function Child(props: Record<string, unknown>) { return <i /> }\n`

  test('a marked call lists its function, signal, memo and reactive-read props', () => {
    const { ir } = compile(CHILD + `export function Page() {
      const [n, setN] = createSignal(0)
      const doubled = createMemo(() => n() * 2)
      const save = () => setN(1)
      return <div><Region id="r"><Child a={() => setN(2)} b={save} c={n} d={doubled} e={n()} f={setN} onTap={handler} g="text" h={5} /></Region></div> }
      function handler() {}`)
    expect(callOf(ir('Page'), 'Child').unsendableProps).toEqual([
      { name: 'a', why: 'function' },
      { name: 'b', why: 'function' },
      { name: 'c', why: 'signal' },
      { name: 'd', why: 'memo' },
      { name: 'e', why: 'reactive-read' },
      { name: 'f', why: 'function' },
      { name: 'onTap', why: 'function' },
    ])
  })

  test('an unmarked call lists nothing, whatever it is given', () => {
    const { ir } = compile(CHILD + `export function Page() {
      const [n, setN] = createSignal(0)
      return <div><Child a={() => setN(2)} e={n()} /></div> }`)
    expect(callOf(ir('Page'), 'Child').unsendableProps).toBeUndefined()
  })

  test('a call passed through another call is marked too', () => {
    const { ir } = compile(CHILD + `function Box(props: { children?: unknown }) { return <div>{props.children}</div> }
      export function Page() { return <Box><Child a={() => 1} /></Box> }`)
    expect(callOf(ir('Page'), 'Child').unsendableProps).toEqual([{ name: 'a', why: 'function' }])
  })

  test('data props and JSX props are not listed; neither is the row key', () => {
    const { ir } = compile(CHILD + `export function Page({ rows }: { rows: string[] }) {
      return <div><Region id="r">{rows.map(r => <Child key={r} label={r} icon={<b />} />)}</Region></div> }`)
    expect(callOf(ir('Page'), 'Child').unsendableProps).toBeUndefined()
  })

  test('a loop row that is named like a signal shadows it', () => {
    const { ir } = compile(CHILD + `export function Page({ rows }: { rows: Array<() => void> }) {
      const [n, setN] = createSignal(0)
      return <div><Region id="r">{rows.map(n => <Child key="k" a={n} />)}<Child b={n} /></Region></div> }`)
    expect(callOf(ir('Page'), 'Child', 0).unsendableProps).toBeUndefined()
    expect(callOf(ir('Page'), 'Child', 1).unsendableProps).toEqual([{ name: 'b', why: 'signal' }])
  })
})

describe('how a permanent key is read', () => {
  const unitOf = (attrs: string, extra = '') => {
    const { ir, errors } = compile(CHILDREN + extra + `export function Page({ id }: { id: string }) { return <div><section ${attrs}><Leaf /></section></div> }`)
    return { unit: callOf(ir('Page'), 'Leaf').inUnit, errors }
  }

  test('a string literal, written as an attribute or an expression', () => {
    expect(unitOf('data-bf-permanent="a"').unit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'a' } })
    expect(unitOf(`data-bf-permanent={'a'}`).unit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'a' } })
  })

  test('the bare attribute takes the key from id, as the router does', () => {
    expect(unitOf('data-bf-permanent id="player"').unit).toEqual({ kind: 'permanent', key: { kind: 'literal', value: 'player' } })
    expect(unitOf('data-bf-permanent id={id}').unit?.kind).toBe('permanent')
  })

  test('with no key at all the node is ordinary content: no unit', () => {
    expect(unitOf('data-bf-permanent').unit).toBeUndefined()
    expect(unitOf('data-bf-permanent=""').unit).toBeUndefined()
  })

  test('a key computed at render is a dynamic key carrying its value', () => {
    const expr = unitOf('data-bf-permanent={id}').unit
    expect(expr).toMatchObject({ kind: 'permanent', key: { kind: 'dynamic', value: { kind: 'expression', expr: 'id' } } })
    const template = unitOf('data-bf-permanent={`row-${id}`}').unit
    expect(template).toMatchObject({ kind: 'permanent', key: { kind: 'dynamic', value: { kind: 'expression' } } })
  })

  test('a spread that may carry the attribute is not a unit: the compiler cannot see it', () => {
    const { ir, errors } = compile(CHILDREN + `export function Page(props: Record<string, string>) { return <div><section {...props}><Leaf /></section></div> }`)
    expect(callOf(ir('Page'), 'Leaf').inUnit).toBeUndefined()
    expect(unitErrors(errors)).toEqual([])
  })

  test('a per-row key reads the row: the call below it is in a unit named at render', () => {
    const { ir } = compile(CHILDREN + `export function Page({ rows }: { rows: Array<{ id: string }> }) {
      return <ul>{rows.map(r => <li key={r.id} data-bf-permanent={r.id}><Leaf /></li>)}</ul> }`)
    expect(callOf(ir('Page'), 'Leaf').inUnit).toMatchObject({ kind: 'permanent', key: { kind: 'dynamic' } })
    expect(callOf(ir('Page'), 'Leaf').rowPath).toHaveLength(1)
  })
})

describe('the row path source', () => {
  test('nested keyed loops: every loop around the call, outermost first, with its key', () => {
    const { ir } = compile(CHILDREN + `export function Page({ groups }: { groups: Array<{ id: string; items: Array<{ id: string }> }> }) {
      return <div>{groups.map(g => <section key={g.id}>{g.items.map(i => <Leaf key={i.id} />)}</section>)}</div> }`)
    expect(callOf(ir('Page'), 'Leaf').rowPath).toMatchObject([
      { key: 'g.id', keyParsed: { kind: 'member' }, index: null },
      { key: 'i.id', keyParsed: { kind: 'member' }, index: null },
    ])
  })

  test('an unkeyed loop has no key: the row index stands for it', () => {
    const { ir } = compile(CHILDREN + `export function Page({ rows }: { rows: string[] }) {
      return <ul>{rows.map((r, i) => <li><Leaf n={i} /></li>)}</ul> }`)
    expect(callOf(ir('Page'), 'Leaf').rowPath).toEqual([{ key: null, index: 'i' }])
  })

  test('a call below a component that takes its host scope keeps the loop of the row', () => {
    const { ir } = compile(CHILDREN + `function Card(props: { children?: unknown }) { return <div>{props.children}</div> }
      export function Page({ rows }: { rows: string[] }) {
        return <ul>{rows.map(r => <li key={r}><Card><Leaf /></Card></li>)}</ul> }`)
    const page = ir('Page')
    expect(callOf(page, 'Card').rowPath).toMatchObject([{ key: 'r' }])
    expect(callOf(page, 'Leaf').rowPath).toMatchObject([{ key: 'r' }])
    expect(callOf(page, 'Leaf').passedVia).toEqual([{ component: 'Card', slot: 'children' }])
  })

  test('a sibling loop does not inherit the path of the one before it, and a call outside has none', () => {
    const { ir } = compile(CHILDREN + `export function Page({ a, b }: { a: string[]; b: string[] }) {
      return <div>{a.map(x => <Leaf key={x} />)}{b.map(y => <Leaf key={y} />)}<Leaf /></div> }`)
    const page = ir('Page')
    expect(callOf(page, 'Leaf', 0).rowPath).toMatchObject([{ key: 'x' }])
    expect(callOf(page, 'Leaf', 1).rowPath).toMatchObject([{ key: 'y' }])
    expect(callOf(page, 'Leaf', 2).rowPath).toBeUndefined()
  })
})

describe('errors the compiler can prove', () => {
  test('BF120: one literal permanent key twice in a file', () => {
    const { errors } = compile(`function A() { return <div data-bf-permanent="x" /> }
      export function B() { return <div><p data-bf-permanent="x" /></div> }`)
    expect(unitErrors(errors).map(e => e.code)).toEqual([ErrorCodes.DUPLICATE_PERMANENT_KEY])
    expect(errors.find(e => e.code === ErrorCodes.DUPLICATE_PERMANENT_KEY)!.message).toContain('"x"')
  })

  test('BF120: on a component call too, and through id', () => {
    const { errors } = compile(`function Leaf() { return <i /> }
      export function B() { return <div><Leaf data-bf-permanent="x" /><p data-bf-permanent id="x" /></div> }`)
    expect(unitErrors(errors).map(e => e.code)).toEqual([ErrorCodes.DUPLICATE_PERMANENT_KEY])
  })

  test('no BF120 for the branches of one conditional (one renders), nor for different keys, nor for a dynamic key', () => {
    const { errors } = compile(`export function B({ on, id }: { on: boolean; id: string }) {
      return <div>{on ? <p data-bf-permanent="x" /> : <q data-bf-permanent="x" />}<i data-bf-permanent="y" /><b data-bf-permanent={id} /><u data-bf-permanent={id} /></div> }`)
    expect(unitErrors(errors)).toEqual([])
  })

  test('BF120: a key in a conditional branch of one component still clashes with a key in the next component', () => {
    const { errors } = compile(`function A({ on }: { on: boolean }) { return <div>{on && <i data-bf-permanent="x" />}</div> }
      export function B() { return <div data-bf-permanent="x" /> }`)
    expect(unitErrors(errors).map(e => e.code)).toEqual([ErrorCodes.DUPLICATE_PERMANENT_KEY])
  })

  test('no BF120 for the branches of an early-return chain', () => {
    const { errors } = compile(`export function B({ on }: { on: boolean }) {
      if (on) return <p data-bf-permanent="x" />
      return <q data-bf-permanent="x" /> }`)
    expect(unitErrors(errors)).toEqual([])
  })

  test('a computed key keeps the id the router falls back to when it is empty', () => {
    const { ir } = compile(CHILDREN + `export function Page({ k }: { k: string }) {
      return <div><section data-bf-permanent={k} id="fallback"><Leaf /></section></div> }`)
    const key = callOf(ir('Page'), 'Leaf').inUnit
    expect(key).toMatchObject({ kind: 'permanent', key: { kind: 'dynamic', fallback: { kind: 'literal', value: 'fallback' } } })
  })

  test('BF122: a loop between a dynamic key and a call binds a name the key reads', () => {
    const { errors } = compile(CHILDREN + `export function Page({ id, rows }: { id: string; rows: string[] }) {
      return <div><section data-bf-permanent={id}>{rows.map(id => <Leaf key={id} />)}</section></div> }`)
    expect(unitErrors(errors).map(e => e.code)).toEqual([ErrorCodes.PERMANENT_KEY_SHADOWED])
  })

  test('no BF122 when the loop is outside the node, or binds another name', () => {
    const { errors } = compile(CHILDREN + `export function Page({ rows }: { rows: Array<{ id: string; tags: string[] }> }) {
      return <div>{rows.map(r => <section key={r.id} data-bf-permanent={r.id}>{r.tags.map(t => <Leaf key={t} />)}</section>)}</div> }`)
    expect(unitErrors(errors)).toEqual([])
  })
})

describe('BF121: a prop that cannot reach the independent root a call renders as', () => {
  const INTERACTIVE = `function Counter(props: { onSave?: () => void; label?: string }) {
    const [n, setN] = createSignal(0)
    return <button onClick={() => setN(n() + 1)}>{props.label}{n()}</button> }\n`

  test('a callee that opens a unit at its own root puts a direct call across it', () => {
    const { errors, ir } = compile(`function Counter(props: { onSave?: () => void }) {
      const [n, setN] = createSignal(0)
      return <button data-bf-permanent="counter" onClick={() => setN(n() + 1)}>{n()}</button> }
      export function Shell() {
        const [x, setX] = createSignal(0)
        return <main><Counter onSave={() => setX(1)} /></main> }`)
    expect(callOf(ir('Shell'), 'Counter').unsendableProps).toEqual([{ name: 'onSave', why: 'function' }])
    const found = errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)
    expect(found).toHaveLength(1)
    expect(found[0].message).toContain('"counter"')
  })

  test('a call whose callee opens no unit carries no unsendable props when nothing around it marks it', () => {
    const { ir } = compile(`function Counter(props: { onSave?: () => void }) { return <button /> }
      export function Shell() { return <main><Counter onSave={() => {}} /></main> }`)
    expect(callOf(ir('Shell'), 'Counter').unsendableProps).toBeUndefined()
  })

  test('a computed key that may be empty proves nothing: no BF121, the call stays marked', () => {
    const { errors, ir } = compile(INTERACTIVE + `export function Shell() {
      const key = ''
      const [x, setX] = createSignal(0)
      return <div><section data-bf-permanent={key}><Counter onSave={() => setX(1)} /></section></div> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toEqual([])
    expect(callOf(ir('Shell'), 'Counter').unsendableProps).toEqual([{ name: 'onSave', why: 'function' }])
  })

  test('a function given to a child inside a JSX-valued prop that a layout places in a region', () => {
    const { errors } = compile(INTERACTIVE + `function Layout(props: { pane?: unknown }) { return <div><Region id="side">{props.pane}</Region></div> }
      export function Shell() {
        const [x, setX] = createSignal(0)
        const save = () => setX(1)
        return <main><Layout pane={<Counter onSave={() => setX(1)} />} /><Layout pane={<Counter onSave={save} />} /></main> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toHaveLength(2)
  })

  test('a function given to a child written inside a <Region>', () => {
    const { errors } = compile(INTERACTIVE + `export function Shell() {
      const [x, setX] = createSignal(0)
      return <div><Region id="main"><Counter onSave={() => setX(1)} label="hi" /></Region></div> }`)
    const found = errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)
    expect(found).toHaveLength(1)
    expect(found[0].severity).toBe('error')
    expect(found[0].message).toContain("'onSave' (function)")
    expect(found[0].message).toContain('the region "main"')
    expect(found[0].suggestion?.message).toContain('provideContext')
    expect(found[0].suggestion?.message).toContain('module scope')
  })

  test('a signal given to a child that a layout places in its region (same file)', () => {
    const { errors } = compile(INTERACTIVE + LAYOUT + `export function PostPage() {
      const [x, setX] = createSignal(0)
      return <Layout><Counter label={x()} /></Layout> }`)
    const found = errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)
    expect(found).toHaveLength(1)
    expect(found[0].message).toContain("'label' (reactive-read)")
  })

  test('a permanent node a host keeps a child in', () => {
    const { errors } = compile(INTERACTIVE + `export function Shell() {
      const [x, setX] = createSignal(0)
      return <div><section data-bf-permanent="player"><Counter onSave={() => setX(1)} /></section></div> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toHaveLength(1)
  })

  test('no error for data props, for a host that shares the unit, or for a child that does not hydrate', () => {
    const { errors } = compile(INTERACTIVE + `function Static(props: { f?: () => void }) { return <i /> }
      export function Shell() {
        const [x, setX] = createSignal(0)
        return <div><Region id="main"><Counter label="hi" /><Static f={() => setX(1)} /></Region><Counter onSave={() => setX(1)} /></div> }
      export function InPlace() {
        const [x, setX] = createSignal(0)
        return <Region id="main" asChild><main><Counter onSave={() => setX(1)} /></main></Region> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toEqual([])
  })

  test('a call through a component this file does not define is left to the render-time check', () => {
    const { errors, ir } = compile(INTERACTIVE + `import { Frame } from './elsewhere'
      export function PostPage() {
        const [x, setX] = createSignal(0)
        return <Frame><Counter onSave={() => setX(1)} /></Frame> }`)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toEqual([])
    // ...but the call is marked, with the prop, so the render can name it.
    expect(callOf(ir('PostPage'), 'Counter').unsendableProps).toEqual([{ name: 'onSave', why: 'function' }])
  })
})

describe('BF121 across files', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'bf-scope-units-'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'Counter.tsx'), `'use client'\nexport function Counter(props: { onSave?: () => void }) { return <button /> }\n`)
    writeFileSync(path.join(dir, 'Plain.tsx'), `export function Plain(props: { onSave?: () => void }) { return <i /> }\n`)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const page = (child: string) => `'use client'
import { Region } from '@barefootjs/client'
import { ${child} } from './${child === 'Counter' ? 'Counter' : 'Plain'}'
export function Shell() { return <div><Region id="main"><${child} onSave={() => {}} /></Region></div> }`

  test('a relative import of a "use client" file is an interactive child (one component in the file)', () => {
    const adapter = new CaptureAdapter()
    const { errors } = compileJSX(page('Counter'), path.join(dir, 'Shell.tsx'), { adapter })
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toHaveLength(1)
  })

  test('a relative import of a file without the directive is not', () => {
    const adapter = new CaptureAdapter()
    const { errors } = compileJSX(page('Plain'), path.join(dir, 'Shell.tsx'), { adapter })
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toEqual([])
  })

  test('a server component is left to BF004, which reports the same prop once', () => {
    const adapter = Object.assign(new CaptureAdapter(), { serverComponentsStayOnServer: true })
    const source = page('Counter').replace("'use client'\n", '')
    const { errors } = compileJSX(source, path.join(dir, 'Shell.tsx'), { adapter })
    expect(errors.filter(e => e.code === ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP)).toHaveLength(1)
    expect(errors.filter(e => e.code === ErrorCodes.UNIT_CROSSING_UNSENDABLE_PROP)).toEqual([])
  })
})
