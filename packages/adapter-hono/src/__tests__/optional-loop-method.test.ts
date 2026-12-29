/**
 * Hono SSR keeps the `?.` of a loop method: `items?.map(...)` renders no rows
 * while `items` is null or undefined, as the source does.
 */
import { describe, test, expect } from 'bun:test'
import { HonoAdapter } from '../adapter/hono-adapter'
import { renderHonoComponent } from '../test-render'

const row = '(i) => <li key={i}>{i}</li>'
const shapes: [string, string][] = [
  ['map', `items?.map(${row})`],
  ['filter', `items?.filter((i) => i).map(${row})`],
  ['sort', `items?.toSorted((a, b) => a.localeCompare(b)).map(${row})`],
  ['deep', `x?.items?.map(${row})`],
  ['flatMap', `items?.flatMap((i) => [<li key={i}>{i}</li>])`],
  ['entries', `items?.entries().map(([k, i]) => <li key={k}>{i}</li>)`],
  ['chain entries', `x?.items.entries().map(([k, i]) => <li key={k}>{i}</li>)`],
]

describe('Hono SSR of a loop method behind `?.`', () => {
  for (const [name, list] of shapes) {
    test(name, async () => {
      const source = `
        export function C({ items, x }: { items?: string[] | null; x?: { items?: string[] } | null }) {
          return <ul>{${list}}</ul>
        }
      `
      const adapter = new HonoAdapter()
      const empty = await renderHonoComponent({ source, adapter, props: { items: null, x: null } })
      expect(empty).not.toContain('<li')
      const full = await renderHonoComponent({ source, adapter, props: { items: ['a'], x: { items: ['a'] } } })
      expect(full).toContain('<li')
    })
  }
})
