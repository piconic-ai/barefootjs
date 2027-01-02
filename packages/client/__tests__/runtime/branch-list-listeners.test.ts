/**
 * The rows of a `.map()` inside a condition answer an event through a listener
 * on the element around the condition. That element outlives the branch, so
 * every opening must not add one more: a row runs its handler once, and still
 * before the element's own handler.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { compileJSX } from '../../../jsx/src/compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const ROW = '<li key={n}><button onClick={() => log(n)}>{n}</button></li>'
const SHAPES: Record<string, string> = {
  and: `<ul>{open() && SRC.map(n => ${ROW})}</ul>`,
  'ternary with null': `<ul>{open() ? SRC.map(n => ${ROW}) : null}</ul>`,
  'false arm': `<ul>{!open() ? null : SRC.map(n => ${ROW})}</ul>`,
  'a list in each arm': `<ul>{open() ? SRC.map(n => ${ROW}) : SRC.map(n => <li key={n}>{n}</li>)}</ul>`,
  'a condition in the branch': `<ul>{open() && (list().length > 0 && SRC.map(n => ${ROW}))}</ul>`,
  'a condition beside an element in the branch': `<ul>{open() && <><li>x</li>{list().length > 0 && SRC.map(n => ${ROW})}</>}</ul>`,
  'an element in the branch': `<div>{open() && <ul>{SRC.map(n => ${ROW})}</ul>}</div>`,
  'rows of two elements': `<ul>{open() && SRC.map(n => <><li key={n}>x</li>${ROW.replace(' key={n}', '')}</>)}</ul>`,
  'an event that does not bubble': `<ul>{open() && SRC.map(n => ${ROW.replace('onClick', 'onFocus')})}</ul>`,
  'an element moved out of the row': `<ul>{open() && SRC.map(n => <li key={n}><button ref={moveOut} onClick={() => log(n)}>{n}</button></li>)}</ul>`,
}
const SOURCES = { signal: 'list()', constant: 'NAMES' }

const g = globalThis as any
let seq = 0

async function load(jsx: string, open: boolean, before = '') {
  const name = `BranchListeners${++seq}`
  const source = `'use client'
import { createSignal, createPortal } from '@barefootjs/client'
const NAMES = ['a', 'b']
const log = (n: string) => { (globalThis as any).__log.push(n) }
${before}
export function ${name}(props: { items: string[] }) {
  const [open, setOpen] = createSignal(${open})
  const [list, setList] = createSignal(['a', 'b'])
  const moveOut = (el: HTMLElement) => {
    if (el.parentNode !== document.body) createPortal(el, document.body, { ownerScope: el.closest('[bf-s]') ?? undefined })
  }
  ;(globalThis as any).__set = { open: setOpen, list: setList }
  return ${jsx}
}`
  const result = compileJSX(source, 'component.tsx', { adapter: new HonoAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const file = join(mkdtempSync(join(tmpdir(), 'bf-branch-listeners-')), `${name}.mjs`)
  writeFileSync(file, useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content))
  await import(file)
  return { source, name }
}

/** What the rows' handlers logged when each button got the event once. */
function fire(type: string): string[] {
  g.__log = []
  for (const button of document.querySelectorAll('button')) {
    button.dispatchEvent(new window.Event(type, { bubbles: type === 'click' }))
  }
  return g.__log
}

beforeEach(() => {
  document.body.innerHTML = ''
  g.__log = []
})

describe('a list in a condition answers an event once after its branch was closed and opened', () => {
  const runtime = import('../../src/runtime/index')

  for (const [shape, template] of Object.entries(SHAPES)) {
    for (const [from, expr] of Object.entries(SOURCES)) {
      for (const mount of ['hydrated', 'mounted on the client']) {
        // Serving costs most of the time, so one source covers it.
        if (mount === 'hydrated' && from !== 'signal') continue
        // Served open, this shape renders its moved elements a second time: a
        // separate gap.
        if (mount === 'hydrated' && template.includes('moveOut')) continue
        for (const open of [true, false]) test(`${shape}, ${from}, ${mount}, ${open ? 'open' : 'closed'} at first`, async () => {
          const { render, rehydrateAll, flushHydration } = await runtime
          const { source, name } = await load(template.replaceAll('SRC', expr), open)
          const props = { items: ['a', 'b'] }
          if (mount === 'hydrated') {
            document.body.innerHTML = await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName: name, props: { ...props, __instanceId: `${name}_x` } })
            rehydrateAll()
            flushHydration()
          } else {
            render(document.body, name, props)
          }

          const type = template.includes('onFocus') ? 'focus' : 'click'
          if (open) expect(fire(type)).toEqual(['a', 'b'])
          for (let i = 0; i < 2; i++) {
            g.__set.open(false)
            expect(fire(type)).toEqual([])
            g.__set.open(true)
            expect(fire(type)).toEqual(['a', 'b'])
          }
          if (from !== 'signal') return
          g.__set.list(['b', 'c'])
          expect(fire(type)).toEqual(['b', 'c'])
        })
      }
    }
  }

  for (const open of ['', 'a handler that closes the branch']) test(`before the handler of the element around it${open && `, ${open}`}`, async () => {
    const { render } = await runtime
    const own = open ? 'setOpen(false)' : "log('own')"
    const { name } = await load(`<ul onClick={() => ${own}}>{open() && list().map(n => ${ROW})}</ul>`, true)
    render(document.body, name, { items: [] })
    for (let i = 0; i < 3; i++) {
      g.__log = []
      document.querySelector('button')!.click()
      expect(g.__log).toEqual(open ? ['a'] : ['a', 'own'])
      g.__set.open(false)
      g.__set.open(true)
    }
  })

  test('two events of one DOM name on a row', async () => {
    const { render } = await runtime
    const { name } = await load(`<ul>{open() && list().map(n => <li key={n} onDblClick={() => log('row ' + n)}><button onDoubleClick={() => log(n)}>{n}</button></li>)}</ul>`, true)
    render(document.body, name, { items: [] })
    g.__set.open(false)
    g.__set.open(true)
    document.querySelector('button')!.dispatchEvent(new window.Event('dblclick', { bubbles: true }))
    expect(g.__log.sort()).toEqual(['a', 'row a'])
  })

  test("beside a list of the component whose element it is in", async () => {
    const { flushHydration, rehydrateAll } = await runtime
    const pass = `Pass${seq + 1}`
    const { name, source } = await load(
      `<${pass}>{open() && list().map(n => ${ROW})}</${pass}>`,
      false,
      `function ${pass}(props: { children?: any }) {
  const [own] = createSignal(true)
  return <ul>{own() && ['z'].map(n => <li key={n}><button onClick={() => log('own ' + n)}>{n}</button></li>)}{props.children}</ul>
}`,
    )
    document.body.innerHTML = await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName: name, props: { __instanceId: `${name}_x` } })
    rehydrateAll()
    flushHydration()
    for (let i = 0; i < 2; i++) {
      g.__set.open(true)
      expect(fire('click')).toEqual(['own z', 'a', 'b'])
      g.__set.open(false)
      expect(fire('click')).toEqual(['own z'])
    }
  })
})
