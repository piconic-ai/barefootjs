import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a loop whose row is a component without the directive
 * that renders a client child. The row component takes its host's scope
 * instead of minting one, so it passes the row path on: the client child's
 * parent scope is the same in every row (`Host_xxxxxx_s0`) and the id is
 * told apart by the key of the row alone.
 */
export const fixture = createFixture({
  id: 'scope-id-loop-through-server-component',
  description: 'A server component in a loop passes the row path on to the client child it renders',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Row } from './row'
export function LoopThroughServerComponent({ items }: { items: { id: string; label: string }[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {items.map(item => <Row key={item.id} label={item.label} />)}
    </ul>
  )
}
`,
  components: {
    './row.tsx': `
import { Note } from './note'
export function Row({ label }: { label: string }) {
  return <li><Note label={label} /></li>
}
`,
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <b onClick={() => setN(v => v + 1)}>{label}{n()}</b>
}
`,
  },
  componentName: 'LoopThroughServerComponent',
  props: {
    items: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
  },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="test_s0" data-key="a"><b bf-s="Note_*" bf="s2"><!--bf:s0-->A<!--/--><!--bf:s1-->0<!--/--></b></li>
      <li bf-s="test_s0" data-key="b"><b bf-s="Note_*" bf="s2"><!--bf:s0-->B<!--/--><!--bf:s1-->0<!--/--></b></li>
    </ul>
  `,
})
