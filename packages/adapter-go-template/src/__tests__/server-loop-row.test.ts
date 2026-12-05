/**
 * A server page that maps to a server row with forwarded JSX children
 * (#4100). The row's generated wrapper embeds the row's Props, and the row's
 * own template renders a server child and a `"use client"` child from slots
 * inside that embedded struct. Rendered with real Go: nothing in a
 * server-only tree names a host, and the client child is a root with the
 * props its caller passed. (`initial` is a literal here: a row prop forwarded
 * to the row's own child is a separate, older gap on this adapter, with a
 * client row too.)
 */
import { describe, expect, test } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render'

const page = `
import { Row } from './row'
type Item = { id: string; label: string; n: number }
export function Page({ items, secret }: { items: Item[]; secret: string }) {
  return (
    <ul data-n={secret.length}>
      {items.map(item => <Row key={item.id} n={item.n}><b>{item.label}</b></Row>)}
    </ul>
  )
}
`
const row = `
import { Mark } from './mark'
import { RowCounter } from './row-counter'
export function Row({ n, children }: { n: number; children?: any }) {
  return <li data-n={n}>{children}<Mark /><RowCounter initial={7} /></li>
}
`
const mark = `
export function Mark() {
  return <i>mark</i>
}
`
const rowCounter = `
'use client'
import { createSignal } from '@barefootjs/client'
export function RowCounter(props: { initial: number; note?: string }) {
  const [count, setCount] = createSignal(props.initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}
`

describe('a server row with forwarded children, in a server loop (#4100)', () => {
  test('names no host anywhere, and its client child is a root with its own props', async () => {
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: page,
        components: { './row.tsx': row, './mark.tsx': mark, './row-counter.tsx': rowCounter },
        adapter: new GoTemplateAdapter(),
        props: { items: [{ id: 'a', label: 'A', n: 3 }, { id: 'b', label: 'B', n: 5 }], secret: 'tok_SECRET' },
        componentName: 'Page',
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    // A server-only tree: no element and no comment names a host.
    expect(html).not.toMatch(/bf-h=|\|h=/)
    expect(html).not.toContain('tok_SECRET')
    const payloads = [...html.matchAll(/<button[^>]* bf-r=""[^>]* bf-p="([^"]*)"/g)].map(m => JSON.parse(m[1].replaceAll('&#34;', '"')))
    // The caller passed `initial` alone: the optional `note` stays absent.
    expect(payloads).toEqual([{ initial: 7 }, { initial: 7 }])
    expect(html.match(/ bf-r=""/g)).toHaveLength(2)
  })

  test('a row with no value for a defaulted prop leaves it out of the payload', async () => {
    const list = `
import { Stepper } from './stepper'
type Item = { id: string; initial?: number }
export function List({ items }: { items: Item[] }) {
  return <ul>{items.map(item => <li key={item.id}><Stepper initial={item.initial} /></li>)}</ul>
}
`
    const stepper = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Stepper({ initial = 7 }: { initial?: number }) {
  const [count, setCount] = createSignal(initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}
`
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: list,
        components: { './stepper.tsx': stepper },
        adapter: new GoTemplateAdapter(),
        props: { items: [{ id: 'a', initial: 3 }, { id: 'b' }] },
        componentName: 'List',
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    const buttons = [...html.matchAll(/<button[^>]* bf-p="([^"]*)"[^>]*>(?:<!--[^>]*-->)*(\d+)/g)]
    expect(buttons.map(m => JSON.parse(m[1].replaceAll('&#34;', '"')))).toEqual([{ initial: 3 }, {}])
    // The second row renders the default all the same.
    expect(buttons.map(m => m[2])).toEqual(['3', '7'])
  })
})
