import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a row whose key is the empty string. The row path writes
 * the key as `<UTF-8 byte length>:<text>`, so it is `0:`, and the row still
 * carries `data-key=""` (the client reads the row's key from it).
 */
export const fixture = createFixture({
  id: 'scope-id-empty-row-key',
  description: 'A row whose key is the empty string keeps data-key and gets the same id on every adapter',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function EmptyRowKey({ texts }: { texts: string[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <ul data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {texts.map(text => <Note key={text} id={text} />)}
    </ul>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ id }: { id: string }) {
  const [n, setN] = createSignal(0)
  return <li onClick={() => setN(v => v + 1)}>{id}{n()}</li>
}
`,
  },
  componentName: 'EmptyRowKey',
  props: {
    texts: ['', 'x'],
  },
  expectedHtml: `
    <ul bf-s="test" bf="s1" data-open="n">
      <li bf-s="Note_*" bf="s2" data-key=""><!--bf:s0--><!--/--><!--bf:s1-->0<!--/--></li>
      <li bf-s="Note_*" bf="s2" data-key="x"><!--bf:s0-->x<!--/--><!--bf:s1-->0<!--/--></li>
    </ul>
  `,
})
