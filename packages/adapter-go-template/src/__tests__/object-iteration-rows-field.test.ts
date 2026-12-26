/**
 * A component loop over a record ranges over the map when its rows field is
 * empty, and over the field when the caller filled it. Every other source
 * keeps the field alone. What the map's rows render is the
 * `object-iteration-component-rows` fixture.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'
import { GoNotAvailableError, renderGoTemplateComponent } from '../test-render'

function compile(type: string, rows: string) {
  const source = `'use client'
import { createSignal } from '@barefootjs/client'
import { Row } from './row'
export function Rows({ data }: { data: ${type} }) {
  const [sig] = createSignal<${type}>(data)
  return <ul>{${rows}.map(v => <Row key={v} label={v} />)}</ul>
}`
  const adapter = new GoTemplateAdapter()
  const result = compileJSX(source, 'Rows.tsx', { adapter, siblingTemplatesRegistered: true, outputIR: true })
  const ir = JSON.parse(result.files.find(f => f.type === 'ir')!.content)
  const template = result.files.find(f => f.path.endsWith('.tmpl'))!.content
  return { template, types: adapter.generateTypes(ir) }
}

describe('object iteration over component rows', () => {
  test.each(['Object.keys(data)', 'Object.values(data)', 'Object.values(sig())'])(
    'a record: %s keeps the rows field and falls back to the map',
    rows => {
      const { template, types } = compile('Record<string, string>', rows)
      expect(template).toContain('{{if .Rows}}')
      expect(types).toMatch(/Rows +\[\]RowProps/)
    },
  )

  test.each(['Object.keys(data)', 'Object.values(data)', 'Object.values(sig())'])(
    'an array: %s ranges over the rows field alone',
    rows => {
      const { template } = compile('string[]', rows)
      expect(template).toContain('.Rows')
      expect(template).not.toContain('{{if .Rows}}')
    },
  )

  test('Object.values of an array signal renders a row that loops over its own child', async () => {
    try {
      const html = await renderGoTemplateComponent({
        source: `'use client'
import { createSignal } from '@barefootjs/client'
import { Row } from './row'
export function Rows({ items }: { items: { n: string; tags: string[] }[] }) {
  const [objs] = createSignal(items)
  return <ul>{Object.values(objs()).map(o => <Row key={o.n} label={o.n} tags={o.tags} />)}</ul>
}`,
        adapter: new GoTemplateAdapter(),
        props: { items: [{ n: 'a', tags: ['t'] }] },
        components: {
          './row': `export function Tag({ name }: { name: string }) { return <b>{name}</b> }
export function Row({ label, tags }: { label: string; tags: string[] }) {
  return <li>{label}{tags.map(t => <Tag key={t} name={t} />)}</li>
}`,
        },
      })
      expect(html).toContain('data-key="t"')
    } catch (error) {
      if (!(error instanceof GoNotAvailableError)) throw error
    }
  })
})
