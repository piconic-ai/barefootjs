/**
 * #4209: assigning `src` / `srcdoc` / `data`, even the value the element
 * already holds, loads the resource again (a second iframe navigation, a
 * restarted `<video>`). The SSR markup and a branch template already carry
 * the attribute, so the effect's first run must not set it a second time.
 */
import { describe, test, expect, beforeAll, afterEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { applyRestAttrs } from '../../src/runtime/apply-rest-attrs'
import { createSignal } from '../../src/reactive'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')
const writes: string[] = []
let restore = () => {}

afterEach(() => {
  restore()
  writes.length = 0
  document.body.innerHTML = ''
})

/** Server-render `source`, hydrate it, and record every later `src`-like write. */
async function hydrateRecording(name: string, source: string, props: Record<string, unknown> = {}): Promise<void> {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${runtimePath}'`)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-4209-')), `${name}.mjs`)
  writeFileSync(file, clientJs)
  await import(file)

  document.body.innerHTML = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source,
    props: { __instanceId: `${name}_test`, ...props },
  })

  const original = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (this: Element, attr: string, value: string) {
    if (attr === 'src' || attr === 'srcdoc' || attr === 'data') writes.push(`${attr}=${value}`)
    original.call(this, attr, value)
  }
  restore = () => { Element.prototype.setAttribute = original }

  const { rehydrateAll, flushHydration } = await import(runtimePath)
  rehydrateAll()
  flushHydration()
}

const click = () => (document.querySelector('button') as HTMLButtonElement).click()

describe('#4209: a bound src-like attribute is not set to the value it already holds', () => {
  test('hydration, a changed value, and a conditional branch insert', async () => {
    await hydrateRecording('Frames', `
'use client'
import { createSignal } from '@barefootjs/client'
export function Frames() {
  const [url, setUrl] = createSignal('/a')
  const [open, setOpen] = createSignal(false)
  return (
    <div>
      <button onClick={() => setOpen(!open())}>open</button>
      <b onClick={() => setUrl('/b')}>next</b>
      <iframe src={url()} />
      <iframe srcdoc={url()} />
      <object data={url()} />
      {open() && <iframe class="branch" src={url()} />}
    </div>
  )
}
`)
    expect(writes).toEqual([])

    click()
    expect(document.querySelector('.branch')!.getAttribute('src')).toBe('/a')
    expect(writes).toEqual([])

    ;(document.querySelector('b') as HTMLElement).click()
    expect(writes.sort()).toEqual(['data=/b', 'src=/b', 'src=/b', 'srcdoc=/b'])
  })

  test('a rest spread, on its first run and on a rerun for another key', () => {
    const [title, setTitle] = createSignal('t')
    document.body.innerHTML = '<iframe src="/a"></iframe>'
    const iframe = document.querySelector('iframe')!
    const original = iframe.setAttribute
    iframe.setAttribute = (attr: string, value: string) => {
      if (attr === 'src') writes.push(`${attr}=${value}`)
      original.call(iframe, attr, value)
    }

    applyRestAttrs(iframe, { src: '/a', get title() { return title() } }, [])
    setTitle('u')

    expect(iframe.getAttribute('title')).toBe('u')
    expect(writes).toEqual([])
  })

  test('an element that may be waiting for the load is written as before', async () => {
    await hydrateRecording('Listening', `
'use client'
import { createSignal } from '@barefootjs/client'
export function Listening() {
  const [url] = createSignal('/a')
  const done = () => {}
  return (
    <div>
      <img src={url()} />
      <img src={url()} onError={done} />
      <iframe src={url()} onLoad={done} />
      <iframe src={url()} ref={done} />
    </div>
  )
}
`)
    expect(writes).toEqual(['src=/a', 'src=/a', 'src=/a', 'src=/a'])
  })

  test('a rest spread on an element that may be waiting is written as before', () => {
    const written = (tag: string, bag: Record<string, unknown>, exclude: string[] = []) => {
      const el = document.createElement(tag)
      el.setAttribute('src', '/a')
      let count = 0
      const original = el.setAttribute
      el.setAttribute = (attr: string, value: string) => {
        if (attr === 'src') count++
        original.call(el, attr, value)
      }
      applyRestAttrs(el, { src: '/a', ...bag }, exclude)
      return count
    }

    expect(written('iframe', {})).toBe(0)
    expect(written('img', {})).toBe(1)
    expect(written('video', {})).toBe(1)
    expect(written('iframe', { onLoad: () => {} })).toBe(1)
    expect(written('object', { onError: () => {} })).toBe(1)
    expect(written('iframe', {}, ['onLoad'])).toBe(1)
    expect(written('iframe', { ref: () => {} })).toBe(1)
  })

  test('an explicit handler beside a props spread is written as before', async () => {
    await hydrateRecording('SpreadListening', `
'use client'
export function SpreadListening(props: any) {
  const done = () => {}
  return (
    <div>
      <iframe {...props} onLoad={done} />
      <iframe {...props} ref={done} />
      <object {...props} />
    </div>
  )
}
`, { src: '/a' })
    expect(writes).toEqual(['src=/a', 'src=/a'])
  })
})
