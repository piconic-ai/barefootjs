/**
 * The module-scope CSR `template:` splices a loop row's preamble JS verbatim,
 * so it binds each component binding that JS reads around the row
 * (`MapCallbackPreamble.outerReads`, #4076). These pin what the conformance
 * fixtures cannot show: which names are bound, and that a read the template
 * cannot evaluate leaves the rows to init instead of throwing.
 */

import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

const adapter = new TestAdapter()

function templateLine(source: string): string {
  const result = compileJSX(source, 'C.tsx', { adapter })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const line = clientJs.split('\n').find(l => l.startsWith('hydrate('))
  expect(line).toBeDefined()
  return line!
}

/** Evaluate the registered template with `props`, as a CSR mount does. */
function renderTemplate(source: string, props: Record<string, unknown>): string {
  const line = templateLine(source)
  const def = new Function('escapeText', 'escapeAttr', 'initC', `const hydrate = (_n, d) => d; return ${line}`)(String, String, null) as {
    template: (p: Record<string, unknown>) => string
  }
  return def.template(props)
}

describe('CSR template loop row preamble reads (#4076)', () => {
  test('a module const read by the preamble and the row is one value', () => {
    const html = renderTemplate(`
      'use client'
      const o = { k: 1 }
      export function C({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const x = o; return <li key={r}>{String(x === o)}</li> })}</ul>
      }
    `, { rows: ['a', 'b'] })
    expect(html).toContain('true<!--/--></li><li')
    expect(html).not.toContain('false')
  })

  test('a preamble local named like a module const is not bound to it', () => {
    const line = templateLine(`
      'use client'
      const o = { k: 1 }
      export function C({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const o = { k: r }; return <li key={r}>{o.k}</li> })}</ul>
      }
    `)
    expect(line).not.toContain('((o) =>')
  })

  test('a name a nested function in the preamble declares does not count as an init-only read', () => {
    const html = renderTemplate(`
      'use client'
      export function C({ rows }: { rows: string[] }) {
        function suffix() {
          const s = '!'
          return s
        }
        const mark = suffix()
        return <p>{mark}<ul>{rows.map((r) => { const label = (() => { const mark = '?'; return r + mark })(); return <li key={r}>{label}</li> })}</ul></p>
      }
    `, { rows: ['a'] })
    expect(html).toContain('a?')
  })

  test('a preamble reading an init-only const leaves the rows to init', () => {
    const html = renderTemplate(`
      'use client'
      export function C({ rows }: { rows: string[] }) {
        function suffix() {
          const s = '!'
          return s
        }
        const mark = suffix()
        return <ul>{rows.map((r) => { const label = r + mark; return <li key={r}>{label}</li> })}</ul>
      }
    `, { rows: ['a'] })
    expect(html).not.toContain('<li')
  })

  test('an init-only const read only in an event handler the preamble declares keeps the rows', () => {
    const html = renderTemplate(`
      'use client'
      export function C({ rows }: { rows: string[] }) {
        function suffix() {
          const s = '!'
          return s
        }
        const mark = suffix()
        return <ul>{rows.map((r) => { const later = () => r + mark; return <li key={r} onClick={later}>{r}</li> })}</ul>
      }
    `, { rows: ['a'] })
    expect(html).toContain('<li')
  })

  test('an init-only const read in a closure another expression may call leaves the rows to init', () => {
    const html = renderTemplate(`
      'use client'
      export function C({ rows }: { rows: string[] }) {
        function suffix() {
          const s = '!'
          return s
        }
        const mark = suffix()
        return <ul>{rows.map((r) => { const later = () => r + mark; return <li key={r} onClick={() => later()}>{r}</li> })}</ul>
      }
    `, { rows: ['a'] })
    expect(html).not.toContain('<li')
  })

  test('a preamble read runs in a scope of its own, so a source name never reaches the generated expressions', () => {
    const line = templateLine(`
      'use client'
      const _p = { k: '!' }
      export function C({ rows }: { rows: string[] }) {
        return <ul>{rows.map((r) => { const label = r + _p.k; return <li key={r}>{label}</li> })}</ul>
      }
    `)
    expect(line).not.toContain('((_p) => _p.rows')
    expect(line).toContain('((_p) => { const label = r + _p.k; return [label]; })(__bf_read__p)')
  })

  test('a const only a JSX leaf of a building preamble reads is not bound', () => {
    const line = templateLine(`
      'use client'
      const b = 'B'
      export function C({ rows }: { rows: string[] }) {
        return <table><tbody>{rows.map((r) => { const cells = []; cells.push(<td><b>{b}</b></td>); return <tr key={r}>{cells}</tr> })}</tbody></table>
      }
    `)
    expect(line).not.toContain('((b) =>')
  })

  test('a signal read in the preamble is bound to its accessor over the initial value', () => {
    const html = renderTemplate(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function C({ rows }: { rows: string[] }) {
        const [mark] = createSignal('!')
        return <ul>{rows.map((r) => { const label = r + mark(); return <li key={r}>{label}</li> })}</ul>
      }
    `, { rows: ['a'] })
    expect(html).toContain('a!')
  })
})
