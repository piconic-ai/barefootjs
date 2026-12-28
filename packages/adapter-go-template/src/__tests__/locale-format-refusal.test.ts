/**
 * The `toLocale*` family formats with the running engine's locale data, which a
 * server template does not have. A zero-argument call used to lower as a field
 * read (`{{.Price.ToLocaleString}}`): the build succeeded and the template
 * failed at execution. It refuses at compile time instead, unless a lowering
 * plugin claims it. A call with arguments, the catalogued
 * `Date#toLocaleDateString(locale, options)` included, is not this gate's.
 */
import { describe, test, expect, afterEach } from 'bun:test'
import {
  compileJSX,
  registerLoweringPlugin,
  getLoweringPlugins,
  __resetLoweringPluginsForTest,
  type LoweringPlugin,
} from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function compile(body: string) {
  const source = `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function C({ price, name, at, items }: { price: number; name: string; at: Date; items: { id: string; price: number }[] }) {
  ${body}
}
`
  return compileJSX(source.trimStart(), 'C.tsx', { adapter: new GoTemplateAdapter() })
}

const errorsOf = (body: string) => compile(body).errors.filter(e => e.severity === 'error')
const codesOf = (body: string) => errorsOf(body).map(e => e.code)
const templateOf = (body: string) => compile(body).files.find(f => f.type === 'markedTemplate')?.content ?? ''

const row = (test: string) =>
  `return <ul>{items.filter(i => ${test}).map(i => <li key={i.id}>{i.id}</li>)}</ul>`

describe('zero-argument toLocale* calls refuse instead of lowering as a field read', () => {
  const shapes: Record<string, string> = {
    text: 'return <div>{price.toLocaleString()}</div>',
    attribute: 'return <div title={price.toLocaleString()}>x</div>',
    'template literal': 'return <div>{`n: ${price.toLocaleString()}`}</div>',
    'loop row': 'return <ul>{items.map(i => <li key={i.id}>{i.price.toLocaleString()}</li>)}</ul>',
    condition: "return <div>{price.toLocaleString() === '0' ? <b>a</b> : <i>b</i>}</div>",
    'local const': 'const t = price.toLocaleString()\n  return <div>{t}</div>',
    'style object': 'return <div style={{ width: price.toLocaleString() }}>x</div>',
    memo: 'const t = createMemo(() => price.toLocaleString())\n  return <div>{t()}</div>',
    signal: 'const [t] = createSignal(price.toLocaleString())\n  return <div>{t()}</div>',
    'map preamble': 'return <ul>{items.map(i => { const t = i.price.toLocaleString()\n return <li key={i.id}>{t}</li> })}</ul>',
    'filter predicate': row("i.price.toLocaleString() !== '0'"),
    'block filter predicate': row("{ return i.price.toLocaleString() !== '0' }"),
    'some predicate': "return <div>{items.some(i => i.price.toLocaleString() !== '0') ? <b>a</b> : <i>b</i>}</div>",
    'every predicate': "return <div>{String(items.every(i => i.price.toLocaleString() !== '0'))}</div>",
    'find predicate': "return <div>{items.find(i => i.price.toLocaleString() !== '0')?.id}</div>",
    'className template literal': 'return <div className={`c-${price.toLocaleString()}`}>x</div>',
    'early return': "if (price.toLocaleString() === '') return <b>a</b>\n  return <i>b</i>",
    toLocaleDateString: 'return <div>{name.toLocaleDateString()}</div>',
    toLocaleTimeString: 'return <div>{name.toLocaleTimeString()}</div>',
    toLocaleUpperCase: 'return <div>{name.toLocaleUpperCase()}</div>',
    toLocaleLowerCase: 'return <div>{name.toLocaleLowerCase()}</div>',
  }

  for (const [shape, body] of Object.entries(shapes)) {
    test(shape, () => {
      expect(codesOf(body)).toContain('BF101')
    })
  }

  test('names the workarounds', () => {
    const [error] = errorsOf('return <div>{price.toLocaleString()}</div>')
    expect(error.message).toContain('toLocaleString()')
    expect(error.suggestion?.message).toContain('pass it in as a prop')
    expect(error.suggestion?.message).toContain('/* @client */')
  })

  test('/* @client */ still compiles', () => {
    expect(codesOf('return <div>{/* @client */ price.toLocaleString()}</div>')).toEqual([])
  })

  test('an event handler still compiles', () => {
    expect(codesOf('return <button onClick={() => console.log(price.toLocaleString())}>x</button>')).toEqual([])
  })
})

const DATE = "at.toLocaleDateString('en-US', { timeZone: 'UTC' })"

describe('the catalogued toLocaleDateString is left as it was', () => {
  // `expected` is what each shape reported before this refusal existed. The Go
  // adapter refuses several of them for its own reasons; none may report this one.
  const shapes: Record<string, [body: string, expected: string[]]> = {
    text: [`return <div>{${DATE}}</div>`, []],
    attribute: [`return <div title={${DATE}}>x</div>`, []],
    memo: [`const d = createMemo(() => ${DATE})\n  return <div>{d()}</div>`, ['BF101']],
    'memo concat': [`const d = createMemo(() => 'on ' + ${DATE})\n  return <div>{d()}</div>`, ['BF101']],
    signal: [`const [d] = createSignal(${DATE})\n  return <div>{d()}</div>`, ['BF101']],
    'signal concat': [`const [d] = createSignal('on ' + ${DATE})\n  return <div>{d()}</div>`, ['BF101']],
    'map preamble': [`return <ul>{items.map(i => { const d = ${DATE}\n return <li key={i.id}>{d}</li> })}</ul>`, ['BF021']],
    'filter predicate': [row(`${DATE} !== i.id`), ['BF021', 'BF101']],
  }

  for (const [shape, [body, expected]] of Object.entries(shapes)) {
    test(shape, () => {
      expect([...new Set(codesOf(body))].sort()).toEqual(expected)
      expect(errorsOf(body).filter(e => e.message.includes("engine's locale data"))).toEqual([])
    })
  }
})

// A userland-style plugin claiming the zero-argument call.
const localeNumberPlugin: LoweringPlugin = {
  name: 'test-locale-number',
  prepare: () => (callee, args) =>
    args.length === 0 && callee.kind === 'member' && callee.property === 'toLocaleString'
      ? { kind: 'helper-call', helper: 'format_number', args: [callee.object] }
      : null,
}

describe('a toLocaleString call a lowering plugin claims still lowers', () => {
  afterEach(() => {
    __resetLoweringPluginsForTest(getLoweringPlugins().filter(p => p !== localeNumberPlugin))
  })

  const shapes: Record<string, string> = {
    text: 'return <div>{price.toLocaleString()}</div>',
    nested: "return <div>{'n: ' + price.toLocaleString()}</div>",
    memo: 'const t = createMemo(() => price.toLocaleString())\n  return <div>{t()}</div>',
    signal: 'const [t] = createSignal(price.toLocaleString())\n  return <div>{t()}</div>',
    'map preamble': 'return <ul>{items.map(i => { const t = i.price.toLocaleString()\n return <li key={i.id}>{t}</li> })}</ul>',
    'filter predicate': row("i.price.toLocaleString() !== '0'"),
    'block filter predicate': row("{ return i.price.toLocaleString() !== '0' }"),
  }

  // Without the plugin, each shape's outcome is the refusal above; with it, no
  // shape may report that refusal.
  for (const [shape, body] of Object.entries(shapes)) {
    test(shape, () => {
      registerLoweringPlugin(localeNumberPlugin)
      const refusals = errorsOf(body).filter(e => e.message.includes("engine's locale data"))
      expect(refusals).toEqual([])
    })
  }

  test('renders through the plugin helper', () => {
    registerLoweringPlugin(localeNumberPlugin)
    expect(templateOf("return <div>{'n: ' + price.toLocaleString()}</div>")).toContain('bf_format_number .Price')
  })
})
