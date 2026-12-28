/**
 * An omitting ternary's condition is widened with a `!= null` test on the
 * value. Where Go cannot lower that widened test (a const `Record` read, a
 * `??` or an `as` form of one), the attribute lowers as it does without it.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function compile(attr: string) {
  const src = `
const M: Record<string, string> = { a: 'x', b: 'y' }
export function T({ on, k, s, v }: { on: boolean; k: string; s?: string; v?: string }) {
  return <div ${attr}>t</div>
}
`
  const result = compileJSX(src.trimStart(), 'T.tsx', { adapter: new GoTemplateAdapter() })
  return {
    errors: result.errors.filter(e => e.severity === 'error').map(e => `${e.code} ${e.message}`),
    template: result.files.find(f => f.type === 'markedTemplate')?.content ?? '',
  }
}

describe('omitting ternary whose widened condition has no Go lowering', () => {
  test.each([
    'title={on ? M[k] : undefined}',
    'title={on ? M[k] : null}',
    'title={on ? (s ?? M[k]) : undefined}',
    'title={on ? (M as Record<string, string>)[k] : undefined}',
    "title={on ? ({ a: 'x' } as Record<string, string>)[k] : undefined}",
    'className={on ? M[v ?? "a"] : undefined}',
  ])('%s compiles', attr => {
    const { errors, template } = compile(attr)
    expect(errors).toEqual([])
    expect(template).toContain('{{if .On}}')
  })

  test('a lowerable value still gets the presence test', () => {
    const { errors, template } = compile('title={on ? s : undefined}')
    expect(errors).toEqual([])
    expect(template).toContain('(not (bf_is_nullish .S))')
  })
})
