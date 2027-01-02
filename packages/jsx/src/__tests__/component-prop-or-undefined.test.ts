/**
 * `x || undefined` on a child component's prop is part of the prop's value.
 * Only an intrinsic element's attribute may read it as the presence idiom.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

function compile(body: string) {
  const result = compileJSX(
    `
    'use client'
    import { createSignal } from '@barefootjs/client'
    import { Field } from './field'
    export function Parent() {
      const [error, setError] = createSignal(false)
      return ${body}
    }
    `,
    'Parent.tsx',
    { adapter: new TestAdapter() },
  )
  expect(result.errors.filter(e => e.severity === 'error')).toHaveLength(0)
  return {
    clientJs: result.files.find(f => f.type === 'clientJs')!.content,
    template: result.files.find(f => f.type === 'markedTemplate')!.content,
  }
}

describe('`|| undefined` on a component prop', () => {
  test('every client read of the prop keeps the fallback', () => {
    const { clientJs, template } = compile(
      '<div onClick={() => setError(!error())}><Field aria-invalid={error() || undefined} /></div>',
    )
    expect(clientJs).toContain('get "aria-invalid"() { return error() || undefined }')
    expect(clientJs).toContain('const __x = error() || undefined')
    expect(clientJs).toContain('{"aria-invalid": (false) || undefined}')
    expect(template).toContain('|| undefined')
  })

  test('a loop row child keeps the fallback', () => {
    const { clientJs } = compile(
      '<ul>{[1, 2].map(n => <li key={n}><Field data-invalid={error() || undefined} /></li>)}</ul>',
    )
    const reads = clientJs.split('\n').filter(line => line.includes('data-invalid'))
    expect(reads.length).toBeGreaterThan(0)
    for (const line of reads) expect(line).toContain('|| undefined')
  })

  test('an intrinsic element attribute still omits itself when falsy', () => {
    const { clientJs, template } = compile(
      '<input aria-invalid={error() || undefined} onInput={() => setError(true)} />',
    )
    expect(clientJs).toContain("removeAttribute('aria-invalid')")
    expect(template).not.toContain('aria-invalid={error() || undefined}')
  })
})
