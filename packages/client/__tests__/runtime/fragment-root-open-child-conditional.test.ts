/**
 * A fragment-root conditional whose branch is a child component, mounted while
 * open. The child's root is then also the parent's comment-scope proxy, and
 * the first pass replaces it: the child must still be initialised (once), and
 * again after a close and reopen.
 */
import { describe, test, expect, beforeAll, beforeEach, spyOn } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

const SHAPES = {
  ternary: `<>{props.open ? <Child label={props.label}/> : null}</>`,
  and: `<>{props.open && <Child label={props.label}/>}</>`,
  'followed by a sibling': `<>{props.open && <Child label={props.label}/>}<i/></>`,
  'child in both branches': `<>{props.open ? <Child label={props.label}/> : <Child label="z"/>}</>`,
}

// Each shape gets its own component names: the runtime registry is global.
function source(n: number, jsx: string, body = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'

function Child${n}(props: { label?: string }) {
  const [count, setCount] = createSignal(0)
  ;(globalThis as any).__inits++
  return <button onClick={() => setCount(count() + 1)}>{props.label}:{count()}</button>
}

export function App${n}(props: { open?: boolean; label?: string }) {
  ${body}
  return ${jsx.replaceAll('<Child ', `<Child${n} `)}
}`
}

let seq = 0
async function importCompiled(src: string, name: string) {
  const result = compileJSX(src, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const js = useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-open-child-')), `${name}.mjs`)
  writeFileSync(file, js)
  await import(file)
}

async function load(jsx: string, body?: string) {
  const n = ++seq
  const src = source(n, jsx, body)
  await importCompiled(src, `App${n}`)
  return { src, name: `App${n}` }
}

const inits = () => (globalThis as any).__inits as number
const text = () => document.body.textContent
const click = () =>
  document.querySelector('button')!.dispatchEvent(new window.Event('click', { bubbles: true }))

describe('fragment-root conditional with a child component, mounted open', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    ;(globalThis as any).__inits = 0
  })

  for (const [shape, jsx] of Object.entries(SHAPES)) {
    test(`hydration: ${shape}`, async () => {
      const { src, name } = await load(
        jsx.replaceAll('props.open', 'open()').replaceAll('props.label', 'label()'),
        `const [open, setOpen] = createSignal(true); const [label, setLabel] = createSignal('a')
  ;(globalThis as any).__set = { open: setOpen, label: setLabel }`,
      )
      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(),
        source: src,
        componentName: name,
        props: { __instanceId: `${name}_test` },
      })
      const warn = spyOn(console, 'warn')
      warn.mockClear()
      const { rehydrateAll, flushHydration } = await import(runtimePath)
      rehydrateAll()
      flushHydration()
      const set = (globalThis as any).__set
      expect(inits()).toBe(1)
      click()
      set.label('b')
      expect(text()).toBe('b:1')
      set.open(false)
      set.open(true)
      expect(text()).toBe('b:0')
      expect(inits()).toBe(shape === 'child in both branches' ? 3 : 2)
      click()
      set.label('c')
      expect(text()).toBe('c:1')
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    for (const mode of ['render', 'createComponent'] as const) {
      test(`${mode}: ${shape}`, async () => {
        const { name } = await load(jsx)
        const { render, createComponent } = await import(runtimePath)
        const { createSignal } = await import('../../src/reactive')
        const [open, setOpen] = createSignal(true)
        const [label, setLabel] = createSignal('a')
        const props = { get open() { return open() }, get label() { return label() } }
        const warn = spyOn(console, 'warn')
        warn.mockClear()
        if (mode === 'render') render(document.body, name, props)
        else document.body.appendChild(createComponent(name, props))
        expect(inits()).toBe(1)
        click()
        setLabel('b')
        expect(text()).toBe('b:1')
        setOpen(false)
        setOpen(true)
        expect(text()).toBe('b:0')
        expect(inits()).toBe(shape === 'child in both branches' ? 3 : 2)
        click()
        setLabel('c')
        expect(text()).toBe('c:1')
        expect(warn).not.toHaveBeenCalled()
        warn.mockRestore()
      })
    }
  }

  test('a closed branch resolves to no child', async () => {
    const { src, name } = await load(
      `<>{open() ? <Child label="a"/> : null}</>`,
      'const [open, setOpen] = createSignal(true); ;(globalThis as any).__close = () => setOpen(false)',
    )
    document.body.innerHTML = await renderHonoComponent({
      adapter: new HonoAdapter(),
      source: src,
      componentName: name,
      props: { __instanceId: `${name}_test` },
    })
    // The server's button is the scope's proxy; the first pass replaces it.
    const proxy = document.querySelector('button')!
    const { rehydrateAll, flushHydration, $c } = await import(runtimePath)
    rehydrateAll()
    flushHydration()
    ;(globalThis as any).__close()
    expect(document.querySelector('button')).toBeNull()
    expect($c(proxy, 's1')[0] === null).toBe(true)
  })

  // The child's root is the parent's proxy and both hold a Leaf at the same
  // slot id: the child's own button must keep working. The sibling button is
  // not asserted, since both inits look it up on the same element.
  for (const mode of ['hydration', 'render', 'createComponent'] as const) {
    test(`${mode}: a button inside the leading child beside a conditional sibling`, async () => {
      const n = ++seq
      const src = `'use client'
import { createSignal } from '@barefootjs/client'

function Leaf${n}() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}

function Child${n}(props: { label: string }) {
  const [suffix] = createSignal('!')
  return <div>{props.label}{suffix()}<Leaf${n}/></div>
}

export function App${n}(props: { open?: boolean }) {
  return <><Child${n} label="first"/>{props.open && <Leaf${n}/>}</>
}`
      const name = `App${n}`
      await importCompiled(src, name)
      const { render, createComponent, rehydrateAll, flushHydration } = await import(runtimePath)
      if (mode === 'hydration') {
        document.body.innerHTML = await renderHonoComponent({
          adapter: new HonoAdapter(),
          source: src,
          componentName: name,
          props: { __instanceId: `${name}_test`, open: true },
        })
        rehydrateAll()
        flushHydration()
      } else if (mode === 'render') render(document.body, name, { open: true })
      else document.body.appendChild(createComponent(name, { open: true }))
      click()
      expect(document.querySelector('div > button')!.textContent).toBe('1')
    })
  }
})
