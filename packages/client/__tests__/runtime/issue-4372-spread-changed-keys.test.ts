/**
 * A change to one attribute of a spread does not write an unchanged `value` or
 * `checked` again, which reset what the reader had typed or ticked in a field
 * nothing controls (#4372).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { createSignal } from '../../src/reactive'
import { applyRestAttrs } from '../../src/runtime/apply-rest-attrs'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})
beforeEach(() => {
  document.body.innerHTML = ''
})

/**
 * An `<input>` with attributes spread onto it: as a rest object whose getters
 * each read their own signal, as compiled props do, or as a live `{...expr}`.
 */
const paths = {
  'rest object': (el: Element, initial: Record<string, unknown>) => {
    const source: Record<string, unknown> = {}
    const setters = new Map<string, (value: unknown) => void>()
    for (const key of Object.keys(initial)) {
      const [read, write] = createSignal(initial[key])
      setters.set(key, value => write(() => value))
      Object.defineProperty(source, key, { enumerable: true, get: read })
    }
    applyRestAttrs(el, source, [])
    return (patch: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(patch)) setters.get(key)!(value)
    }
  },
  'live expression': (el: Element, initial: Record<string, unknown>) => {
    const [bag, setBag] = createSignal(initial)
    applyRestAttrs(el, () => bag(), [])
    return (patch: Record<string, unknown>) => setBag({ ...bag(), ...patch })
  },
}

function spread(path: keyof typeof paths, initial: Record<string, unknown>) {
  const el = document.createElement('input')
  document.body.appendChild(el)
  return { el, set: paths[path](el, initial) }
}

describe.each(Object.keys(paths) as Array<keyof typeof paths>)('%s spread', path => {
  test('an unrelated change keeps what was typed and unticked', () => {
    const field = spread(path, { value: 'first', disabled: false })
    const box = spread(path, { type: 'checkbox', checked: true, disabled: false })
    field.el.value = 'typed'
    box.el.checked = false

    field.set({ disabled: true })
    box.set({ disabled: true })

    expect(field.el.disabled).toBe(true)
    expect(box.el.disabled).toBe(true)
    expect(field.el.value).toBe('typed')
    expect(box.el.checked).toBe(false)
  })

  test('a changed value or checked is still written over what the reader did', () => {
    const field = spread(path, { value: 'first' })
    const box = spread(path, { type: 'checkbox', checked: true })
    field.el.value = 'typed'

    field.set({ value: 'second' })
    box.set({ checked: false })
    expect(field.el.value).toBe('second')
    expect(box.el.checked).toBe(false)

    box.set({ checked: true })
    expect(box.el.checked).toBe(true)
  })
})

describe('a rest object writes `value` and `checked` again when their own source changes', () => {
  test('a derived value that comes out the same still replaces what was typed', () => {
    const [raw, setRaw] = createSignal('12')
    const el = document.createElement('input')
    applyRestAttrs(el, { get value() { return raw().replace(/\D/g, '') } }, [])
    el.value = '12a'
    setRaw('12a')
    expect(el.value).toBe('12')
  })
})

describe('a rest object writes every other key on every change', () => {
  test('a `<select>` takes its value once the options exist', () => {
    const [disabled, setDisabled] = createSignal(false)
    const el = document.createElement('select')
    applyRestAttrs(el, { value: 'b', get disabled() { return disabled() } }, [])
    for (const value of ['a', 'b']) el.appendChild(Object.assign(document.createElement('option'), { value }))
    setDisabled(true)
    expect(el.value).toBe('b')
  })

  test('a `style` or `innerHTML` object with getters stays followed', () => {
    const [disabled, setDisabled] = createSignal(false)
    const [text, setText] = createSignal('red')
    const style = { get color() { return text() } }
    const html = { get __html() { return text() } }
    const el = document.createElement('div')
    applyRestAttrs(el, { style, dangerouslySetInnerHTML: html, get title() { return String(disabled()) } }, [])
    setDisabled(true)
    setText('blue')
    expect(el.getAttribute('style')).toContain('blue')
    expect(el.innerHTML).toBe('blue')
  })
})

describe('a rest object with a range `type`', () => {
  test.each([
    ['value first', { value: '12', type: 'range' }],
    ['type first', { type: 'range', value: '12' }],
  ])('%s: the value is applied', (_name, source) => {
    const el = document.createElement('input')
    applyRestAttrs(el, { ...source }, [])
    expect(el.value).toBe('12')
  })
})

describe('a component that spreads its props, compiled', () => {
  test('a changed `disabled` leaves the field and the box alone', async () => {
    const result = compileJSX(`'use client'
import { createSignal } from '@barefootjs/client'

function Field({ className = '', ...props }: Record<string, unknown>) {
  return <input className={className} {...props} />
}

export function SpreadForm() {
  const [busy, setBusy] = createSignal(false)
  return (
    <div>
      <button type="button" onClick={() => setBusy(!busy())}>busy</button>
      <Field value="first" disabled={busy()} />
      <Field type="checkbox" checked disabled={busy()} />
    </div>
  )
}`, 'SpreadForm.tsx', { adapter: new TestAdapter() })
    expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
    const clientJs = useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content)
    const file = join(mkdtempSync(join(tmpdir(), 'bf-spread-keys-')), 'SpreadForm.mjs')
    writeFileSync(file, clientJs)
    await import(file)
    const { createComponent } = await import('../../src/runtime')
    const root = createComponent('SpreadForm', {}) as HTMLElement
    document.body.appendChild(root)
    const [field, box] = Array.from(root.querySelectorAll('input'))
    field!.value = 'typed'
    box!.checked = false

    root.querySelector('button')!.click()

    expect(field!.disabled).toBe(true)
    expect(box!.disabled).toBe(true)
    expect(field!.value).toBe('typed')
    expect(box!.checked).toBe(false)
  })
})
