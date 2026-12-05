import { createFixture } from '../src/types'

/**
 * Two no-directive components below a `"use client"` one: `Panel` renders
 * `Card`, which renders `Badge`. Both inherit a scope id that starts with
 * the client component's id (`test_s0`, `test_s0_s0`), and the hydration
 * walk resolves a scope's component by that prefix. So both carry a host
 * link: `Card` from `Panel`, and `Badge` from `Card`, which passes its own
 * link on. Without the second link the walk would run `Panel`'s init on
 * the badge. `expectedHtml` is compared with `bf-h` / `bf-m` stripped, so
 * `exposure.hosted` carries the contract.
 */
export const fixture = createFixture({
  id: 'client-parent-server-grandchild',
  description: 'A no-directive component two levels below a client component keeps a host link',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Card } from './card'
export function Panel({ name }: { name: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Card label={name} />
    </div>
  )
}
`,
  components: {
    './card.tsx': `
import { Badge } from './badge'
export function Card({ label }: { label: string }) {
  return (
    <section>
      <Badge label={label} />
    </section>
  )
}
`,
    './badge.tsx': `
export function Badge({ label }: { label: string }) {
  return <span className="badge">{label}</span>
}
`,
  },
  componentName: 'Panel',
  props: { name: 'Ada' },
  exposure: {
    roots: [{ scope: 'test', props: { name: 'Ada' } }],
    absent: [],
    hosted: [
      { scope: 'test_s0', host: 'test', mount: 's0' },
      { scope: 'test_s0_s0', host: 'test_s0', mount: 's0' },
    ],
  },
  expectedHtml: `
    <div bf-s="test" bf="s1" data-open="n"><section bf-s="test_s0"><span bf-s="test_s0_s0" bf="s1" class="badge"><!--bf:s0-->Ada<!--/--></span></section></div>
  `,
})
