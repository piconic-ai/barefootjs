/**
 * #4327: a destructured prop with a member read in JSX was read as
 * `_p.x ?? {}` at every site, including the object of the author's own
 * optional chain. `{}` is truthy, so `x?.a.b()` threw on a null prop.
 *
 * Only the read an optional chain hangs off drops the guard. Every other
 * read keeps it: a bare `x.a`, a destructure or a call argument relies on it.
 */
import { describe, test, expect, beforeAll } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

function clientJsFor(name: string, source: string): string {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  return result.files.find(f => f.type === 'clientJs')!.content
}

async function mount(name: string, source: string, props: Record<string, unknown>) {
  const clientJs = clientJsFor(name, source)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-4327-')), `${name}.mjs`)
  writeFileSync(file, clientJs.replace(/from\s+['"]@barefootjs\/client(\/runtime)?['"]/g, `from '${runtimePath}'`))
  await import(file)
  const { render } = await import(runtimePath)
  const host = document.createElement('div')
  render(host, name, props)
  return host
}

const OPTIONAL = `'use client'
import { createMemo } from '@barefootjs/client'
type Room = { items: string[] }
export function OptionalRoom({ room }: { room: Room | null }) {
  const first = createMemo(() => room?.items.find((i) => i === 'a'))
  const size = createMemo(() => (room)?.['items'].length)
  return <p hidden={!room} data-size={size()}>{first()}{room?.items.length}</p>
}`

// `render()` runs the CSR template, which reads these bare `room!` reads with
// no guard at all, so only the emitted init body is asserted for them.
const BARE = `'use client'
import { createMemo } from '@barefootjs/client'
type Room = { items: string[] }
export function BareRoom({ room }: { room: Room | null }) {
  const keys = createMemo(() => Object.keys(room!).length)
  const bare = createMemo(() => room!.items)
  return <p data-k={keys()}>{bare()}{room?.items.length}</p>
}`

describe('#4327: an optional read of a nullable destructured prop', () => {
  test.each([null, undefined])('does not throw when the prop is %p', async (room) => {
    const host = await mount('OptionalRoom', OPTIONAL, { room })
    const p = host.querySelector('p')!
    expect(p.hasAttribute('hidden')).toBe(true)
    expect(p.textContent).toBe('')
  })

  test('reads the value when the prop is set', async () => {
    const host = await mount('OptionalRoom', OPTIONAL, { room: { items: ['a', 'b'] } })
    const p = host.querySelector('p')!
    expect(p.getAttribute('data-size')).toBe('2')
    expect(p.textContent).toBe('a2')
  })

  test('the other reads of the same prop keep the guard', () => {
    const js = clientJsFor('BareRoom', BARE)
    expect(js).toContain('Object.keys((_p.room ?? {})).length')
    expect(js).toContain('(_p.room ?? {}).items')
    expect(js).toContain('_p.room?.items.length')
    expect(js).not.toContain('(_p.room ?? {})?.')
  })
})
