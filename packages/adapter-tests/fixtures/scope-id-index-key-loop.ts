import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a loop keyed by the row index (`key={i}`). The row path is
 * the index's decimal text (`1:0`, `1:1`, ...), the same text as an integer
 * key.
 */
export const fixture = createFixture({
  id: 'scope-id-index-key-loop',
  description: 'The rows of a loop keyed by the row index are told apart by the index',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function IndexKeyLoop({ labels }: { labels: string[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {labels.map((label, i) => <Note key={i} label={label} />)}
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
  componentName: 'IndexKeyLoop',
  props: { labels: ['x', 'y', 'z'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="Note_*" bf="s2" data-key="0"><!--bf:s0-->x<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="1"><!--bf:s0-->y<!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="2"><!--bf:s0-->z<!--/--><!--bf:s1-->0<!--/--></li>
    </ul>
  `,
})
