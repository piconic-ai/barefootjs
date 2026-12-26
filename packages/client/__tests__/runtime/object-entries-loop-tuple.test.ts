/**
 * `Object.entries(o).map(([k, v]) => …)` rows in client rendering: each row
 * item is the `[key, value]` tuple, so the emitted row code must destructure
 * it. Compiles real client JS, mounts it, clicks, and updates the source.
 */

import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const adapter = new TestAdapter()

async function load(source: string, filename: string): Promise<void> {
  const result = compileJSX(source, filename, { adapter })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const runtimePath = join(__dirname, '../../src/runtime/index.ts')
  const dir = mkdtempSync(join(tmpdir(), 'bf-tuple-'))
  const file = join(dir, `${filename}.mjs`)
  writeFileSync(file, clientJs
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${runtimePath}'`)
    .replace(/^import '\/\* @bf-child:\w+ \*\/'\n/gm, ''))
  try {
    await import(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

let seq = 0

/** Mounts a component whose JSX is `body`, over signal `o` = {a:'x', b:'X'}. */
async function mount(body: string): Promise<HTMLElement> {
  const name = `T${seq++}`
  await load(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    import { Row } from './Row'
    const FIXED = { a: 'x', b: 'X' }
    export function ${name}() {
      const [o, setO] = createSignal<Record<string, string>>({ a: 'x', b: 'X' })
      const [s, setS] = createSignal('-')
      const [groups] = createSignal(['g'])
      const [on, setOn] = createSignal(true)
      return (
        <div>
          <button class="set" onClick={() => setO({ b: 'Y', c: 'z' })}>set</button>
          <button class="toggle" onClick={() => setOn(!on())}>toggle</button>
          <p>{s()}</p>
          ${body}
        </div>
      )
    }
  `, `${name}.tsx`)
  const { createComponent } = await import('../../src/runtime/index.ts')
  const el = createComponent(name, {}) as HTMLElement
  document.body.appendChild(el)
  return el
}

const rows = (el: HTMLElement) => [...el.querySelectorAll('li')].map(li => li.textContent)
const click = (el: HTMLElement, sel: string) => (el.querySelector(sel) as HTMLElement).click()
const status = (el: HTMLElement) => el.querySelector('p')!.textContent

const li = `<li key={k} onClick={() => setS(k + v)}>{k}={v}:{s()}</li>`

const shapes: Record<string, string> = {
  'plain element row': `<ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul>`,
  'component row': `<ul>{Object.entries(o()).map(([k, v]) => <Row key={k} k={k} v={v} s={s()} pick={() => setS(k + v)} />)}</ul>`,
  'element row holding a component': `<ul>{Object.entries(o()).map(([k, v]) => <li key={k} onClick={() => setS(k + v)}>{k}={v}:{s()}<Row2 /></li>)}</ul>`,
  'nested in a loop': `<div>{groups().map(g => <ul key={g}>{Object.entries(o()).map(([k, v]) => ${li})}</ul>)}</div>`,
  'nested in a conditional in a loop': `<div>{groups().map(g => <div key={g}>{on() ? <ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul> : null}</div>)}</div>`,
  'inside a conditional': `<div>{on() ? <ul>{Object.entries(o()).map(([k, v]) => ${li})}</ul> : null}</div>`,
}

describe('Object.entries().map(([k, v]) => …) client rows', () => {
  beforeAll(async () => {
    await load(`
      'use client'
      export function Row(props: { k: string; v: string; s: string; pick: () => void }) {
        return <li onClick={() => props.pick()}>{props.k}={props.v}:{props.s}</li>
      }
    `, 'Row.tsx')
  })
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const [label, body] of Object.entries(shapes)) {
    test(label, async () => {
      const el = await mount(body.replace('<Row2 />', ''))
      expect(rows(el)).toEqual(['a=x:-', 'b=X:-'])
      click(el, 'li:nth-of-type(2)')
      expect(status(el)).toBe('bX')
      expect(rows(el)).toEqual(['a=x:bX', 'b=X:bX'])
      click(el, '.set')
      expect(rows(el)).toEqual(['b=Y:bX', 'c=z:bX'])
      click(el, 'li:nth-of-type(2)')
      expect(rows(el)).toEqual(['b=Y:cz', 'c=z:cz'])
    })
  }

  // No key change here: a nested loop with component-root rows does not append
  // new rows whatever its source is.
  test('component row nested in a loop', async () => {
    const el = await mount(`<div>{groups().map(g => <ul key={g}>{Object.entries(o()).map(([k, v]) => <Row key={k} k={k} v={v} s={s()} pick={() => setS(k + v)} />)}</ul>)}</div>`)
    expect(rows(el)).toEqual(['a=x:-', 'b=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['a=x:bX', 'b=X:bX'])
  })

  test('array entries()', async () => {
    const el = await mount(`<ul>{Object.values(o()).entries().map(([k, v]) => <li key={v} onClick={() => setS(k + v)}>{k}={v}:{s()}</li>)}</ul>`)
    expect(rows(el)).toEqual(['0=x:-', '1=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['0=x:1X', '1=X:1X'])
    click(el, '.set')
    expect(rows(el)).toEqual(['0=Y:1X', '1=z:1X'])
  })

  test('static source', async () => {
    const el = await mount(`<ul>{Object.entries(FIXED).map(([k, v]) => ${li})}</ul>`)
    expect(rows(el)).toEqual(['a=x:-', 'b=X:-'])
    click(el, 'li:nth-of-type(2)')
    expect(rows(el)).toEqual(['a=x:bX', 'b=X:bX'])
  })
})
