/**
 * A list passed as `children` to another component finds its container when
 * that component is the whole of the caller's output: the component's slot is
 * then the caller's own scope, which no `$c` ref declares, while the list
 * still addresses its container by that slot.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { flushHydration } from '@barefootjs/client/runtime'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileFixtureJSX } from '../harness-program'

const registerDom = typeof document === 'undefined'
let dir: string

beforeAll(async () => {
  if (registerDom) GlobalRegistrator.register()
  dir = await mkdtemp(join(import.meta.dir, '.children-list-'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
  if (registerDom) await GlobalRegistrator.unregister()
})

// `Box`, `Part` and `names` are suffixed per case so each has its own registry entry.
const lists: [name: string, list: string, shown: string[]][] = [
  ['constant list, component in an element row', '{names.map(n => <li key={n}><Part label={n} /></li>)}', ['on one', 'on two']],
  ['constant list, component rows', '{names.map(n => <Part key={n} label={n} />)}', ['on one', 'on two']],
  ['constant list after a sibling element', '<li>x</li>{names.map(n => <li key={n}><Part label={n} /></li>)}', ['on one', 'on two']],
  ['signal list', '{items().map(n => <li key={n}><Part label={n} /></li>)}', ['on one', 'on two']],
  ['constant list, element rows', '{names.map(n => <li key={n}><button onClick={() => console.log(\'click \' + n)}>{n}</button></li>)}', ['one', 'two']],
]

const roots: [name: string, jsx: (box: string) => string][] = [
  ['as the root', box => box],
  ['under an element', box => `<div>${box}</div>`],
]

let seq = 0

/** Serve the component with Hono, hydrate it, press every button once, and read them back. */
async function press(list: string, root: (box: string) => string) {
  const id = seq++
  const source = `
'use client'
import { createSignal } from '@barefootjs/client'

const names = ['one', 'two']

function Part${id}(props: { label: string }) {
  const [on, setOn] = createSignal(false)
  console.log('start ' + props.label)
  return <button type="button" onClick={() => setOn(!on())}>{on() ? 'on' : 'off'} {props.label}</button>
}

function Box${id}(props: { children?: any }) {
  const [x] = createSignal(0)
  return <ul data-x={x()}>{props.children}</ul>
}

export function Names${id}() {
  const [items] = createSignal(names)
  return ${root(`<Box${id}>${list.replaceAll('<Part', `<Part${id}`)}</Box${id}>`)}
}
`
  const componentName = `Names${id}`
  const html = await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName, props: { __instanceId: `${componentName}_x` } })
  const result = compileFixtureJSX(source, `root${id}.tsx`, { adapter: new HonoAdapter() })
  expect(result.errors.filter(error => error.severity === 'error')).toEqual([])
  const path = join(dir, `root${id}.mjs`)
  const code = result.files.find(file => file.type === 'clientJs')!.content
    .replace(/^import '\/\* @bf-child:.*$/gm, '')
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
    return {
      shown: [...host.querySelectorAll('button')].map(el => el.textContent),
      starts: logged.filter(line => line.startsWith('start ')),
      clicks: logged.filter(line => line.startsWith('click ')),
    }
  } finally {
    log.mockRestore()
    host.remove()
  }
}

describe('a list passed as children to a component hydrates', () => {
  for (const [listName, list, expected] of lists) {
    for (const [rootName, root] of roots) {
      test(`${listName}, component ${rootName}`, async () => {
        const { shown, starts, clicks } = await press(list, root)
        expect(shown).toEqual(expected)
        const isPart = list.includes('<Part')
        expect(starts).toEqual(isPart ? ['start one', 'start two'] : [])
        expect(clicks).toEqual(isPart ? [] : ['click one', 'click two'])
      })
    }
  }
})
