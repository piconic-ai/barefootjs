/**
 * Child initialisers of a static loop nested in a static loop: each inner
 * loop initialises its own components, over the rows its template rendered.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createComponent } from '@barefootjs/client/runtime'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileFixtureJSX } from '../harness-program'

const registerDom = typeof document === 'undefined'
let dir: string

beforeAll(async () => {
  if (registerDom) GlobalRegistrator.register()
  dir = await mkdtemp(join(import.meta.dir, '.nested-init-'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
  if (registerDom) await GlobalRegistrator.unregister()
})

const adapters = [
  ['Hono', () => new HonoAdapter()],
  ['Jinja', () => new JinjaAdapter()],
] as const

let seq = 0

/** Mount `body` in a root component and click every button, returning what each showed and logged. */
async function mount(adapter: () => HonoAdapter | JinjaAdapter, body: string, groups = 'GROUPS') {
  const id = seq++
  const source = `
'use client'
import { createSignal } from '@barefootjs/client'

const GROUPS = ['x', 'y']
const L = ['b', 'a', 'c']
const SKIP = 'a'
const P = ['p']
const M = ['m', 'n']

function Box${id}(props: { children?: any }) {
  return <div>{props.children}</div>
}

function Row${id}(props: { v: string }) {
  return <button onClick={() => console.log(props.v)}>{props.v}</button>
}

export function Root${id}() {
  const [groups] = createSignal(['x', 'y'])
  return <section>{${groups}.map(q => ${body.replaceAll('Box', `Box${id}`).replaceAll('Row', `Row${id}`)})}</section>
}
`
  const result = compileFixtureJSX(source, `root${id}.tsx`, { adapter: adapter() })
  const errors = result.errors.filter(error => error.severity === 'error')
  if (errors.length) throw new Error(errors.map(e => `${e.code} ${e.message}`).join('\n'))
  const path = join(dir, `root${id}.mjs`)
  const code = result.files.find(file => file.type === 'clientJs')!.content
    .replace(/^import '\/\* @bf-child:.*$/gm, '')
  await Bun.write(path, code)
  await import(path)
  const element = createComponent(`Root${id}`, {}) as HTMLElement
  document.body.append(element)
  const logged: unknown[] = []
  const log = spyOn(console, 'log').mockImplementation(value => { logged.push(value) })
  const shown = [...element.querySelectorAll('button')].map(b => b.textContent)
  try {
    for (const button of element.querySelectorAll('button')) button.click()
  } finally {
    log.mockRestore()
    element.remove()
  }
  return { shown, logged, code }
}

const shapes: [string, string, string[]][] = [
  ['control element plain', `<div key={q}>{L.map(i => <Row key={i} v={q + i} />)}</div>`, ['xb','xa','xc','yb','ya','yc']],
  ['control element wrapped', `<div key={q}>{L.map(i => <p key={i}><Row v={q + i} /></p>)}</div>`, ['xb','xa','xc','yb','ya','yc']],
  ['control box plain', `<Box key={q}>{L.map(i => <Row key={i} v={q + i} />)}</Box>`, ['xb','xa','xc','yb','ya','yc']],
  ['control box wrapped', `<Box key={q}>{L.map(i => <p key={i}><Row v={q + i} /></p>)}</Box>`, ['xb','xa','xc','yb','ya','yc']],
  [
    'component-rooted filtered inner loop',
    `<Box key={q}>{L.filter(i => i !== 'a').map(i => <Row key={i} v={q + i} />)}</Box>`,
    ['xb', 'xc', 'yb', 'yc'],
  ],
  [
    'element-rooted filtered inner loop',
    `<div key={q}>{L.filter(i => i !== 'a').map(i => <Row key={i} v={q + i} />)}</div>`,
    ['xb', 'xc', 'yb', 'yc'],
  ],
  [
    'component-rooted sorted inner loop',
    `<Box key={q}>{L.toSorted((a, b) => a.localeCompare(b)).map(i => <Row key={i} v={q + i} />)}</Box>`,
    ['xa', 'xb', 'xc', 'ya', 'yb', 'yc'],
  ],
  [
    'element-rooted sorted inner loop',
    `<div key={q}>{L.toSorted((a, b) => a.localeCompare(b)).map(i => <Row key={i} v={q + i} />)}</div>`,
    ['xa', 'xb', 'xc', 'ya', 'yb', 'yc'],
  ],
  [
    'component-rooted sibling loops with different callback names',
    `<Box key={q}>{L.map(i => <Row key={i} v={q + i} />)}{L.map(j => <Row key={'2' + j} v={q + '2' + j} />)}</Box>`,
    ['xb', 'xa', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'ya', 'yc', 'y2b', 'y2a', 'y2c'],
  ],
  [
    'element-rooted sibling loops with different callback names',
    `<div key={q}>{L.map(i => <Row key={i} v={q + i} />)}{L.map(j => <Row key={'2' + j} v={q + '2' + j} />)}</div>`,
    ['xb', 'xa', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'ya', 'yc', 'y2b', 'y2a', 'y2c'],
  ],
  [
    'component-rooted filtered loop before a sibling over the same array',
    `<Box key={q}>{L.filter(i => i !== 'a').map(i => <Row key={i} v={q + i} />)}{L.map(i => <Row key={'2' + i} v={q + '2' + i} />)}</Box>`,
    ['xb', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'yc', 'y2b', 'y2a', 'y2c'],
  ],
  [
    'element-rooted filtered loop before a sibling over the same array',
    `<div key={q}>{L.filter(i => i !== 'a').map(i => <Row key={i} v={q + i} />)}{L.map(i => <Row key={'2' + i} v={q + '2' + i} />)}</div>`,
    ['xb', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'yc', 'y2b', 'y2a', 'y2c'],
  ],
  [
    'filter predicate reading a const nothing else reads',
    `<Box key={q}>{L.filter(i => i !== SKIP).map(i => <Row key={i} v={q + i} />)}</Box>`,
    ['xb', 'xc', 'yb', 'yc'],
  ],
  [
    'block-body filter predicate, then sort, with an index',
    `<div key={q}>{L.filter(i => { const no = SKIP; return i !== no }).toSorted((a, b) => b.localeCompare(a)).map((i, n) => <Row key={i} v={q + i + n} />)}</div>`,
    ['xc0', 'xb1', 'yc0', 'yb1'],
  ],
  [
    'sibling loops of wrapped rows',
    `<div key={q}>{L.map(i => <p key={i}><Row v={q + i} /></p>)}{L.map(j => <p key={'2' + j}><Row v={q + '2' + j} /></p>)}</div>`,
    ['xb', 'xa', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'ya', 'yc', 'y2b', 'y2a', 'y2c'],
  ],
  // Two loops deep under a component row, the initialiser has no binding for
  // the middle loop, so a chain that reads it must not be restated there.
  [
    'depth-2 filter reading the middle loop under a component row',
    `<Box key={q}>{P.map(i => <p key={i}>{M.filter(m => m !== i).map(m => <Row key={m} v={q + m} />)}</p>)}</Box>`,
    ['xm', 'xn', 'ym', 'yn'],
  ],
]

describe.each(adapters)('%s client init of nested static loops', (_name, adapter) => {
  test.each(shapes)('%s', async (_shape, body, expected) => {
    const { shown, logged } = await mount(adapter, body)
    expect(shown).toEqual(expected)
    expect(logged).toEqual(expected)
  })
})

// The reconciled (signal-array) twin groups components per inner loop the same way.
describe.each(adapters)('%s client init of nested reconciled loops', (_name, adapter) => {
  test('sibling loops with different callback names', async () => {
    const expected = ['xb', 'xa', 'xc', 'x2b', 'x2a', 'x2c', 'yb', 'ya', 'yc', 'y2b', 'y2a', 'y2c']
    const { shown, logged } = await mount(
      adapter,
      `<div key={q}>{L.map(i => <p key={i}><Row v={q + i} /></p>)}{L.map(j => <p key={'2' + j}><Row v={q + '2' + j} /></p>)}</div>`,
      'groups()',
    )
    expect(shown).toEqual(expected)
    expect(logged).toEqual(expected)
  })
})
