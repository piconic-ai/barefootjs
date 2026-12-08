/**
 * The file scope (`computeFileScope`) is part of the bytes the compiler writes:
 * a `<Region>`'s `bf-region` id, a private component's registry key, and every
 * server scope id that names a region. "Same source tree, same bytes" needs it
 * to come from the path relative to the project root, not from the absolute
 * path of whichever checkout compiled it.
 *
 * The one door is the `projectRoot` compile option, read by `computeFileScope`.
 */

import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { computeFileScope } from '../ir-to-client-js/component-scope'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'

describe('computeFileScope with a project root', () => {
  test('the same file under two different roots has the same scope', () => {
    const a = computeFileScope('/home/runner/work/app/src/PageShell.tsx', '/home/runner/work/app')
    const b = computeFileScope('/Users/me/src/wt/app/src/PageShell.tsx', '/Users/me/src/wt/app')
    expect(a).toBe(b)
  })

  test('two different files under one root differ', () => {
    const root = '/work/app'
    expect(computeFileScope('/work/app/src/A.tsx', root)).not.toBe(computeFileScope('/work/app/src/B.tsx', root))
  })

  test('the scope is the hash of the root-relative path, with `/` separators', () => {
    expect(computeFileScope('/work/app/src/PageShell.tsx', '/work/app')).toBe(computeFileScope('src/PageShell.tsx'))
  })

  test('a trailing slash on the root and backslash separators change nothing', () => {
    const want = computeFileScope('src/PageShell.tsx')
    expect(computeFileScope('/work/app/src/PageShell.tsx', '/work/app/')).toBe(want)
    expect(computeFileScope('C:\\work\\app\\src\\PageShell.tsx', 'C:\\work\\app')).toBe(want)
  })

  test('a root that only shares a name prefix with the file is not its root', () => {
    expect(computeFileScope('/work/app-two/src/A.tsx', '/work/app')).toBe(computeFileScope('../app-two/src/A.tsx'))
  })

  test('a file outside the root hashes its `..` path from the root, the same from any checkout', () => {
    const a = computeFileScope('/ci/repo/integrations/shared/blog/PageShell.tsx', '/ci/repo/integrations/echo')
    const b = computeFileScope('/Users/me/wt/integrations/shared/blog/PageShell.tsx', '/Users/me/wt/integrations/echo')
    expect(a).toBe(b)
    expect(a).toBe(computeFileScope('../shared/blog/PageShell.tsx'))
  })

  test('a file on another drive than the root keeps its own normalised path', () => {
    expect(computeFileScope('D:\\lib\\A.tsx', 'C:\\work\\app')).toBe(computeFileScope('d:/lib/A.tsx'))
  })

  test('equivalent spellings of the file and the root hash the same', () => {
    const want = computeFileScope('src/Layout.tsx')
    expect(computeFileScope('/work/app/src/Layout.tsx', '/work/app/.')).toBe(want)
    expect(computeFileScope('/work/app//src/./Layout.tsx', '/work//app')).toBe(want)
    expect(computeFileScope('/work/app/lib/../src/Layout.tsx', '/work/app')).toBe(want)
    expect(computeFileScope('C:\\work\\app\\src\\Layout.tsx', 'c:/work/app')).toBe(want)
  })

  test('a UNC path, a drive-relative path and a rooted path are different places', () => {
    const root = '//server/share/app'
    expect(computeFileScope('//server/share/app/src/Layout.tsx', root)).toBe(computeFileScope('src/Layout.tsx'))
    expect(computeFileScope('/server/share/app/src/Layout.tsx', root)).toBe(computeFileScope('/server/share/app/src/Layout.tsx'))
    expect(computeFileScope('C:work/app/src/Layout.tsx', 'C:/work/app')).toBe(computeFileScope('c:work/app/src/Layout.tsx'))
    expect(computeFileScope('C:/work/app/src/Layout.tsx', 'C:/work/app')).toBe(computeFileScope('src/Layout.tsx'))
    expect(computeFileScope('C://work/app/src/Layout.tsx', 'C:/work/app')).toBe(computeFileScope('src/Layout.tsx'))
    expect(computeFileScope('///work/app/src/Layout.tsx', '/work/app')).toBe(computeFileScope('src/Layout.tsx'))
  })

  test('a relative file under an absolute root has no relative form and keeps its own path', () => {
    expect(computeFileScope('src/A.tsx', '/work/app')).toBe(computeFileScope('src/A.tsx'))
  })

  test('without a root the path is hashed as given (single-file callers and harnesses)', () => {
    expect(computeFileScope('component.tsx')).toBe(computeFileScope('component.tsx', undefined))
    // The harness path every adapter fixture compiles under: its ids are committed.
    expect(computeFileScope('component.tsx')).toBe('e6a68a47')
    // Not normalised either: a caller that passes no root keeps the ids it had, whatever it spells.
    expect(computeFileScope('C:\\work\\app\\src\\Layout.tsx')).toBe('b54f0a50')
  })
})

const LAYOUT = `
  import { Region } from '@barefootjs/client'
  export function Layout({ children }: { children?: unknown }) {
    return <div><Region>{children}</Region><Region id="side">x</Region></div>
  }
  function Local() {
    'use client'
    return <p>local</p>
  }
`

function compileAt(root: string, options: { projectRoot?: string } = {}) {
  const result = compileJSX(LAYOUT, `${root}/src/Layout.tsx`, { adapter: new HonoAdapter(), ...options })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  return result.files.map(f => `${f.type}\n${f.content}`).join('\n----\n')
}

describe('compileJSX with projectRoot', () => {
  test('compiling the same tree at two absolute roots writes the same bytes, apart from output paths', () => {
    const a = compileAt('/home/runner/work/app', { projectRoot: '/home/runner/work/app' })
    const b = compileAt('/Users/me/wt/app', { projectRoot: '/Users/me/wt/app' })
    expect(a).toBe(b)
    expect(a).toContain(`bf-region="${computeFileScope('src/Layout.tsx')}:0"`)
  })

  test('without projectRoot the region id follows the checkout path', () => {
    const a = compileAt('/home/runner/work/app')
    const b = compileAt('/Users/me/wt/app')
    expect(a).not.toBe(b)
  })
})
