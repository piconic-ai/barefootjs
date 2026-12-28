/**
 * The `toLocale*` family formats with the running engine's locale data, which a
 * server template does not have. A zero-argument call used to lower as a field
 * read (`{{.Price.ToLocaleString}}`): the build succeeded and the template
 * failed at execution. It refuses at compile time instead.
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
export function C({ price, name, items }: { price: number; name: string; items: { id: string; price: number }[] }) {
  ${body}
}
`
  return compileJSX(source.trimStart(), 'C.tsx', { adapter: new GoTemplateAdapter() })
}

const errorsOf = (body: string) => compile(body).errors.filter(e => e.severity === 'error')

describe('toLocale* calls refuse instead of lowering as a field read', () => {
  const shapes: Record<string, string> = {
    text: 'return <div>{price.toLocaleString()}</div>',
    attribute: 'return <div title={price.toLocaleString()}>x</div>',
    'template literal': 'return <div>{`n: ${price.toLocaleString()}`}</div>',
    'loop row': 'return <ul>{items.map(i => <li key={i.id}>{i.price.toLocaleString()}</li>)}</ul>',
    condition: "return <div>{price.toLocaleString() === '0' ? <b>a</b> : <i>b</i>}</div>",
    'local const': 'const t = price.toLocaleString()\n  return <div>{t}</div>',
    'style object': 'return <div style={{ width: price.toLocaleString() }}>x</div>',
    'filter predicate': "return <ul>{items.filter(i => i.price.toLocaleString() !== '0').map(i => <li key={i.id}>{i.id}</li>)}</ul>",
    toLocaleDateString: 'return <div>{name.toLocaleDateString()}</div>',
    toLocaleTimeString: 'return <div>{name.toLocaleTimeString()}</div>',
    toLocaleUpperCase: 'return <div>{name.toLocaleUpperCase()}</div>',
    toLocaleLowerCase: 'return <div>{name.toLocaleLowerCase()}</div>',
  }

  for (const [shape, body] of Object.entries(shapes)) {
    test(shape, () => {
      // A condition reports BF102, the Go adapter's code for any condition it refuses.
      expect(errorsOf(body).map(e => e.code)).toContain(shape === 'condition' ? 'BF102' : 'BF101')
    })
  }

  test('names the workarounds', () => {
    const [error] = errorsOf('return <div>{price.toLocaleString()}</div>')
    expect(error.suggestion?.message).toContain('toLocaleString()')
    expect(error.suggestion?.message).toContain('pass it in as a prop')
    expect(error.suggestion?.message).toContain('/* @client */')
  })

  test('/* @client */ still compiles', () => {
    expect(errorsOf('return <div>{/* @client */ price.toLocaleString()}</div>')).toEqual([])
  })

  test('an event handler still compiles', () => {
    expect(errorsOf('return <button onClick={() => console.log(price.toLocaleString())}>x</button>')).toEqual([])
  })
})

const localeNumberPlugin: LoweringPlugin = {
  name: 'test-locale-number',
  prepare: () => callee =>
    callee.kind === 'member' && callee.property === 'toLocaleString'
      ? { kind: 'helper-call', helper: 'format_number', args: [callee.object] }
      : null,
}

describe('a lowering plugin that claims a toLocaleString call', () => {
  afterEach(() => {
    __resetLoweringPluginsForTest(getLoweringPlugins().filter(p => p !== localeNumberPlugin))
  })

  test('still lowers it when nested in another expression', () => {
    registerLoweringPlugin(localeNumberPlugin)
    const result = compile("return <div>{'n: ' + price.toLocaleString()}</div>")
    expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
    expect(result.files.find(f => f.type === 'markedTemplate')?.content).toContain('bf_format_number .Price')
  })
})
