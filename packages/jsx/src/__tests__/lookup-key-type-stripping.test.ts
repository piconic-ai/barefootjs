/**
 * A record lookup in an attribute (`class={cls[props.v as Variant]}`) folds
 * into a structured `lookup` IR part. Its key is source text, so TypeScript
 * syntax in it must be stripped before it reaches client JS or a template.
 */

import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

function compile(body: string) {
  const source = `
    'use client'
    import { createSignal } from '@barefootjs/client'
    type V = 'a' | 'b'
    const cls: Record<V, string> = { a: 'A', b: 'B' }
    export function C(props: { v?: string }) {
      const [n, setN] = createSignal(0)
      return <button onClick={() => setN(n() + 1)} ${body}>{n()}</button>
    }
  `
  const result = compileJSX(source, 'C.tsx', { adapter: new TestAdapter() })
  expect(result.errors).toEqual([])
  return result.files.find(f => f.type === 'clientJs')!.content
}

function syntaxErrors(js: string): string[] {
  const out = ts.transpileModule(js, {
    fileName: 'out.js',
    reportDiagnostics: true,
    compilerOptions: { allowJs: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  })
  return (out.diagnostics ?? []).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
}

describe('TypeScript syntax in a record-lookup key', () => {
  const cases: Array<[string, string]> = [
    ['as assertion', 'class={cls[props.v as V]}'],
    ['non-null assertion', 'class={cls[props.v! as V]}'],
    ['satisfies', 'class={cls[(props.v satisfies string | undefined) as V]}'],
    ['inside a template literal', 'class={`x ${cls[props.v as V]}`}'],
    ['non-class attribute', 'title={cls[props.v as V]}'],
  ]
  for (const [name, attr] of cases) {
    test(name, () => {
      const js = compile(attr)
      expect(syntaxErrors(js)).toEqual([])
      expect(js).not.toMatch(/ as V\b| satisfies |props\.v!|_p\.v!/)
    })
  }
})
