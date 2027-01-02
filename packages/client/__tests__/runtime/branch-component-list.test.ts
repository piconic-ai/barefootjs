/**
 * A `.map()` of components inside a condition branch: every row must be
 * initialised (once), after hydration, on a client mount, and again after the
 * branch is closed and reopened; a closed branch's rows must be disposed.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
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

const LIST = 'SRC.map((i) => <Part key={i} label={i}/>)'
const ROW_LIST = 'SRC.map((i) => <li key={i}><Part label={i}/></li>)'
const SHAPES: Record<string, string> = {
  and: `<div>{open() && ${LIST}}</div>`,
  ternary: `<div>{open() ? ${LIST} : null}</div>`,
  'ternary false arm': `<div>{!open() ? null : ${LIST}}</div>`,
  'wrapper element': `<div>{open() && <section>{${LIST}}</section>}</div>`,
  'fragment in branch': `<div>{open() && <>{${LIST}}</>}</div>`,
  'fragment with sibling': `<div>{open() && <><i/>{${LIST}}</>}</div>`,
  'inside a row element': `<ul>{open() && ${ROW_LIST}}</ul>`,
  'inside a row element, ternary': `<ul>{!open() ? null : ${ROW_LIST}}</ul>`,
  'deep in a row, list element in branch': `<div>{open() && <ul>{${ROW_LIST.replace('<Part', '<b><Part').replace('/></li>', '/></b></li>')}}</ul>}</div>`,
  'inside a row of two elements': `<ul>{open() && ${ROW_LIST.replace('<li key={i}>', '<><li key={i}/><li>').replace('</li>)', '</li></>)')}}</ul>`,
  'nested condition': `<div>{open() && <section>{SRC.length > 0 && ${LIST}}</section>}</div>`,
}
const SOURCES = {
  signal: 'list()',
  prop: 'props.items',
  constant: 'NAMES',
}

// Each case gets its own component names: the runtime registry is global.
function source(n: number, jsx: string, body: string): string {
  return `'use client'
import { createSignal, createEffect, onCleanup } from '@barefootjs/client'

const NAMES = ['a', 'b']

function Part${n}(props: { label: string; onPick?: (v: string) => void }) {
  const [on, setOn] = createSignal(false)
  ;(globalThis as any).__inits++
  createEffect(() => { (globalThis as any).__live++; onCleanup(() => { (globalThis as any).__live-- }) })
  return <button type="button" onClick={() => { setOn(!on()); props.onPick?.(props.label) }}>{on() ? '+' : '-'}{props.label};</button>
}

export function App${n}(props: { items: string[]; open: boolean }) {
  const [open, setOpen] = createSignal(true)
  const [list, setList] = createSignal(['a', 'b'])
  ;(globalThis as any).__set = { open: setOpen, list: setList }
  ${body}
  return ${jsx.replaceAll('<Part ', `<Part${n} `)}
}`
}

let seq = 0
async function load(jsx: string, body = '') {
  const n = ++seq
  const name = `App${n}`
  const src = source(n, jsx, body)
  const result = compileJSX(src, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const js = useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-branch-list-')), `${name}.mjs`)
  writeFileSync(file, js)
  await import(file)
  return { src, name }
}

const g = globalThis as any
const buttons = () => [...document.querySelectorAll('button')]
const text = () => buttons().map(b => b.textContent).join('')
const clickAll = () => buttons().forEach(b => b.dispatchEvent(new window.Event('click', { bubbles: true })))

function exercise() {
  const set = g.__set
  expect(g.__inits).toBe(2)
  expect(g.__live).toBe(2)
  clickAll()
  expect(text()).toBe('+a;+b;')
  set.open(false)
  expect(text()).toBe('')
  expect(g.__live).toBe(0)
  set.open(true)
  expect(text()).toBe('-a;-b;')
  expect(g.__inits).toBe(4)
  expect(g.__live).toBe(2)
  clickAll()
  expect(text()).toBe('+a;+b;')
}

describe('a list of components inside a condition', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    g.__inits = 0
    g.__live = 0
  })

  for (const [shape, template] of Object.entries(SHAPES)) {
    for (const [sourceName, expr] of Object.entries(SOURCES)) {
      // A constant condition over a constant list is no `insert()` of its own,
      // so nothing collects the list there: a separate gap.
      if (shape === 'nested condition' && sourceName === 'constant') continue
      const jsx = template.replaceAll('SRC', expr)

      test(`hydration: ${shape}, ${sourceName}`, async () => {
        const { src, name } = await load(jsx)
        document.body.innerHTML = await renderHonoComponent({
          adapter: new HonoAdapter(),
          source: src,
          componentName: name,
          props: { __instanceId: `${name}_test`, items: ['a', 'b'] },
        })
        const { rehydrateAll, flushHydration } = await import(runtimePath)
        rehydrateAll()
        flushHydration()
        exercise()
      })

      for (const mode of ['render', 'createComponent'] as const) {
        test(`${mode}: ${shape}, ${sourceName}`, async () => {
          const { name } = await load(jsx)
          const { render, createComponent } = await import(runtimePath)
          if (mode === 'render') render(document.body, name, { items: ['a', 'b'] })
          else document.body.appendChild(createComponent(name, { items: ['a', 'b'] }))
          exercise()
        })
      }
    }
  }

  test('rows added and removed while open, with a handler, an index and a filter', async () => {
    const { name } = await load(
      `<div>{open() && list().filter((i) => i !== 'x').map((i, n) => <Part key={i} label={n + i} onPick={pick}/>)}</div>`,
      `const pick = (v: string) => { (globalThis as any).__picked.push(v) }`,
    )
    const { render } = await import(runtimePath)
    g.__picked = []
    render(document.body, name, {})
    expect(g.__inits).toBe(2)
    g.__set.list(['a', 'x', 'b', 'c'])
    expect(g.__inits).toBe(3)
    clickAll()
    expect(g.__picked).toEqual(['0a', '1b', '2c'])
    g.__set.list(['c'])
    expect(g.__live).toBe(1)
    g.__set.open(false)
    expect(g.__live).toBe(0)
  })

  // Rows the client cannot start yet keep the HTML they were printed with.
  const printed: [string, string, string][] = [
    ['a component beside the element of a fragment row', "<div>{open() && NAMES.map((i) => <><b key={i}>{i}</b><Part label={i}/></>)}</div>", 'a-a;b-b;'],
    ['a destructured param with a default', "<ul>{open() && [{ id: 'a' }].map(({ id, zz = 'd' }: { id: string; zz?: string }) => <li key={id}>{zz}<Part label={zz}/></li>)}</ul>", 'd-d;'],
  ]
  for (const [shape, jsx, shown] of printed) test(`constant rows keep their output: ${shape}`, async () => {
    const { name } = await load(jsx)
    const { render } = await import(runtimePath)
    render(document.body, name, {})
    expect(document.body.textContent).toBe(shown)
    g.__set.open(false)
    g.__set.open(true)
    expect(document.body.textContent).toBe(shown)
  })
})
