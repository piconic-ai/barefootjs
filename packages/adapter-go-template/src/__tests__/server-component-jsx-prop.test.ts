/**
 * JSX a server component passes to a `"use client"` component (#4100): the
 * server renders it into the document, and it is not part of the child's
 * hydration payload. An empty JSX slot stays out too, and an empty-string
 * data prop stays in. Rendered with real Go; the same source gives the same
 * payload on the other template adapters (`twig-empty-jsx-slot.test.ts`).
 */
import { describe, expect, test } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render'

const page = `
import { Card } from './card'
export function Page({ secret }: { secret: string }) {
  return (
    <main data-n={secret.length}>
      <Card title="T" note="" header={<b>{secret}</b>} empty={<></>}><i>kids</i></Card>
    </main>
  )
}
`
const card = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Card(props: { title: string; note?: string; header?: any; empty?: any; children?: any }) {
  const [open, setOpen] = createSignal(false)
  return (
    <section data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <h1>{props.header}</h1><u>{props.empty}</u><p>{props.title}{props.note}</p>{props.children}
    </section>
  )
}
`

describe('a JSX prop from a server component (#4100)', () => {
  test('is rendered, and stays out of the client child\'s bf-p', async () => {
    let html: string
    try {
      html = await renderGoTemplateComponent({
        source: page,
        components: { './card.tsx': card },
        adapter: new GoTemplateAdapter(),
        props: { secret: 'tok_SECRET' },
        componentName: 'Page',
      })
    } catch (err) {
      if (err instanceof GoNotAvailableError) return // Go toolchain not installed on this host
      throw err
    }
    const payload = html.match(/<section[^>]* bf-p="([^"]*)"/)
    expect(payload).not.toBeNull()
    expect(JSON.parse(payload![1].replaceAll('&#34;', '"'))).toEqual({ note: '', title: 'T' })
    // The markup itself is in the document, where the child placed it.
    expect(html).toContain('tok_SECRET<!--/--></b>')
    expect(html).toContain('<i>kids</i>')
    // The server component is no root.
    expect(html).toMatch(/^<main data-n="10" bf-s="test"\s+bf="/)
  })
})
