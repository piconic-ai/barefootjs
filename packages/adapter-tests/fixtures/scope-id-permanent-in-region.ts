import { createFixture } from '../src/types'

/**
 * Scope-id corpus: a permanent node inside a region. An instance belongs to
 * the innermost unit around it, so the client child is in the permanent
 * unit (`~player`), not in the region (`.main`); a sibling of the node stays
 * in the region. The tag of the permanent unit is spelled after its key.
 */
export const fixture = createFixture({
  id: 'scope-id-permanent-in-region',
  description: 'A client child in a permanent node inside a region is in the permanent unit, a sibling is in the region',
  source: `
'use client'
import { createSignal, Region } from '@barefootjs/client'
import { Note } from './note'
export function PermanentInRegion() {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Region id="main">
        <div data-bf-permanent="player">
          <Note label="in" />
        </div>
        <Note label="out" />
      </Region>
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
  return <button onClick={() => setN(v => v + 1)}>{label}{n()}</button>
}
`,
  },
  componentName: 'PermanentInRegion',
  expectedHtml: `
    <div bf-s="test" bf="s2" data-open="n"><div bf-region="main"><div data-bf-permanent="player"><button bf-s="Note_*" bf="s2"><!--bf:s0-->in<!--/--><!--bf:s1-->0<!--/--></button></div><button bf-s="Note_*" bf="s2"><!--bf:s0-->out<!--/--><!--bf:s1-->0<!--/--></button></div></div>
  `,
})
