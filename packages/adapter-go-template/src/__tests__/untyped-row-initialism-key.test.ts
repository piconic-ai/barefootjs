/**
 * A callback over untyped rows reads each row's keys at run time. The rows are
 * maps keyed by Go field names, so `i.id` / `i.url` have to reach `ID` / `URL`.
 * Before, the predicate matched nothing and the element rendered empty.
 */
import { describe, test, expect } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent, GoNotAvailableError } from '../test-render'

const props = {
  items: [
    { id: 1, url: '/a', name: 'a' },
    { id: 2, url: '/b', name: 'b' },
  ],
}

async function render(expr: string, elementType: string): Promise<string | null> {
  const source = `export function C(props: { items: ${elementType}[] }) { return <div>{${expr}}</div> }`
  try {
    const html = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), props })
    return html.replace(/<!--[^>]*-->/g, '').replace(/<[^>]*>/g, '')
  } catch (err) {
    if (err instanceof GoNotAvailableError) return null
    throw err
  }
}

describe('initialism keys on untyped rows', () => {
  for (const [expr, elementType, want] of [
    ['props.items.find(i => i.id === 2)?.name', 'any', 'b'],
    ["props.items.find(i => i.url === '/b')?.name", 'unknown', 'b'],
    ['props.items.findLast(i => i.id === 1)?.name', 'Record<string, any>', 'a'],
    ['props.items.filter(i => i.id > 1).length', 'any', '1'],
    ['props.items.findIndex(i => i.id === 2)', 'object', '1'],
  ] as const) {
    test(`${expr} over ${elementType}[]`, async () => {
      const text = await render(expr, elementType)
      if (text === null) return
      expect(text).toBe(want)
    }, 60000)
  }
})
