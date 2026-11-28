/**
 * The CSR `template:` binds a parameter prop whose default is not copy-safe
 * once per evaluation (`__bf_prop_<name>`, #3980). These pin the cases the
 * conformance fixtures cannot render: what the binding's value may read, and
 * that every template read of the prop agrees with it.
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
  return line!.slice(line!.indexOf('template:'))
}

describe('template prop bindings (#3980)', () => {
  test('a body binding declared after the reading const leaves the prop unbound everywhere', () => {
    const template = templateLine(`
      'use client'
      const fallback = 'module'
      export function C({ b = fallback }: { b?: string }) {
        const local = [b]
        const fallback = 'local'
        return <p>{local[0]}|{fallback}</p>
      }
    `)
    expect(template).not.toContain('__bf_prop_b')
  })

  test('a default naming a const only init declares binds the bare prop', () => {
    const template = templateLine(`
      'use client'
      import { helper } from './helper'
      const conf = helper()
      export function C({ b = conf }: { b?: string }) {
        const local = [b]
        return <p>{local[0]}</p>
      }
    `)
    expect(template).toContain('(_p.b)}')
    expect(template).not.toMatch(/\bconf\b/)
  })

  test('a default naming an inlinable module const evaluates its value', () => {
    const template = templateLine(`
      'use client'
      const fallback = 'module'
      export function C({ b = fallback }: { b?: string }) {
        const local = [b]
        return <p>{local[0]}</p>
      }
    `)
    expect(template).toContain("(_p.b === undefined ? ('module') : _p.b)")
  })

  test('a const read, a direct read and a memo read all read the one binding', () => {
    const template = templateLine(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      export function C({ d = ['y'] }: { d?: string[] }) {
        const one = [d]
        const echo = createMemo(() => d)
        return <p>{one[0] === d ? 'a' : 'b'}|{echo() === d ? 'a' : 'b'}</p>
      }
    `)
    expect(template.match(/\['y'\]/g)?.length).toBe(1)
    expect(template).toContain('(_p.d === undefined ? [\'y\'] : _p.d)')
  })

  test('defaults, a memo and a markup read naming one module const read its one binding', () => {
    const template = templateLine(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      const shared = ['x']
      export function C({ a = shared, b = shared, c = a }: { a?: string[]; b?: string[]; c?: string[] }) {
        const same = createMemo(() => b === shared)
        const pair = [a, c]
        return <p>{a === b ? 'y' : 'n'}|{same() ? 'y' : 'n'}|{pair[1] === shared ? 'y' : 'n'}</p>
      }
    `)
    expect(template.match(/\['x'\]/g)?.length).toBe(1)
    expect(template.startsWith("template: (_p) => `${((__bf_const_shared) =>")).toBe(true)
  })
})
