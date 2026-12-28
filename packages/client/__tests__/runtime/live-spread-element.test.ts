/**
 * A spread of the author's own expression onto an intrinsic element
 * (`<iframe {...s()} />`) follows its signals and props: the template renders
 * the bag once, and an effect keeps the element's attributes in step.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})
beforeEach(() => {
  document.body.innerHTML = ''
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

async function mount(name: string, source: string): Promise<HTMLElement> {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${runtimePath}'`)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-live-spread-')), `${name}.mjs`)
  writeFileSync(file, clientJs)
  await import(file)
  const { createComponent } = await import(runtimePath)
  const root = createComponent(name, {}) as HTMLElement
  document.body.appendChild(root)
  return root
}

describe('live spread on an intrinsic element', () => {
  test('a signal bag updates, adds and removes attributes; explicit ones win', async () => {
    const root = await mount('LiveSpread', `'use client'
import { createSignal } from '@barefootjs/client'
export function LiveSpread() {
  const [s, setS] = createSignal<Record<string, unknown>>({ title: 'a', 'data-gone': '1', id: 'from-bag', hidden: true })
  return (
    <div>
      <iframe {...s()} data-fixed="yes" id="fixed" />
      <button onClick={() => setS({ title: 'b', 'data-new': '2', id: 'other', 'data-fixed': 'no', className: 'c' })}>x</button>
    </div>
  )
}`)
    const el = root.querySelector('iframe')!
    expect(el.getAttribute('title')).toBe('a')
    expect(el.getAttribute('id')).toBe('fixed')
    expect(el.hasAttribute('hidden')).toBe(true)
    root.querySelector('button')!.click()
    expect(el.getAttribute('title')).toBe('b')
    expect(el.getAttribute('data-new')).toBe('2')
    expect(el.getAttribute('class')).toBe('c')
    expect(el.hasAttribute('data-gone')).toBe(false)
    expect(el.hasAttribute('hidden')).toBe(false)
    expect(el.getAttribute('id')).toBe('fixed')
    expect(el.getAttribute('data-fixed')).toBe('yes')
  })

  test('a const object reading a signal, on the root element', async () => {
    const root = await mount('LiveSpreadConst', `'use client'
import { createSignal } from '@barefootjs/client'
export function LiveSpreadConst() {
  const [n, setN] = createSignal(1)
  const attrs = { 'data-n': n(), value: n() }
  return <input {...attrs} onClick={() => setN(2)} />
}`)
    const input = root as HTMLInputElement
    expect(input.getAttribute('data-n')).toBe('1')
    input.click()
    expect(input.getAttribute('data-n')).toBe('2')
    expect(input.value).toBe('2')
  })
})
