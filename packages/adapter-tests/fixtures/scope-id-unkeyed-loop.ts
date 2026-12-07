import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a loop whose rows are fragments, so no element carries a
 * key (a row whose root is a component needs one, BF023). The client child
 * is not the row's direct root, so, like any hosted child written inside a
 * row, it takes the loop's slot scope as its `bf-s` (`Host_xxxxxx_s0`, the
 * same in every row) and the host tells the rows apart.
 */
export const fixture = createFixture({
  id: 'scope-id-unkeyed-loop',
  description: 'A client child in a fragment row of a loop with no key takes the loop\'s slot scope',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function UnkeyedLoop({ labels }: { labels: string[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {labels.map(label => <><Note label={label} /></>)}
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
  componentName: 'UnkeyedLoop',
  props: { labels: ['x', 'y', 'z'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="test_s0" bf="s2"><!--bf:s0-->x<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="test_s0" bf="s2"><!--bf:s0-->y<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="test_s0" bf="s2"><!--bf:s0-->z<!--/--><!--bf:s1-->0<!--/--></li>
    </ul>
  `,
})
