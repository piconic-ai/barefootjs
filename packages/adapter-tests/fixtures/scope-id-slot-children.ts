import { createFixture } from '../src/types'

/**
 * Scope-id corpus (`spec/scope-ids.md`, `scope-id-cross-adapter.test.ts`):
 * a host with static client children. Each call is a child position: the
 * host's slot scope (`__bfScope`) and no loop around it. Two calls of one
 * component and a call of another tell the parent-scope, name and
 * occurrence fields of the hash input apart.
 */
export const fixture = createFixture({
  id: 'scope-id-slot-children',
  description: 'A client host with static client children gets one position-derived scope id per call',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Note } from './note'
import { Mark } from './mark'
export function SlotChildren() {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Note label="a" />
      <Note label="b" />
      <Mark />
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
    './mark.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Mark() {
  const [on, setOn] = createSignal(false)
  return <i onClick={() => setOn(v => !v)}>{on() ? 'on' : 'off'}</i>
}
`,
  },
  componentName: 'SlotChildren',
  expectedHtml: `
    <div bf-s="test" bf="s3" data-open="n">
      <button bf-s="test_s0" bf="s2"><!--bf:s0-->a<!--/--><!--bf:s1-->0<!--/--></button>
      <button bf-s="test_s1" bf="s2"><!--bf:s0-->b<!--/--><!--bf:s1-->0<!--/--></button>
      <i bf-s="test_s2" bf="s1"><!--bf-cond-start:s0-->off<!--bf-cond-end:s0--></i>
    </div>
  `,
})
