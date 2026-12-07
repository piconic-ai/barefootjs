import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a keyed loop of client children. The row path is the
 * row's key (`1:a`), so a row keeps its id when the rows are reordered, and
 * the loop's slot scope is the parent field of every row.
 */
export const fixture = createFixture({
  id: 'scope-id-keyed-loop',
  description: 'The rows of a keyed loop of client children are told apart by their key',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function KeyedLoop({ items }: { items: { id: string; label: string }[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {items.map(item => <Note key={item.id} label={item.label} />)}
    </ul>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <li onClick={() => setN(v => v + 1)}>{label}{n()}</li>
}
`,
  },
  componentName: 'KeyedLoop',
  props: {
    items: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ],
  },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="Note_*" bf="s2" data-key="a"><!--bf:s0-->A<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="b"><!--bf:s0-->B<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="c"><!--bf:s0-->C<!--/--><!--bf:s1-->0<!--/--></li>
    </ul>
  `,
})
