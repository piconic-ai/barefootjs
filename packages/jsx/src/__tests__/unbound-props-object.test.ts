/**
 * A seed whose value is the props object (`createMemo(() => ({ ...props }))`)
 * has no server value on a stash template. It is refused where the render
 * reads a member of it and `/* @client *\/` can defer that read, and nowhere
 * else.
 */
import { describe, expect, test } from 'bun:test'
import { BladeAdapter } from '../../../adapter-blade/src/adapter'
import { ErbAdapter } from '../../../adapter-erb/src/adapter'
import { GoTemplateAdapter } from '../../../adapter-go-template/src/adapter'
import type { TemplateAdapter } from '../adapters/interface'
import { compileJSX } from '../compiler'

function compile(body: string, jsx: string, adapter: TemplateAdapter = new ErbAdapter()) {
  const source = `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
function Child(p: { label?: string }) { return <i>{p.label}</i> }
export function Demo(props: { title?: string }) {
  ${body}
  return ${jsx}
}`
  return compileJSX(source, 'Demo.tsx', { adapter })
}

const errorsOf = (body: string, jsx: string, adapter?: TemplateAdapter) =>
  compile(body, jsx, adapter).errors.filter(error => error.severity === 'error')

const copy = 'const m = createMemo(() => ({ ...props }))'

describe('a member read of a seed holding the props object', () => {
  for (const [name, adapter] of [['ERB', () => new ErbAdapter()], ['Blade', () => new BladeAdapter()]] as const) {
    test(`${name} refuses it at the declaration, with the client-directive escape`, () => {
      expect(errorsOf(copy, '<p>{m().title}</p>', adapter())).toMatchObject([{
        code: 'BF101',
        message: expect.stringContaining("Memo 'm' holds the props object 'props'"),
        loc: { file: 'Demo.tsx', start: { line: 5 } },
        suggestion: { escape: [{ kind: 'client-directive' }] },
      }])
    })
  }

  test.each([
    ['a bare memo', 'const m = createMemo(() => props)', '<p>{m().title}</p>'],
    ['a signal', 'const [m] = createSignal(props)', '<p>{m().title}</p>'],
    ['a getter chain', `${copy}\n  const n = createMemo(() => ({ ...m() }))`, '<p>{n().title}</p>'],
    ['a local const', `${copy}\n  const t = m().title`, '<p>{t}</p>'],
    ['a derived memo', `${copy}\n  const n = createMemo(() => m().title)`, '<p>{n()}</p>'],
    ['an attribute', copy, '<p title={m().title}>x</p>'],
    ['a JSX condition', copy, "<div>{m().title ? 'a' : 'b'}</div>"],
    ['children of a component', copy, '<Child><b>{m().title}</b></Child>'],
  ])('is refused through %s', (_name, body, jsx) => {
    expect(errorsOf(body, jsx)).toHaveLength(1)
  })

  test.each([
    ['a literal with another entry', 'const m = createMemo(() => ({ ...props, n: 1 }))', '<p>{m().n}</p>'],
    ['the props object nested in a literal', 'const m = createMemo(() => ({ p: props, n: 1 }))', '<p>{m().n}</p>'],
    ['a truthiness read', copy, "<p>{m() !== undefined ? 'y' : 'n'}</p>"],
    ['a spread bag', copy, '<p {...m()}>x</p>'],
    ['a child input', copy, '<p><Child label={m().title} /></p>'],
    ['a condition between returns', copy, 'm().title ? <p>a</p> : <p>b</p>'],
    ['an early return', `${copy}\n  if (m().title) return <p>a</p>`, '<p>b</p>'],
    ['a reactive early return', `${copy}\n  const [s] = createSignal(1)\n  if (m().title) return <p>a</p>`, '<p>{s()}</p>'],
    ['a client-only read', copy, '<p>{/* @client */ m().title}</p>'],
    ['an event handler', copy, '<button onClick={() => console.log(m().title)}>x</button>'],
  ])('is not refused for %s', (_name, body, jsx) => {
    expect(errorsOf(body, jsx)).toEqual([])
  })

  test('the Go adapter, which builds the props object, is not affected', () => {
    expect(errorsOf('const m = createMemo(() => props)', "<p>{m()?.title ?? 'x'}</p>", new GoTemplateAdapter()))
      .toEqual([])
  })

  test('a seed the server never reads is not lowered in the template', () => {
    const template = compile(copy, '<p>{/* @client */ m().title}</p>').files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('merge')
  })
})
