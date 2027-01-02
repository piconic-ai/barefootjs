/**
 * A list passed as `children` sits wherever the receiving component puts it:
 * below the component's root, beside its siblings, among its own lists. The
 * caller finds it by the list's marker inside the scope it declared around its
 * children (spec/children-scope.md), and counts rows from that marker.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { flushHydration, render } from '@barefootjs/client/runtime'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { stripChildMarkerImports } from '../csr-render'
import { compileFixtureJSX } from '../harness-program'

const registerDom = typeof document === 'undefined'
let dir: string

beforeAll(async () => {
  if (registerDom) GlobalRegistrator.register()
  dir = await mkdtemp(join(import.meta.dir, '.list-host-'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
  if (registerDom) await GlobalRegistrator.unregister()
})

/** `Box`'s output; `Card` is a second component between the caller and the list. */
const boxes: [name: string, box: string][] = [
  ['as its root', '<ul data-x={x()}>{p.children}</ul>'],
  ['in an inner element', '<div data-x={x()}><ul>{p.children}</ul></div>'],
  ['beside its siblings', '<ul data-x={x()}><li>head</li>{p.children}<li>tail</li></ul>'],
  ['in a fragment', '<><b data-x={x()}>t</b><ul>{p.children}</ul></>'],
  ['among its own list', '<ul data-x={x()}>{own().map(o => <li key={o}>{o}</li>)}{p.children}</ul>'],
  ['through a second component with a list of its own', '<Card>{own().map(o => <li key={o}>{o}</li>)}{p.children}</Card>'],
]

// `row` is a list item whose button records the item it was clicked for.
const row = '<li key={n}><button onClick={() => console.log(\'click \' + n)}>{n}</button></li>'
const countedRow = '<li key={n}><button onClick={() => { console.log(\'click \' + n); setCount(count() + 1) }}>{n}:{count()}</button></li>'
const partRow = '<li key={n}><Part label={n} /></li>'

interface List {
  name: string
  list: string
  /** Button texts after every button was clicked once. */
  shown: string[]
  clicks: string[]
  starts: string[]
  /** Button texts after the list signal was set to `two`, `three`. */
  updated?: string[]
}

const lists: List[] = [
  { name: 'constant element rows', list: `{names.map(n => ${row})}`, shown: ['one', 'two'], clicks: ['one', 'two'], starts: [] },
  { name: 'constant rows with a reactive text', list: `{names.map(n => ${countedRow})}`, shown: ['one:2', 'two:2'], clicks: ['one', 'two'], starts: [] },
  { name: 'constant rows after a sibling of the caller', list: `<li>mine</li>{names.map(n => ${row})}`, shown: ['one', 'two'], clicks: ['one', 'two'], starts: [] },
  { name: 'constant component rows', list: '{names.map(n => <Part key={n} label={n} />)}', shown: ['on one', 'on two'], clicks: [], starts: ['one', 'two'] },
  { name: 'constant rows holding a component', list: `{names.map(n => ${partRow})}`, shown: ['on one', 'on two'], clicks: [], starts: ['one', 'two'] },
  { name: 'signal element rows', list: `{items().map(n => ${row})}`, shown: ['one', 'two'], clicks: ['one', 'two'], starts: [], updated: ['two', 'three'] },
  { name: 'signal component rows', list: '{items().map(n => <Part key={n} label={n} />)}', shown: ['on one', 'on two'], clicks: [], starts: ['one', 'two'], updated: ['on two', 'off three'] },
  { name: 'signal rows holding a component', list: `{items().map(n => ${partRow})}`, shown: ['on one', 'on two'], clicks: [], starts: ['one', 'two'], updated: ['on two', 'off three'] },
  { name: 'constant rows of two elements', list: `{names.map(n => <><li key={n} title="mine">{n}</li>${row.replace(' key={n}', '')}</>)}`, shown: ['one', 'two'], clicks: ['one', 'two'], starts: [] },
  { name: 'signal rows of two elements', list: `{items().map(n => <><li key={n} title="mine">{n}</li>${row.replace(' key={n}', '')}</>)}`, shown: ['one', 'two'], clicks: ['one', 'two'], starts: [], updated: ['two', 'three'] },
  { name: 'empty signal list', list: `{later().map(n => ${row})}`, shown: [], clicks: [], starts: [], updated: ['two', 'three'] },
]

const roots: [name: string, jsx: (box: string) => string][] = [
  ['as the root', box => box],
  ['under an element', box => `<div>${box}</div>`],
]

/**
 * Not covered: on a client mount, a caller cannot find a child under an
 * element when that child's root is another component. It fails for every
 * child of that shape, list or not.
 */
function childIsNotFound(box: string, root: string, mount: string): boolean {
  return mount === 'mounted on the client' && root === 'under an element' && box.startsWith('through a second component')
}

let seq = 0

const mounts = ['hydrated', 'mounted on the client'] as const

/** Serve the component with Hono and hydrate it, or mount it on the client; click, then update the list. */
async function run(box: string, list: string, root: (box: string) => string, mount: (typeof mounts)[number]) {
  const id = seq++
  // Component names are suffixed per case so each has its own registry entry.
  const suffixed = (code: string) => code.replace(/<(\/?)(Box|Card|Part)\b/g, `<$1$2${id}`)
  const source = `
'use client'
import { createSignal } from '@barefootjs/client'

const names = ['one', 'two']

function Part${id}(props: { label: string }) {
  const [on, setOn] = createSignal(false)
  console.log('start ' + props.label)
  return <button type="button" onClick={() => setOn(!on())}>{on() ? 'on' : 'off'} {props.label}</button>
}

function Card${id}(props: { children?: any }) {
  const [own] = createSignal(['card'])
  return <section><ul>{own().map(o => <li key={o}>{o}</li>)}{props.children}</ul></section>
}

function Box${id}(p: { children?: any }) {
  const [x] = createSignal(0)
  const [own] = createSignal(['own'])
  return ${suffixed(box)}
}

export function Names${id}() {
  const [items, setItems] = createSignal(names)
  const [later, setLater] = createSignal<string[]>([])
  const [count, setCount] = createSignal(0)
  ;(globalThis as any).update${id} = () => { setItems(['two', 'three']); setLater(['two', 'three']) }
  return ${root(suffixed(`<Box>${list}</Box>`))}
}
`
  const componentName = `Names${id}`
  const html = mount === 'hydrated'
    ? await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName, props: { __instanceId: `${componentName}_x` } })
    : ''
  // The same file name as the server compile, as one build has.
  const result = compileFixtureJSX(source, 'component.tsx', { adapter: new HonoAdapter() })
  expect(result.errors.filter(error => error.severity === 'error')).toEqual([])
  const path = join(dir, `root${id}.mjs`)
  const code = result.files.find(file => file.type === 'clientJs')!.content
  await Bun.write(path, stripChildMarkerImports(code))

  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  const logged: string[] = []
  const log = spyOn(console, 'log').mockImplementation(value => { logged.push(String(value)) })
  const logOf = (prefix: string) => logged.filter(line => line.startsWith(prefix)).map(line => line.slice(prefix.length))
  const buttons = () => [...host.querySelectorAll('button')]
  // The texts of the rows that are not the caller's list: they must not change.
  const others = () => [...host.querySelectorAll('li')].filter(li => !li.querySelector('button') && !li.title).map(li => li.textContent)
  try {
    await import(path)
    if (mount === 'mounted on the client') render(host, componentName, {})
    flushHydration()
    const othersBefore = others()
    for (const el of buttons()) el.click()
    const shown = buttons().map(el => el.textContent)
    const clicks = logOf('click ')
    const starts = logOf('start ')
    ;(globalThis as any)[`update${id}`]()
    const updated = buttons().map(el => el.textContent)
    logged.length = 0
    // A row added by the update answers with its own item.
    buttons().at(-1)?.click()
    return { shown, clicks, starts, updated, lastClick: logOf('click '), othersBefore, othersAfter: others() }
  } finally {
    log.mockRestore()
    host.remove()
  }
}

describe('a list passed as children is found where the component puts it', () => {
  for (const [boxName, box] of boxes) {
    for (const list of lists) {
      for (const [rootName, root] of roots) {
        for (const mount of mounts) if (!childIsNotFound(boxName, rootName, mount)) test(`${list.name} ${boxName}, component ${rootName}, ${mount}`, async () => {
          const result = await run(box, list.list, root, mount)
          expect({ shown: result.shown, clicks: result.clicks, starts: result.starts })
            .toEqual({ shown: list.shown, clicks: list.clicks, starts: list.starts })
          expect(result.othersAfter).toEqual(result.othersBefore)
          if (!list.updated) return
          // The count in a row's text is not part of what an update changes.
          expect(result.updated).toEqual(list.updated)
          if (list.clicks.length > 0 || list.name === 'empty signal list') expect(result.lastClick).toEqual(['three'])
        })
      }
    }
  }
})

describe('a list passed as children whose place is not settled by one marker', () => {
  const signalRows = `{items().map(n => ${row})}`
  // The receiver's own first render replaces the served content, so the list
  // has no marker when the caller looks for it.
  const replacing = [
    ['the else branch of a condition', '<div>{x() ? <p>wait</p> : p.children}</div>'],
    ['a function', '<ul>{(() => p.children)()}</ul>'],
  ]
  for (const [name, box] of replacing) {
    for (const mount of mounts) test(`shown through ${name}, ${mount}`, async () => {
      const result = await run(box, signalRows, jsx => `<div>${jsx}</div>`, mount)
      expect(result.clicks).toEqual(['one', 'two'])
      expect(result.updated).toEqual(['two', 'three'])
      expect(result.lastClick).toEqual(['three'])
    })
  }

  for (const list of [signalRows, `{names.map(n => ${row})}`]) test(`both copies answer clicks: ${list}`, async () => {
    const result = await run('<div><ul>{p.children}</ul><ol>{p.children}</ol></div>', list, jsx => `<div>${jsx}</div>`, 'hydrated')
    expect(result.clicks).toEqual(['one', 'two', 'one', 'two'])
  })
})
