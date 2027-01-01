/**
 * `if (c) return null; return <el/>` follows `c` after the first render
 * (spec/compiler.md "`return null` guards"): the component is comment-scoped
 * in every state, around a conditional that holds the element or nothing.
 */
import { describe, test, expect, beforeAll } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import ts from 'typescript'
import { commentScopeProxy } from '../../src/runtime/scope'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

type Probe = { set: (v: any) => void; picked: string[]; effects: string[]; inits: number }
const probe = (): Probe => (globalThis as any).__guard

/** A guarded component, between two siblings of a parent that owns its props. */
function single(name: string, guard: string, element: string, row = ''): string {
  return `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${name}(props: { open: boolean; label: string; onPick: () => void }) {
  ;(globalThis as any).__guard.inits++
  ${row}
  ${guard}
  return ${element}
}

export function App${name}(props: { open: boolean; label: string }) {
  const [state, setState] = createSignal({ open: props.open, label: props.label })
  createEffect(() => { (globalThis as any).__guard.set = setState })
  return (
    <div>
      <b>before</b>
      <G${name} open={state().open} label={state().label} onPick={() => (globalThis as any).__guard.picked.push(state().label)} />
      <i>after</i>
    </div>
  )
}
`
}

function list(name: string, guard: string, element: string): string {
  return `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${name}(props: { open: boolean; label: string; onPick: () => void }) {
  ${guard}
  return ${element}
}

export function App${name}(props: { items: { id: string; open: boolean }[] }) {
  const [items, setItems] = createSignal(props.items)
  createEffect(() => { (globalThis as any).__guard.set = setItems })
  return (
    <ul>
      {items().map(it => (
        <G${name} key={it.id} open={it.open} label={it.id} onPick={() => (globalThis as any).__guard.picked.push(it.id)} />
      ))}
    </ul>
  )
}
`
}

/** Point the module's runtime import at the runtime source. */
function useRuntimeSource(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  let out = clientJs
  for (const stmt of [...sf.statements].reverse()) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const spec = stmt.moduleSpecifier
    if (spec.text !== '@barefootjs/client/runtime') continue
    out = out.slice(0, spec.getStart(sf)) + JSON.stringify(runtimePath) + out.slice(spec.getEnd())
  }
  return out
}

async function load(source: string, name: string): Promise<void> {
  const result = compileJSX(source, `App${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const file = join(mkdtempSync(join(tmpdir(), 'bf-null-guard-')), `${name}.mjs`)
  writeFileSync(file, useRuntimeSource(clientJs))
  await import(file)
}

type Mount = (source: string, name: string, props: Record<string, unknown>) => Promise<void>

const csr: Mount = async (_source, name, props) => {
  const { createComponent } = await import(runtimePath)
  document.body.appendChild(createComponent(`App${name}`, props))
}

const ssr: Mount = async (source, name, props) => {
  document.body.innerHTML = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source,
    componentName: `App${name}`,
    props: { __instanceId: `App${name}_test`, ...props },
  })
  const { rehydrateAll, flushHydration } = await import(runtimePath)
  rehydrateAll()
  flushHydration()
}

async function start(mount: Mount, name: string, source: string, props: Record<string, unknown>) {
  document.body.innerHTML = ''
  ;(globalThis as any).__guard = { picked: [], effects: [], inits: 0 }
  await load(source, name)
  await mount(source, name, props)
}

const q = (s: string) => document.querySelector(s)
const texts = (s: string) => Array.from(document.querySelectorAll(s), e => e.textContent).join(',')
function click(el: Element): void {
  el.dispatchEvent(new window.Event('click', { bubbles: true }))
}

const BUTTON = `<button data-n={n()} title={props.label} onClick={() => { setN(n() + 1); props.onPick() }}>{props.label}:{n()}</button>`
const COUNTER = `const [n, setN] = createSignal(0)`

const MOUNTS: Array<[string, Mount]> = [['CSR mount', csr], ['hydration', ssr]]

describe.each(MOUNTS)('a parent toggles a guarded child (%s)', (mountName, mount) => {
  const suffix = mountName === 'CSR mount' ? 'C' : 'H'

  test.each([false, true])('starting open=%p, through every state', async (open) => {
    const name = `T${suffix}${open}`
    await start(mount, name, single(name, 'if (!props.open) return null', BUTTON, COUNTER), { open, label: 'x' })
    const inits = probe().inits
    let want = open
    for (let step = 0; step < 4; step++) {
      expect(document.querySelectorAll('button').length).toBe(want ? 1 : 0)
      // Never its neighbours or its parent.
      for (const other of ['b', 'i', 'div']) {
        expect(q(other)!.getAttributeNames().filter(a => a === 'title' || a === 'data-n')).toEqual([])
      }
      if (want) {
        const before = probe().picked.length
        const text = q('button')!.textContent!
        click(q('button')!)
        expect(probe().picked.length).toBe(before + 1)
        expect(q('button')!.textContent).not.toBe(text)
        expect(q('button')!.getAttribute('data-n')).toBe(q('button')!.textContent!.split(':')[1])
      }
      want = !want
      probe().set({ open: want, label: `s${step}` })
      if (want) {
        expect(q('button')!.getAttribute('title')).toBe(`s${step}`)
        expect(Array.from(q('div')!.children, c => c.localName)).toEqual(['b', 'button', 'i'])
      }
    }
    expect(probe().inits).toBe(inits)
  })

  test('a closed guard is addressed by no other element', async () => {
    const name = `Id${suffix}`
    await start(mount, name, single(name, 'if (!props.open) return null', '<p>{props.label}</p>'), { open: false, label: 'x' })
    const comment = Array.from(q('div')!.childNodes).find(n => n.nodeType === 8 && n.textContent!.startsWith('bf-scope:'))
    const proxy = commentScopeProxy(comment as Comment)!
    expect(proxy.isConnected).toBe(false)
    probe().set({ open: true, label: 'x' })
    expect(commentScopeProxy(comment as Comment)).toBe(proxy)
  })

  test('context from the provider around it, per instance', async () => {
    const name = `Ctx${suffix}`
    const source = `
'use client'
import { createSignal, createEffect, createContext, useContext } from '@barefootjs/client'
const Theme${name} = createContext('none')
export function Leaf${name}(props: { open: boolean }) {
  const theme = useContext(Theme${name})
  if (!props.open) return null
  return <small onClick={() => (globalThis as any).__guard.picked.push(theme)}>leaf</small>
}
export function Frame${name}({ tone, children }: { tone: string; children?: any }) {
  return <Theme${name}.Provider value={tone}><div>{children}</div></Theme${name}.Provider>
}
export function App${name}(props: { open: boolean }) {
  const [open, set] = createSignal(props.open)
  createEffect(() => { (globalThis as any).__guard.set = set })
  return (
    <main>
      <Frame${name} tone="dark"><Leaf${name} open={open()} /></Frame${name}>
      <Frame${name} tone="light"><Leaf${name} open={open()} /></Frame${name}>
    </main>
  )
}
`
    for (const open of [false, true]) {
      await start(mount, name, source, { open })
      for (let i = 0; i < 2; i++) {
        probe().set(true)
        probe().picked.length = 0
        for (const leaf of document.querySelectorAll('small')) click(leaf)
        expect(probe().picked).toEqual(['dark', 'light'])
        probe().set(false)
        expect(q('small')).toBeNull()
      }
    }
  })

  test.each([
    ['its whole render', (n: string) => `<G${n} open={s().open} label={s().label} />`],
    ['a wrapper of a wrapper', (n: string) => `<div><V${n} open={s().open} label={s().label} /></div>`],
    ['wrappers as list rows', (n: string) => `<ul>{[1].map(k => <W${n} key={k} open={s().open} label={s().label} />)}</ul>`],
    ['a fragment sibling', (n: string) => `<><i>a</i><G${n} open={s().open} label={s().label} /><i>b</i></>`],
  ])('a parent that renders it as %s', async (shape, render) => {
    const n = `S${suffix}${shape.replaceAll(' ', '')}`
    const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${n}(props: { open: boolean; label: string }) {
  if (!props.open) return null
  return <p onClick={() => (globalThis as any).__guard.picked.push(props.label)}>{props.label}</p>
}
export function W${n}(props: { open: boolean; label: string }) {
  return <G${n} open={props.open} label={props.label} />
}
export function V${n}(props: { open: boolean; label: string }) {
  return <W${n} open={props.open} label={props.label} />
}
export function App${n}(props: { open: boolean }) {
  const [s, set] = createSignal({ open: props.open, label: 'a' })
  createEffect(() => { (globalThis as any).__guard.set = set })
  return ${render(n)}
}
`
    for (const open of [false, true]) {
      await start(mount, n, source, { open })
      for (const label of ['b', 'c']) {
        probe().set({ open: true, label })
        expect(texts('p')).toBe(label)
        probe().picked.length = 0
        click(q('p')!)
        expect(probe().picked).toEqual([label])
        probe().set({ open: false, label })
        expect(q('p')).toBeNull()
      }
    }
  })

  test('two guards', async () => {
    const name = `Two${suffix}`
    const row = `const [off, setOff] = createSignal(true)
  ;(globalThis as any).__guard.toggle = setOff`
    const guard = `if (!props.open) return null
  if (off()) { return null }`
    await start(mount, name, single(name, guard, '<p>{props.label}</p>', row), { open: true, label: 'x' })
    expect(q('p')).toBeNull()
    ;(probe() as any).toggle(false)
    expect(texts('p')).toBe('x')
    probe().set({ open: false, label: 'x' })
    expect(q('p')).toBeNull()
    probe().set({ open: true, label: 'again' })
    expect(texts('p')).toBe('again')
    ;(probe() as any).toggle(true)
    expect(q('p')).toBeNull()
  })

  test('a condition on the component own signal', async () => {
    const name = `Own${suffix}`
    const row = `const [on, setOn] = createSignal(false)
  ;(globalThis as any).__guard.toggle = setOn`
    await start(mount, name, single(name, 'if (!on()) return null', '<p>{props.label}</p>', row), { open: true, label: 'x' })
    expect(q('p')).toBeNull()
    ;(probe() as any).toggle(true)
    expect(texts('p')).toBe('x')
    ;(probe() as any).toggle(false)
    expect(q('p')).toBeNull()
  })

  test('a ref, a handler and an svg root inside the element', async () => {
    const name = `In${suffix}`
    const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${name}(props: { open: boolean; label: string }) {
  if (!props.open) return null
  return (
    <section ref={(el) => { (globalThis as any).__guard.effects.push('ref:' + el.localName) }}>
      <em>{props.label}</em>
      <u onClick={() => (globalThis as any).__guard.picked.push(props.label)}>{props.label + ',z'}</u>
    </section>
  )
}
export function Dot${name}(props: { open: boolean }) {
  if (!props.open) return null
  return <circle r="1" />
}
export function App${name}(props: { open: boolean; label: string }) {
  const [state, setState] = createSignal({ open: props.open, label: props.label })
  createEffect(() => { (globalThis as any).__guard.set = setState })
  return (
    <div>
      <G${name} open={state().open} label={state().label} />
      <svg><Dot${name} open={state().open} /></svg>
    </div>
  )
}
`
    await start(mount, name, source, { open: false, label: 'a' })
    for (const label of ['b', 'c']) {
      probe().set({ open: true, label })
      expect(texts('em')).toBe(label)
      expect(texts('u')).toBe(`${label},z`)
      expect(q('circle')!.namespaceURI).toBe('http://www.w3.org/2000/svg')
      click(q('u')!)
      expect(probe().picked.at(-1)).toBe(label)
      probe().set({ open: true, label: `${label}2` })
      expect(texts('em')).toBe(`${label}2`)
      probe().set({ open: false, label })
      expect(q('section')).toBeNull()
      expect(q('circle')).toBeNull()
    }
    expect(probe().effects).toEqual(['ref:section', 'ref:section'])
  })

  test('as keyed list rows', async () => {
    const name = `L${suffix}`
    const row = `<li onClick={() => props.onPick()}>{props.label}</li>`
    const item = (id: string, open: boolean) => ({ id, open })
    await start(mount, name, list(name, 'if (!props.open) return null', row),
      { items: [item('a', false), item('b', true), item('c', false)] })
    expect(texts('li')).toBe('b')
    probe().set([item('a', true), item('b', false), item('c', true)])
    expect(texts('li')).toBe('a,c')
    probe().set([item('c', true), item('b', true), item('a', true)])
    expect(texts('li')).toBe('c,b,a')
    for (const li of document.querySelectorAll('li')) click(li)
    expect(probe().picked).toEqual(['c', 'b', 'a'])
    probe().set([item('c', false), item('b', false), item('a', false)])
    expect(texts('li')).toBe('')
    probe().set([item('a', true), item('c', true)])
    expect(texts('li')).toBe('a,c')
    probe().picked.length = 0
    click(document.querySelectorAll('li')[1]!)
    expect(probe().picked).toEqual(['c'])
    probe().set([])
    expect(q('ul')!.textContent).toBe('')
  })
})

describe('a guarded component passed as its registered def', () => {
  const source = (n: string) => `
'use client'
export function G${n}(props: { open: boolean; label: string }) {
  if (!props.open) return null
  return <p onClick={() => (globalThis as any).__guard.picked.push(props.label)}>{props.label}</p>
}
export function W${n}(props: { open: boolean; label: string }) {
  return <G${n} open={props.open} label={props.label} />
}
export function App${n}() { return <div /> }
`
  const HOWS = ['render', 'createComponent'] as const
  const CASES = HOWS.flatMap(how => (['G', 'W'] as const).flatMap(kind => [false, true].map(open => [how, kind, open] as const)))

  test.each(CASES)('%s of %s, starting open=%p', async (how, kind, open) => {
    const { createComponent, render } = await import(runtimePath)
    const { getRegisteredDef } = await import('../../src/runtime/hydrate')
    const { createSignal } = await import('../../src/reactive')
    const n = `Def${how}${kind}${open}`
    document.body.innerHTML = ''
    ;(globalThis as any).__guard = { picked: [], effects: [], inits: 0 }
    await load(source(n), n)
    const [isOpen, setOpen] = createSignal(open)
    const props = { get open() { return isOpen() }, label: 'x' }
    const host = document.body.appendChild(document.createElement('div'))
    const def = getRegisteredDef(`${kind}${n}`)!
    expect(def).toBeDefined()
    if (how === 'render') render(host, def, props)
    else host.appendChild(createComponent(def, props))
    for (const want of [open, !open, open, !open]) {
      setOpen(want)
      expect(texts('p')).toBe(want ? 'x' : '')
      if (want) {
        probe().picked.length = 0
        click(q('p')!)
        expect(probe().picked).toEqual(['x'])
      }
    }
  })
})

describe('a wrapper whose guarded child is created by its init', () => {
  test.each([false, true])('starting open=%p, the child inits once and follows its prop', async (open) => {
    const { createComponent, rehydrateAll, flushHydration } = await import(runtimePath)
    const n = `D${open}`
    // A prop the template cannot read defers the child to the wrapper's init.
    const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${n}(props: { open: boolean }) {
  ;(globalThis as any).__guard.inits++
  if (!props.open) return null
  return <p>shown</p>
}
export function App${n}(props: { open: boolean }) {
  const [o, set] = createSignal(props.open)
  createEffect(() => { (globalThis as any).__guard.set = set })
  let read = () => o()
  read = () => o()
  return <G${n} open={read()} />
}
`
    document.body.innerHTML = ''
    ;(globalThis as any).__guard = { picked: [], effects: [], inits: 0 }
    await load(source, n)
    document.body.appendChild(createComponent(`App${n}`, { open }))
    rehydrateAll()
    flushHydration()
    for (const want of [!open, open, !open]) {
      probe().set(want)
      expect(texts('p')).toBe(want ? 'shown' : '')
    }
    expect(probe().inits).toBe(1)
  })
})

describe('a prop the guard condition stands for', () => {
  const USER = `(props: { ready: boolean; name?: string; admin?: boolean }) {
  if (!props.ready) return null
  return (
    <div
      title={props.name!}
      hidden={!props.admin}
      className={'u ' + props.name}
      style={{ width: props.name!.length + 'px' }}
      onClick={() => (globalThis as any).__guard.picked.push(props.name!)}
      ref={(el) => { (globalThis as any).__guard.effects.push(props.name! + el.localName) }}
    >
      <input value={props.name} />
      <b data-upper={props.name!.toUpperCase()}>b</b>
    </div>
  )
}`

  test.each(MOUNTS)('is not read while the prop is missing (%s)', async (mountName, mount) => {
    const n = mountName === 'CSR mount' ? 'MissC' : 'MissH'
    const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function G${n}${USER}
export function App${n}(props: { name?: string }) {
  const [u, set] = createSignal<{ name?: string; admin?: boolean }>({ name: props.name })
  createEffect(() => { (globalThis as any).__guard.set = set })
  return <div id="p"><G${n} ready={u().name !== undefined} name={u().name} admin={u().admin} /></div>
}
`
    const errors: unknown[] = []
    const { error } = console
    console.error = (...args: unknown[]) => { errors.push(args) }
    try {
      await start(mount, n, source, {})
      for (const name of ['ann', 'bob']) {
        expect(q('#p div')).toBeNull()
        probe().set({ name, admin: true })
        expect(q('#p div')!.getAttribute('title')).toBe(name)
        expect(q('#p b')!.getAttribute('data-upper')).toBe(name.toUpperCase())
        expect((q('#p input') as HTMLInputElement).value).toBe(name)
        probe().set({})
      }
      expect(q('#p div')).toBeNull()
    } finally {
      console.error = error
    }
    expect(errors).toEqual([])
  })
})

describe('render()', () => {
  test('a failed init is not retried without its props', async () => {
    const { render, hydrate, rehydrateAll, flushHydration } = await import(runtimePath)
    const seen: unknown[] = []
    const init = (_el: Element, props: Record<string, unknown>) => {
      seen.push(props.label)
      throw new Error('boom')
    }
    const roots: Array<[string, string, boolean]> = [
      ['FailedOne', '<p></p>', false],
      ['FailedMany', '<p></p><p></p>', true],
      ['FailedNone', '<!--bf-empty-->', false],
    ]
    for (const [name, html, fragmentRoot] of roots) {
      document.body.innerHTML = ''
      seen.length = 0
      hydrate(name, { init, template: () => html, comment: fragmentRoot, fragmentRoot })
      expect(() => render(document.body, name, { label: 'x' })).toThrow('boom')
      rehydrateAll()
      flushHydration()
      expect(seen).toEqual(['x'])
    }
  })
})

describe('a guarded root', () => {
  const ROOT = `
'use client'
export function Root(props: { open: boolean; label: string }) {
  if (!props.open) return null
  return <p>{props.label}</p>
}
`

  test.each(['render()', 'createComponent()'])('%s follows its props', async (how) => {
    const { createComponent, render } = await import(runtimePath)
    const { createSignal } = await import('../../src/reactive')
    document.body.innerHTML = ''
    await load(ROOT, how === 'render()' ? 'RootR' : 'RootC')
    const [open, setOpen] = createSignal(false)
    const props = { get open() { return open() }, label: 'x' }
    const host = document.body.appendChild(document.createElement('div'))
    if (how === 'render()') render(host, 'Root', props)
    else host.appendChild(createComponent('Root', props))
    for (const want of [false, true, false, true]) {
      setOpen(want)
      expect(texts('p')).toBe(want ? 'x' : '')
      expect(host.getAttributeNames()).toEqual([])
    }
  })
})

/** A guard on an object prop whose fields the element reads. */
const OBJECT_GUARD = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'
export function GUser(props: { user?: { name: string; tags: string[] } | null }) {
  if (!props.user) return null
  return <p title={props.user.name}>{props.user.name}:{props.user.tags.length}</p>
}

export function AppUser(props: { user?: { name: string; tags: string[] } | null }) {
  const [state, setState] = createSignal({ user: props.user })
  createEffect(() => { (globalThis as any).__guard.set = setState })
  return (
    <div>
      <b>before</b>
      <GUser user={state().user} />
      <i>after</i>
    </div>
  )
}
`

describe.each([['CSR mount', csr], ['SSR + hydration', ssr]] as const)('object guard, %s', (_label, mount) => {
  test.each([
    ['absent at first', {}],
    ['null at first', { user: null }],
    ['present at first', { user: { name: 'z', tags: [] } }],
  ])('follows the object: %s', async (_name, props) => {
    await start(mount, 'User', OBJECT_GUARD, props)
    const set = (user: unknown) => probe().set({ user })
    expect(texts('p')).toBe('user' in props && props.user ? 'z:0' : '')

    set({ name: 'a', tags: ['x'] })
    expect(texts('p')).toBe('a:1')
    expect(q('p')!.getAttribute('title')).toBe('a')
    set(null)
    expect(q('p')).toBeNull()
    set({ name: '', tags: [] })
    expect(texts('p')).toBe(':0')
    set(undefined)
    expect(q('p')).toBeNull()
    set({ name: 'b', tags: [] })
    expect(texts('p')).toBe('b:0')
    expect(texts('div > *')).toBe('before,b:0,after')
  })
})
