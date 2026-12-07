import { createFixture } from '../src/types'

/**
 * A client child written inside a `data-bf-permanent` node (or that is the
 * node itself) is an independent root whose scope id carries the node's key
 * (spec/scope-ids.md "Ownership across units"). The node outlives the
 * component that rendered it, so nothing may link the two: no `bf-h`, a root
 * marker and a payload of its own. `expectedHtml` is compared with `bf-h`,
 * `bf-m`, `bf-r` and `bf-p` erased, so `exposure` carries the contract.
 */
export const fixture = createFixture({
  id: 'unit-permanent-child-independent-root',
  description: 'A client child inside a permanent node whose host is outside it is an independent root',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Counter } from './counter'
export function Dock() {
  const [open, setOpen] = createSignal(false)
  return (
    <section data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <div data-bf-permanent="dock">
        <Counter start={3} />
      </div>
    </section>
  )
}
`,
  components: {
    './counter.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter({ start }: { start: number }) {
  const [n, setN] = createSignal(start)
  return <button onClick={() => setN(v => v + 1)}>{n()}</button>
}
`,
  },
  componentName: 'Dock',
  exposure: {
    roots: [
      { scope: 'test' },
      { scope: 'Counter_*', props: { start: 3 } },
    ],
    absent: [],
    hosted: [],
  },
  expectedHtml: `
    <section bf-s="test" bf="s1" data-open="n"><div data-bf-permanent="dock"><button bf-s="Counter_*" bf="s1"><!--bf:s0-->3<!--/--></button></div></section>
  `,
})
