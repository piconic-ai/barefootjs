import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a loop inside a loop. The row path holds the key of
 * every loop around the call (`1:g1` + `1:t`), so the same inner key in two
 * groups gives two ids. Keying only the innermost row would repeat them.
 */
export const fixture = createFixture({
  id: 'scope-id-nested-loops',
  description: 'The row path of a loop inside a loop holds the key of both rows',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
type Group = { id: string; tags: { id: string; label: string }[] }
export function NestedLoops({ groups }: { groups: Group[] }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      {groups.map(group => (
        <section key={group.id}>
          {group.tags.map(tag => <Note key={tag.id} label={tag.label} />)}
        </section>
      ))}
    </div>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Note({ label }: { label: string }) {
  const [n, setN] = createSignal(0)
  return <span onClick={() => setN(v => v + 1)}>{label}{n()}</span>
}
`,
  },
  componentName: 'NestedLoops',
  props: {
    groups: [
      { id: 'g1', tags: [{ id: 't', label: 'a' }, { id: 'u', label: 'b' }] },
      { id: 'g2', tags: [{ id: 't', label: 'c' }] },
    ],
  },
  expectedHtml: `
    <div bf-s="test" bf="s2" data-open="n">
      <section bf="s1" data-key="g1">
        <span bf-s="Note_*" bf="s2" data-key="t"><!--bf:s0-->a<!--/--><!--bf:s1-->0<!--/--></span>
        <span bf-s="Note_*" bf="s2" data-key="u"><!--bf:s0-->b<!--/--><!--bf:s1-->0<!--/--></span>
      </section>
      <section bf="s1" data-key="g2"><span bf-s="Note_*" bf="s2" data-key="t"><!--bf:s0-->c<!--/--><!--bf:s1-->0<!--/--></span></section>
    </div>
  `,
})
