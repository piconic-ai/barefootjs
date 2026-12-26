/**
 * A one-name `entries()` row whose body calls a component: the callback still
 * declares the index its row path reads.
 */
import { describe, expect, test } from 'bun:test'
import { HonoAdapter } from '../adapter/hono-adapter'
import { renderHonoComponent } from '../test-render'

describe('entries() row bound to one name, with a component in a fragment', () => {
  test('renders on the server', async () => {
    const html = await renderHonoComponent({
      source: `
import { Child } from './child'
export function Rows({ items }: { items: string[] }) {
  return <ul>{items.entries().map(pair => <><Child text={pair[1]} /><b>{pair[0]}</b></>)}</ul>
}`,
      components: {
        './child.tsx': `export function Child({ text }: { text: string }) { return <i>{text}</i> }`,
      },
      componentName: 'Rows',
      adapter: new HonoAdapter(),
      props: { items: ['a', 'b'] },
    })
    const text = html.replace(/<!--.*?-->/g, '').replace(/<[^>]*>/g, '')
    expect(text).toBe('a0b1')
  })
})
