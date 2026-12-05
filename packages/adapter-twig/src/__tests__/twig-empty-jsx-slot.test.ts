/**
 * A server component passes an empty JSX slot to a client child (#4100).
 * Twig's `{% set x %}{% endset %}` yields a plain `''` for an empty body,
 * not a `Markup`, so the runtime could not tell the capture from an
 * empty-string data prop and wrote `{"children":"","header":""}` into the
 * child's `bf-p`. A server component's call now marks every capture as
 * markup. Compiled TSX through real PHP + Twig.
 */
import { test, expect } from 'bun:test'
import { TwigAdapter } from '../adapter'
import { renderTwigComponent, TwigNotAvailableError } from '../test-render'

const components = {
  './card.tsx': `
'use client'
export function Card({ title, note, header, children }: { title: string; note: string; header?: any; children?: any }) {
  return <section title={title} data-note={note}>{header}{children}</section>
}
`,
}

const SOURCE = `
import { Card } from './card'
export function Page() {
  return <main><Card title="T" note="" header={<></>}><></></Card></main>
}
`

test('an empty JSX slot stays out of bf-p; an empty-string data prop stays in', async () => {
  let html: string
  try {
    html = await renderTwigComponent({ source: SOURCE, adapter: new TwigAdapter(), components })
  } catch (err) {
    if (err instanceof TwigNotAvailableError) {
      console.log(`Skipping: ${err.message}`)
      return
    }
    throw err
  }
  expect(html).toContain(`bf-p='{&#34;note&#34;:&#34;&#34;,&#34;title&#34;:&#34;T&#34;}'`)
  expect(html).not.toContain('children')
  expect(html).not.toContain('header')
})
