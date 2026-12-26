/**
 * A type annotation on an `entries()` callback param types the whole pair, so
 * it must not be written onto the value name of the split binding.
 */
import { describe, test, expect } from 'bun:test'
import ts from 'typescript'
import { compileJSX } from '../compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'

describe('annotated entries() callback param', () => {
  for (const [name, source] of [
    ['a hole', 'props.items.entries().map(([, v]: [number, string]) => <li key={v}>{v}</li>)'],
    ['a missing slot', 'props.items.entries().map(([i]: [number, string]) => <li key={i}>{i}</li>)'],
    ['both names', 'props.items.entries().map(([i, v]: [number, string]) => <li key={i}>{v}</li>)'],
    ['Object.entries', 'Object.entries(props.record).map(([k]: [string, string]) => <li key={k}>{k}</li>)'],
  ]) {
    test(`Hono template parses: ${name}`, () => {
      const result = compileJSX(`
        export function List(props: { items: string[]; record: Record<string, string> }) {
          return <ul>{${source}}</ul>
        }
      `, 'List.tsx', { adapter: new HonoAdapter() })
      const template = result.files.find(f => f.type === 'markedTemplate')!.content
      const parsed = ts.transpileModule(template, {
        fileName: 'List.tsx',
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ESNext },
      })
      expect(parsed.diagnostics ?? []).toEqual([])
    })
  }
})
