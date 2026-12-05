import { createFixture } from '../src/types'

/**
 * A component without `"use client"` rendered in a `"use client"`
 * component's slot keeps its host link. Its scope id is the host's id plus
 * the slot (`test_s1`), so without `bf-h` the hydration walk would take it
 * for a second instance of the host and run the host's init on the child's
 * DOM. It is no root and serializes nothing. `expectedHtml` is compared with
 * `bf-h` / `bf-m` erased, so `exposure.hosted` carries the contract.
 */
export const fixture = createFixture({
  id: 'client-parent-server-child',
  description: 'A no-directive child in a client component slot keeps its host link and is no root',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Badge } from './badge'
export function Panel({ name }: { name: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Badge label={name} />
    </div>
  )
}
`,
  components: {
    './badge.tsx': `
export function Badge({ label }: { label: string }) {
  return <span class="badge">{label}</span>
}
`,
  },
  componentName: 'Panel',
  props: { name: 'Ada' },
  exposure: {
    roots: [{ scope: 'test', props: { name: 'Ada' } }],
    absent: [],
    hosted: [{ scope: 'test_s0', host: 'test', mount: 's0' }],
  },
  expectedHtml: `
    <div bf-s="test" bf="s1" data-open="n"><span bf-s="test_s0" bf="s1" class="badge"><!--bf:s0-->Ada<!--/--></span></div>
  `,
})
