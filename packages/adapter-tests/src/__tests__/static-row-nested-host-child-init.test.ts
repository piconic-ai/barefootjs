/**
 * A constant list's rows start their components however deep the list's own
 * component sits (#4370): the row's child is then served with a `bf-s` ending
 * in `_sN_sM`, and is still found by its `bf-h` / `bf-m`.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { flushHydration } from '@barefootjs/client/runtime'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { stripChildMarkerImports } from '../csr-render'
import { compileFixtureJSX } from '../harness-program'

const registerDom = typeof document === 'undefined'
let dir: string

beforeAll(async () => {
  if (registerDom) GlobalRegistrator.register()
  dir = await mkdtemp(join(import.meta.dir, '.nested-host-'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
  if (registerDom) await GlobalRegistrator.unregister()
})

const button = '<button type="button" onClick={() => setOn(!on())}>{on() ? \'on\' : \'off\'} {props.label}</button>'

const parts = [
  ['element-rooted', button],
  ['fragment-rooted', `<>${button}<i /></>`],
] as const

const rows: [string, string][] = [
  ['element row', '{names.map(name => <li key={name}><Part label={name} /></li>)}'],
  ['inner list', '{groups.map(g => <li key={g}>{names.map(name => <b key={name}><Part label={name} /></b>)}</li>)}'],
]

let seq = 0

/** Serve `root` with Hono, hydrate it, press every button once, and read them back. */
async function press(part: string, row: string, root: 'Names' | 'Around') {
  const id = seq++
  const source = `
'use client'
import { createSignal } from '@barefootjs/client'

const names = ['one', 'two']
const groups = ['g']

function Part${id}(props: { label: string }) {
  const [on, setOn] = createSignal(false)
  console.log('start ' + props.label)
  return ${part}
}

export function Names${id}() {
  return <ul>${row.replaceAll('<Part', `<Part${id}`)}</ul>
}

export function Around${id}() {
  return <div><Names${id} /></div>
}
`
  const html = await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName: `${root}${id}`, props: { __instanceId: `${root}${id}_x` } })
  const result = compileFixtureJSX(source, `root${id}.tsx`, { adapter: new HonoAdapter() })
  expect(result.errors.filter(error => error.severity === 'error')).toEqual([])
  const path = join(dir, `root${id}.mjs`)
  const code = stripChildMarkerImports(result.files.find(file => file.type === 'clientJs')!.content)
  await Bun.write(path, code)

  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  const logged: string[] = []
  const log = spyOn(console, 'log').mockImplementation(value => { logged.push(String(value)) })
  try {
    await import(path)
    flushHydration()
    for (const el of host.querySelectorAll('button')) el.click()
    const shown = [...host.querySelectorAll('button')].map(el => el.textContent)
    return { shown, starts: logged.filter(line => line.startsWith('start ')) }
  } finally {
    log.mockRestore()
    host.remove()
  }
}

describe('constant-list row components start under a nested host', () => {
  for (const [partName, part] of parts) {
    for (const [rowName, row] of rows) {
      for (const root of ['Names', 'Around'] as const) {
        test(`${rowName}, ${partName} part, rendered by ${root}`, async () => {
          const { shown, starts } = await press(part, row, root)
          expect(shown).toEqual(['on one', 'on two'])
          expect(starts).toEqual(['start one', 'start two'])
        })
      }
    }
  }
})
