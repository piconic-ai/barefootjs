/**
 * The parent's write of a child's `value` / `checked` prop onto the child's
 * root does not re-run for another prop. It used to, which put the value back
 * over what the reader had typed or ticked (#4372).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})
beforeEach(() => {
  document.body.innerHTML = ''
})

/** Compile `source`, mount its `name` component and return the root. */
async function mount(source: string, name: string, props: Record<string, unknown> = {}) {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-child-mirror-')), `${name}.mjs`)
  writeFileSync(file, clientJs)
  await import(file)
  const { createComponent } = await import('../../src/runtime')
  const root = createComponent(name, props) as HTMLElement
  document.body.appendChild(root)
  const inputs = Array.from(root.querySelectorAll('input'))
  const click = (id: string) => (root.querySelector(`#${id}`) as HTMLButtonElement).click()
  return { root, inputs, click }
}

const FIELD = `function Field({ className = '', ...props }: Record<string, unknown>) {
  return <input className={className} {...props} />
}`

describe('a value or checked passed to a child, compiled', () => {
  test('an unrelated change keeps what was typed and unticked', async () => {
    const { inputs, click } = await mount(`'use client'
import { createSignal } from '@barefootjs/client'

${FIELD}

export function MirrorForm({ initial }: { initial: string }) {
  const [busy, setBusy] = createSignal(false)
  const [text] = createSignal('first')
  const [on] = createSignal(true)
  return (
    <div>
      <button id="busy" type="button" onClick={() => setBusy(!busy())}>busy</button>
      <Field value={initial} disabled={busy()} />
      <Field value={text()} disabled={busy()} />
      <Field type="checkbox" checked={on()} disabled={busy()} />
    </div>
  )
}`, 'MirrorForm', { initial: 'first' })
    const [fromProp, fromSignal, box] = inputs
    fromProp!.value = 'typed'
    fromSignal!.value = 'typed'
    box!.checked = false

    click('busy')

    expect(inputs.map(input => input.disabled)).toEqual([true, true, true])
    expect(fromProp!.value).toBe('typed')
    expect(fromSignal!.value).toBe('typed')
    expect(box!.checked).toBe(false)
  })

  test('a changed value or checked is still written over what the reader did', async () => {
    const { inputs, click } = await mount(`'use client'
import { createSignal } from '@barefootjs/client'

${FIELD}

export function ChangingForm() {
  const [text, setText] = createSignal('first')
  const [on, setOn] = createSignal(true)
  return (
    <div>
      <button id="text" type="button" onClick={() => setText('second')}>text</button>
      <button id="on" type="button" onClick={() => setOn(!on())}>on</button>
      <Field value={text()} />
      <Field type="checkbox" checked={on()} />
    </div>
  )
}`, 'ChangingForm')
    const [field, box] = inputs
    field!.value = 'typed'

    click('text')
    click('on')
    expect(field!.value).toBe('second')
    expect(box!.checked).toBe(false)

    click('on')
    expect(box!.checked).toBe(true)
  })

  test('a derived value that comes out the same still replaces what was typed', async () => {
    // The child keeps \`value\` on its own element, which skips an unchanged
    // value, so only the parent's write can apply the filter.
    const { inputs } = await mount(`'use client'
import { createSignal } from '@barefootjs/client'

function Digits(props: { value: string; onType: (v: string) => void }) {
  return <input value={props.value} onInput={e => props.onType((e.target as HTMLInputElement).value)} />
}

export function DerivedForm() {
  const [raw, setRaw] = createSignal('12')
  return <div><Digits value={raw().replace('a', '')} onType={setRaw} /></div>
}`, 'DerivedForm')
    const [field] = inputs
    field!.value = '12a'

    field!.dispatchEvent(new window.Event('input', { bubbles: true }))

    expect(field!.value).toBe('12')
  })

  test('a `<select>` root is still written when another prop changes', async () => {
    const { click, root } = await mount(`'use client'
import { createSignal } from '@barefootjs/client'

function Choice(props: { value: string; disabled: boolean }) {
  return <select disabled={props.disabled}><option value="a">a</option><option value="b">b</option></select>
}

export function SelectForm() {
  const [busy, setBusy] = createSignal(false)
  const [choice] = createSignal('b')
  return (
    <div>
      <button id="busy" type="button" onClick={() => setBusy(!busy())}>busy</button>
      <Choice value={choice()} disabled={busy()} />
    </div>
  )
}`, 'SelectForm')
    const select = root.querySelector('select')!
    select.value = 'a'

    click('busy')

    expect(select.value).toBe('b')
  })
})
