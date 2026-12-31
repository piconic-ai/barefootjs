/**
 * A text child expression is emitted verbatim into client JS, so a JSX
 * `.map()` left inside one made the module unparseable with no diagnostic. It
 * now renders as the loop (dead `??` / `||` fallback) or refuses with BF021.
 */

import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'
import { ErrorCodes } from '../errors'

const LIST = 'items().map(x => <li key={x}>{x}</li>)'

function compile(child: string, directive = "'use client'") {
  const result = compileJSX(
    `${directive}
import { createSignal } from '@barefootjs/client'
export function List() {
  const [items] = createSignal(['a'])
  return <ul>${child}</ul>
}
`,
    'List.tsx',
    { adapter: new TestAdapter() },
  )
  const clientJs = result.files.find(f => f.type === 'clientJs')?.content ?? ''
  const parsed = ts.createSourceFile('out.ts', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  return {
    files: result.files.map(f => f.content),
    errors: result.errors.filter(e => e.severity === 'error').map(e => e.code),
    clientJs,
    syntaxErrors: (parsed as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length,
  }
}

describe('JSX .map() inside a text child expression', () => {
  test.each([
    `{${LIST} ?? []}`,
    `{${LIST} || []}`,
    `{${LIST} ?? null}`,
    `{(${LIST}) ?? undefined}`,
  ])('an unreachable empty fallback renders the plain loop: %s', child => {
    const out = compile(child)
    expect(out.errors).toEqual([])
    expect(out.syntaxErrors).toBe(0)
    expect(out.files).toEqual(compile(`{${LIST}}`).files)
  })

  test.each([
    `{items()?.map(x => <li key={x}>{x}</li>) ?? <li>none</li>}`,
    `{items()?.map(x => <li key={x}>{x}</li>) ?? []}`,
    `{${LIST} || <li>none</li>}`,
    `{${LIST}.length}`,
    `{${LIST}.join('')}`,
    `{[${LIST}]}`,
    `{items().length > 0 && (${LIST}.reverse())}`,
    `{/* @client */ ${LIST}.length}`,
    `{items().flatMap(x => [<li key={x}>{x}</li>]).length}`,
  ])('refuses instead of emitting raw JSX: %s', child => {
    expect(compile(child).errors).toContain(ErrorCodes.UNSUPPORTED_JSX_PATTERN)
  })

  test('a server component is left as it was', () => {
    const result = compileJSX(
      `export function List(props: { items: string[] }) {
  return <ul>{props.items.map(x => <li key={x}>{x}</li>) ?? []}</ul>
}
`,
      'List.tsx',
      { adapter: new TestAdapter() },
    )
    expect(result.errors).toEqual([])
  })
})
