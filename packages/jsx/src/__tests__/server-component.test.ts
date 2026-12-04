/**
 * `isServerComponent` is the one definition of the server/client component
 * boundary. It follows the file's `"use client"` directive and nothing else:
 * a no-directive component stays a server component however much dynamic
 * content it has.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler'
import { isServerComponent } from '../server-component'
import { testAdapter } from '../adapters/test-adapter'
import type { ComponentIR } from '../types'

function irOf(source: string): ComponentIR {
  const result = compileJSX(source, 'component.tsx', { adapter: testAdapter, outputIR: true })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const file = result.files.find(f => f.type === 'ir')
  if (!file) throw new Error('no IR emitted')
  return JSON.parse(file.content)
}

describe('isServerComponent', () => {
  test('a file without "use client" compiles to a server component', () => {
    const ir = irOf(`
      export function Row({ name, items }: { name: string; items: string[] }) {
        return <ul title={name}>{items.map(item => <li key={item}>{item}</li>)}</ul>
      }
    `)
    expect(ir.metadata.clientAnalysis?.needsInit).toBe(true)
    expect(isServerComponent(ir)).toBe(true)
  })

  test('a file with "use client" does not, even when it has nothing to hydrate', () => {
    const ir = irOf(`
      'use client'
      export function Badge() {
        return <span>new</span>
      }
    `)
    expect(isServerComponent(ir)).toBe(false)
  })
})
