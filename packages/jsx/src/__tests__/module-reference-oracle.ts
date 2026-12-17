import { expect } from 'bun:test'
import { DSL_ADAPTERS } from '../../../adapter-tests/src/dsl-helper-calls'
import { renderErbComponent } from '../../../adapter-erb/src/test-render'
import { GoTemplateAdapter } from '../../../adapter-go-template/src/adapter'
import { renderGoTemplateComponent } from '../../../adapter-go-template/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { compileJSX } from '../compiler'
import type { TemplateAdapter } from '../types'

const transpiler = new Bun.Transpiler({ loader: 'ts' })

export async function evaluateModule(setup: string, read: string): Promise<unknown> {
  const js = transpiler.transformSync(`${setup}\nexport default (${read})`)
  const { default: value } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
  return value
}

export async function loadAndRenderReference(source: string) {
  // The renderer imports the generated TSX as ESM before invoking Example.
  // A syntax or initialization error rejects here, even for static markup.
  return paragraph(await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName: 'Example' }))
}

type TemplateOracle = {
  name: string
  make: () => TemplateAdapter
  render?: typeof renderErbComponent
}

export const templateOracles: readonly TemplateOracle[] = [
  ...DSL_ADAPTERS.map(oracle => ({ ...oracle, render: oracle.name === 'erb' ? renderErbComponent : undefined })),
  { name: 'Go template', make: () => new GoTemplateAdapter(), render: renderGoTemplateComponent },
]

export async function checkTemplate(oracle: TemplateOracle, source: string, truth: unknown, mustFold: boolean, staticText?: string) {
  const result = compileJSX(source, 'Example.tsx', { adapter: oracle.make() })
  const errors = result.errors.filter(error => error.severity === 'error')
  const template = markedTemplate(result)
  if (errors.length) {
    expect(errors.map(error => error.code)).toEqual(errors.map(() => 'BF101'))
    expect(template).toBe('')
    expect(mustFold).toBe(false)
  } else if (oracle.render) {
    expect(paragraph(await oracle.render({ source, adapter: oracle.make(), componentName: 'Example' }))).toBe(textValue(truth))
  } else {
    // Compare the emitted markup expression with a control that reads the
    // known value, using the same template runtime syntax for both.
    const literal = JSON.stringify(truth) ?? 'undefined'
    const body = staticText ?? '{EXPECTED.n}'
    if (staticText !== undefined) expect(textValue(truth)).toBe(staticText)
    const control = `const EXPECTED = { n: ${literal} }; export function Example() { return <p>${body}</p> }`
    const expected = compileJSX(control, 'Example.tsx', { adapter: oracle.make() })
    expect(expected.errors.filter(error => error.severity === 'error')).toEqual([])
    expect(paragraph(template)).toBe(paragraph(markedTemplate(expected)))
  }
}

export function textValue(value: unknown): string {
  return value == null ? '' : String(value)
}

function markedTemplate(result: ReturnType<typeof compileJSX>): string {
  return result.files.find(file => file.type === 'markedTemplate')?.content ?? ''
}

function paragraph(html: string): string {
  const match = /<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/.exec(html)
  if (!match) throw new Error(`Missing paragraph in ${html}`)
  return match[1]!
}
