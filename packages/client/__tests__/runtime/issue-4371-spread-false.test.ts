/**
 * #4371: `false` that arrives through a spread ends up as one written on the
 * element does, and as the reference serves it: `"false"`, except on a
 * boolean attribute, where it means absent. All three spread paths answer the
 * same: a rest object, a live `{...expr}`, and the template string.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { createSignal, createRoot } from '@barefootjs/client/reactive'
import { applyRestAttrs } from '../../src/runtime/apply-rest-attrs'
import { spreadAttrs } from '../../src/runtime/spread-attrs'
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

const WRITTEN_AS_TEXT = [
  'aria-expanded',
  'aria-pressed',
  'spellcheck',
  'spellCheck',
  'draggable',
  'contentEditable',
  'data-open',
  'title',
]
// `inert` and `download` are boolean to the reference but not to `classifyDOMProp`.
const OMITTED = ['disabled', 'hidden', 'readOnly', 'autoPlay', 'inert', 'download', 'checked']

const domName = (key: string) => key.toLowerCase()

type Path = (bag: () => Record<string, unknown>) => Element

const paths: Record<string, Path> = {
  'rest object': bag => {
    const el = document.createElement('div')
    const source: Record<string, unknown> = {}
    for (const key of Object.keys(bag())) {
      Object.defineProperty(source, key, { enumerable: true, get: () => bag()[key] })
    }
    applyRestAttrs(el, source, [])
    return el
  },
  'live spread': bag => {
    const el = document.createElement('div')
    applyRestAttrs(el, bag, [])
    return el
  },
  'template string': bag => {
    const host = document.createElement('div')
    host.innerHTML = `<div ${spreadAttrs(bag())}></div>`
    return host.firstElementChild!
  },
}

describe.each(Object.entries(paths))('false through a spread: %s', (_name, apply) => {
  test.each(WRITTEN_AS_TEXT)('%s={false} is written as "false"', key => {
    createRoot(() => {
      expect(apply(() => ({ [key]: false })).getAttribute(domName(key))).toBe('false')
    })
  })

  test.each(OMITTED)('%s={false} is left off', key => {
    createRoot(() => {
      expect(apply(() => ({ [key]: false })).hasAttribute(domName(key))).toBe(false)
    })
  })

  test.each([null, undefined])('%p is left off', value => {
    createRoot(() => {
      expect(apply(() => ({ 'aria-expanded': value })).hasAttribute('aria-expanded')).toBe(false)
    })
  })

  test('style={false} is left off', () => {
    createRoot(() => {
      expect(apply(() => ({ style: false })).hasAttribute('style')).toBe(false)
    })
  })
})

describe.each(['rest object', 'live spread'])('a value toggling to false: %s', name => {
  test('true -> false -> undefined', () => {
    createRoot(() => {
      const [open, setOpen] = createSignal<boolean | undefined>(true)
      const el = paths[name](() => ({ 'aria-expanded': open() }))
      expect(el.getAttribute('aria-expanded')).toBe('true')
      setOpen(false)
      expect(el.getAttribute('aria-expanded')).toBe('false')
      setOpen(undefined)
      expect(el.hasAttribute('aria-expanded')).toBe(false)
    })
  })
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

async function mount(name: string, source: string): Promise<HTMLElement> {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${runtimePath}'`)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-4371-')), `${name}.mjs`)
  writeFileSync(file, clientJs)
  await import(file)
  const { createComponent } = await import(runtimePath)
  const root = createComponent(name, {}) as HTMLElement
  document.body.appendChild(root)
  return root
}

describe('compiled components', () => {
  test('a button spreading its props keeps aria-expanded="false" through a toggle', async () => {
    const root = await mount('Menu4371', `'use client'
import { createSignal } from '@barefootjs/client'

function Press({ className = '', ...props }: any) {
  return <button type="button" className={className} {...props} />
}

export function Menu4371() {
  const [open, setOpen] = createSignal(false)
  return <div><Press aria-expanded={open()} spellcheck={false} onClick={() => setOpen(!open())}>menu</Press></div>
}
`)
    const button = root.querySelector('button')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('spellcheck')).toBe('false')
    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  // The template string merges the element's own attributes with the bag, and
  // must keep the `|| undefined` of the element's own: the server omits it.
  test('`x || undefined` beside a spread stays off while x is falsy', async () => {
    const root = await mount('Presence4371', `'use client'
import { createSignal } from '@barefootjs/client'

export function Presence4371() {
  // Consts: no effect writes these, so the template string is what shows.
  const bad = false
  const count = 0
  const bag = Object.assign({}, { id: 'x' })
  return <div {...bag} aria-invalid={bad || undefined} data-count={count || undefined} />
}
`)
    expect(root.getAttribute('id')).toBe('x')
    expect(root.hasAttribute('aria-invalid')).toBe(false)
    expect(root.hasAttribute('data-count')).toBe(false)
  })
})
