import { createFixture } from '../src/types'

/**
 * Scope-id corpus: row keys whose text is not plain ASCII, holds a colon, or
 * is a number (the empty key is `scope-id-empty-row-key`). The row path writes each key as
 * `<UTF-8 byte length>:<text>`, so `é` is 2 bytes, `日本` is 6, `a:b` is not
 * split on its colon, and an integer key is its
 * decimal text (`10` is the row path `2:10`, the same as the string `'10'`,
 * which `scope-ids.json` pins; the two sit in separate loops here because a
 * loop over a `string | number` array has no Go type).
 */
export const fixture = createFixture({
  id: 'scope-id-row-key-shapes',
  description: 'Row keys with non-ASCII text, a colon and a number get the same ids on every adapter',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
export function RowKeyShapes({ texts, numbers }: { texts: string[]; numbers: number[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <ul>{texts.map(text => <Note key={text} id={text} />)}</ul>
      <ol>{numbers.map(n => <Note key={n} id={n} />)}</ol>
    </div>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ id }: { id: string | number }) {
  const [n, setN] = createSignal(0)
  return <li onClick={() => setN(v => v + 1)}>{id}{n()}</li>
}
`,
  },
  componentName: 'RowKeyShapes',
  props: {
    texts: ['é', '日本', 'a:b', '10', '😀'],
    numbers: [10, 7, 1000000],
  },
  expectedHtml: `
    <div bf-s="test" bf="s4" data-open="n">
      <ul bf="s1">
        <li bf-s="Note_*" bf="s2" data-key="é"><!--bf:s0-->é<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="日本"><!--bf:s0-->日本<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="a:b"><!--bf:s0-->a:b<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="10"><!--bf:s0-->10<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="😀"><!--bf:s0-->😀<!--/--><!--bf:s1-->0<!--/--></li>
      </ul>
      <ol bf="s3">
        <li bf-s="Note_*" bf="s2" data-key="10"><!--bf:s0-->10<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="7"><!--bf:s0-->7<!--/--><!--bf:s1-->0<!--/--></li>
        <li bf-s="Note_*" bf="s2" data-key="1000000"><!--bf:s0-->1000000<!--/--><!--bf:s1-->0<!--/--></li>
      </ol>
    </div>
  `,
})
