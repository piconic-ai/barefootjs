/**
 * An optional scalar prop without a default is an `interface{}` field. A
 * signal or memo that hands it over as it is must be `interface{}` too: a
 * `string` / `float64` / `bool` / alias field made `go build` fail with no
 * compile error.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render'

function source(decl: string, type: string, body: string): string {
  return `'use client'
import { createSignal, createMemo } from '@barefootjs/client'
${decl}export function T(props: { tone?: ${type} }) {
  ${body}
  return <p data-v={v()}>{v()}</p>
}
`
}

const SIZE = "type Size = 'sm' | 'md'\n"

const CASES: [name: string, decl: string, type: string, body: string][] = [
  ['string union signal', '', "'sm' | 'md'", 'const [v] = createSignal(props.tone)'],
  ['number union signal', '', '1 | 2', 'const [v] = createSignal(props.tone)'],
  ['boolean union signal', '', 'true | false', 'const [v] = createSignal(props.tone)'],
  ['alias signal', SIZE, 'Size', 'const [v] = createSignal(props.tone)'],
  ['typed alias signal', SIZE, 'Size', 'const [v] = createSignal<Size>(props.tone)'],
  ['alias signal with ??', SIZE, 'Size', "const [v] = createSignal(props.tone ?? 'sm')"],
  ['alias signal with ||', SIZE, 'Size', "const [v] = createSignal(props.tone || 'sm')"],
  ['memo over a signal', '', "'sm' | 'md'", 'const [s] = createSignal(props.tone)\n  const v = createMemo(() => s())'],
  ['boolean memo', '', 'boolean', 'const v = createMemo(() => props.tone)'],
  ['block-body boolean memo', '', 'boolean', 'const v = createMemo(() => { return props.tone })'],
  ['typed string memo', '', 'string', 'const v = createMemo<string>(() => props.tone)'],
  ['typed alias memo', SIZE, 'Size', 'const v = createMemo<Size>(() => props.tone)'],
]

describe('a seed that hands over an optional scalar prop', () => {
  test.each(CASES)('%s holds it in an interface{} field', (_name, decl, type, body) => {
    const result = compileJSX(source(decl, type, body), 'T.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
    const types = result.files.find(f => f.type === 'types')!.content
    expect(types).toMatch(/\bV interface\{\} `json/)
  })

  test.each(CASES)('%s builds and renders', async (_name, decl, type, body) => {
    try {
      const html = await renderGoTemplateComponent({
        source: source(decl, type, body),
        adapter: new GoTemplateAdapter(),
      })
      // Omitted prop: the fallback's value, else no attribute, as on Hono.
      if (/props\.tone (\?\?|\|\|)/.test(body)) expect(html).toContain('data-v="sm"')
      else expect(html).not.toContain('data-v')
    } catch (err) {
      if (!(err instanceof GoNotAvailableError)) throw err
    }
  }, 60_000)
})
