import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'map-destructured-object-body',
  description: 'A memo projects a destructured field through a returned object',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'

export function MapDestructuredObjectBody({ items }: { items: { id: string }[] }) {
  const [rows] = createSignal(items)
  const labels = createMemo(() => rows().map(({ id }) => ({ label: id })).map(r => r.label).join(','))
  return <div><span>{labels()}</span></div>
}
`,
  props: { items: [{ id: 'alpha' }, { id: 'beta' }] },
  expectedHtml: `
    <div bf-s="test"><span bf="s1"><!--bf:s0-->alpha,beta<!--/--></span></div>
  `,
})
