/**
 * A computed destructure default reading a const is applied in the props
 * constructor as the expression it stands for (`appliedPropDefaults`,
 * #3725): the const's value for a component const (body destructure) or a
 * module const (either form), after every prop the expression reads. One
 * the constructor can't build is refused, as one reading an earlier prop is.
 *
 * Rendered coverage: the `destructure-default-local-const*`,
 * `destructure-default-param-module-scope` and
 * `module-const-destructure-default` conformance fixtures.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/index.ts'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render.tsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

const childrenSource = `
'use client'
import { createSignal } from '@barefootjs/client'
export function T(props: { children?: string }) {
  const base = 'a'
  const { children = base + 'b' } = props
  const [s] = createSignal(children)
  return <p>{s()}|{children}|{props.children ?? 'raw'}</p>
}
`

async function paragraphText(html: string): Promise<string> {
  const chunks: string[] = []
  await new HTMLRewriter().on('p', {
    text(chunk) { chunks.push(chunk.text) },
  }).transform(new Response(html)).text()
  return chunks.join('')
}

function compile(src: string): { types: string; template: string; errors: string[] } {
  const result = compileJSX(src.trimStart(), 'T.tsx', { adapter: new GoTemplateAdapter() })
  return {
    types: result.files.find(f => f.type === 'types')?.content ?? '',
    template: result.files.find(f => f.type === 'markedTemplate')?.content ?? '',
    errors: result.errors.filter(e => e.severity === 'error').map(e => `${e.code} ${e.message}`),
  }
}

describe('a destructure default reading a const, in the props constructor', () => {
  test('a component const hides the module const of its name in a body destructure', () => {
    const { types, errors } = compile(`
const DEF = 'm'
export function T(props: { b?: string }) {
  const DEF = 'z'
  const { b = DEF } = props
  return <p>{b}</p>
}
`)
    expect(errors).toEqual([])
    expect(types).toContain('if bf.IsUndefined(in.B) {\n\t\tin.B = bf.EvalExpr("{\\"kind\\":\\"literal\\",\\"value\\":\\"z\\"}"')
  })

  test('a default reading an earlier prop through a const is applied after that prop', () => {
    const { types, errors } = compile(`
export function T(props: { b?: string; a?: string }) {
  const { a = 'x'.toUpperCase() } = props
  const L = a + '!'
  const { b = L } = props
  return <p>{a}{b}</p>
}
`)
    expect(errors).toEqual([])
    const a = types.indexOf('if bf.IsUndefined(in.A) {')
    const b = types.indexOf('if bf.IsUndefined(in.B) {')
    expect(a).toBeGreaterThan(-1)
    expect(b).toBeGreaterThan(a)
  })

  test('evaluates a destructure default with a nested string method', () => {
    const { errors, types } = compile(`
export function T(props: { b?: string }) {
  const L = 'x'
  const { b = (L + '!').toUpperCase() + L } = props
  return <p>{b}</p>
}
`)
    expect(errors).toEqual([])
    expect(types).toContain('toUpperCase')
    expect(types).toContain('bf.EvalExpr(')
  })

  test('converts boxed defaults to the signal field types', () => {
    const { types, errors } = compile(`
'use client'
import { createSignal } from '@barefootjs/client'
export function T(props: { b?: string; n?: number; on?: boolean }) {
  const label = 'z'
  const step = 2
  const off = false
  const { b: text = label.toUpperCase(), n = step + 1, on = !off } = props
  const [s] = createSignal(text)
  const [k] = createSignal(n)
  const [enabled] = createSignal(on)
  return <p data-k={k()}>{s()}{enabled() ? 'on' : 'off'}</p>
}
`)
    expect(errors).toEqual([])
    expect(types).toContain('S: bf.String(func() interface{} { if bf.IsUndefined(in.B)')
    expect(types).toContain('K: bf.Number(in.N),')
    expect(types).toContain('Enabled: bf.Truthy(in.On),')
  })

  test('a default naming a function is left to the client, not refused', () => {
    const { errors, types } = compile(`
'use client'
const noop = () => {}
export function T({ onDone = noop }: { onDone?: () => void }) {
  return <button onClick={onDone}>x</button>
}
`)
    expect(errors).toEqual([])
  })

  test('reads the defaulted binding for a signal without replacing the caller prop', () => {
    const { types, template, errors } = compile(`
'use client'
import { createSignal } from '@barefootjs/client'
export function T(props: { b?: number }) {
  const step = 2
  const { b = step + 1 } = props
  const [s] = createSignal(b)
  return <p>{s()}|{b}|{props.b ?? 5}</p>
}
`)
    expect(errors).toEqual([])
    expect(types).toContain('S: bf.Number(func() interface{} { if bf.IsUndefined(in.B)')
    expect(types).toContain('BfRawB: in.B,')
    expect(types).not.toContain('in.B =')
    expect(template).toContain('bf_text .B')
    expect(template).toContain('bf_keep_nonnil .BfRawB')
  })

  test.each([
    ['omitted', {}, 'ab|ab|raw'],
    ['explicit', { children: 'value' }, 'value|value|value'],
    ['empty', { children: '' }, '||'],
  ] as const)('refuses a signal seeded by a computed children default (%s)', async (_name, props, expected) => {
    const options = { source: childrenSource, props }
    const hono = await renderHonoComponent({ ...options, adapter: new HonoAdapter() })
    expect(await paragraphText(hono)).toBe(expected)
    await expect(renderGoTemplateComponent({ ...options, adapter: new GoTemplateAdapter() }))
      .rejects.toThrow("defaulted binding 'children'")
    expect(compile(childrenSource).errors).toEqual([expect.stringContaining(
      "BF101 The Go template adapter cannot render the defaulted binding 'children'",
    )])
  }, 30_000)

  test.each([
    ['children raw read', 'children', '', "{binding}|{props.children ?? 'raw'}"],
    ['children seed', 'children', 'const [s] = createSignal(binding)', '{s()}'],
  ] as const)('refuses a reserved prop default (%s)', (_name, key, seed, body) => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function T(props: { ${key}?: string }) {
  const base = 'a'
  const { ${key}: binding = base + 'b' } = props
  ${seed}
  return <p>${body}</p>
}
`
    expect(compile(source).errors).toEqual([expect.stringContaining(
      `BF101 The Go template adapter cannot render the defaulted binding 'binding' of reserved prop '${key}'`,
    )])
  })

  test.each([
    ['omitted', 'T', {}, 'ab|raw'],
    ['explicit', 'T', { Children: 'value' }, 'value|value'],
    ['empty', 'T', { Children: '' }, '|'],
    ['from a parent', 'Parent', { label: 'dynamic' }, 'dynamic|dynamic'],
  ] as const)('renders a capitalized Children data prop with its own default (%s)', async (_name, componentName, props, expected) => {
    const source = `
export function T(props: { Children?: string }) {
  const base = 'a'
  const { Children: value = base + 'b' } = props
  return <p>{value}|{props.Children ?? 'raw'}</p>
}
export function Parent(props: { label: string }) {
  return <T Children={props.label} />
}
`
    const options = { source, componentName, props }
    const hono = await renderHonoComponent({ ...options, adapter: new HonoAdapter() })
    expect(await paragraphText(hono)).toBe(expected)
    const go = await renderGoTemplateComponent({ ...options, adapter: new GoTemplateAdapter() })
    expect(await paragraphText(go)).toBe(expected)
  }, 30_000)

  test('refuses a defaulted children seed when the parent supplies children at template time', async () => {
    const source = `${childrenSource}
export function Parent(props: { label: string }) {
  return <T>{props.label}</T>
}
`
    const options = { source, componentName: 'Parent', props: { label: 'dynamic' } }
    const hono = await renderHonoComponent({ ...options, adapter: new HonoAdapter() })
    expect(await paragraphText(hono)).toBe('dynamic|dynamic|dynamic')
    await expect(renderGoTemplateComponent({ ...options, adapter: new GoTemplateAdapter() }))
      .rejects.toThrow("defaulted binding 'children'")
    expect(compile(source).errors).toEqual([expect.stringContaining(
      "BF101 The Go template adapter cannot render the defaulted binding 'children'",
    )])
  }, 30_000)

  test.each([
    ['omitted', {}, '3|5'],
    ['explicit', { b: 7 }, '7|7'],
    ['zero', { b: 0 }, '0|0'],
  ] as const)('renders separate raw and defaulted values for an ordinary prop (%s)', async (_name, props, expected) => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function T(props: { b?: number }) {
  const base = 2
  const { b = base + 1 } = props
  const [s] = createSignal(b)
  return <p>{s()}|{props.b ?? 5}</p>
}
`
    const options = { source, props }
    const hono = await renderHonoComponent({ ...options, adapter: new HonoAdapter() })
    const go = await renderGoTemplateComponent({ ...options, adapter: new GoTemplateAdapter() })
    expect(await paragraphText(hono)).toBe(expected)
    expect(await paragraphText(go)).toBe(await paragraphText(hono))
  }, 30_000)
})
