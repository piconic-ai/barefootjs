import { createFixture } from '../src/types'

/**
 * Scope-id corpus: two rows of one loop share a key, so two instances land
 * on one position. Their ids must still differ: the occurrence number `k`
 * advances for the second (`Note_<k=0>`, `Note_<k=1>`), which follows render
 * order.
 */
export const fixture = createFixture({
  id: 'scope-id-duplicate-keys',
  description: 'Two rows of one loop with the same key get ids told apart by the occurrence number',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function DuplicateKeys({ items }: { items: { id: string; label: string }[] }) {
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
  componentName: 'DuplicateKeys',
  props: {
    items: [
      { id: 'a', label: 'first' },
      { id: 'b', label: 'other' },
      { id: 'a', label: 'second' },
      { id: 'a', label: 'third' },
    ],
  },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="Note_*" bf="s2" data-key="a"><!--bf:s0-->first<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="b"><!--bf:s0-->other<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="a"><!--bf:s0-->second<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="a"><!--bf:s0-->third<!--/--><!--bf:s1-->0<!--/--></li>
    </ul>
  `,
})
