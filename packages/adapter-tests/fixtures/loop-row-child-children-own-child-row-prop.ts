import { createFixture } from '../src/types'

/**
 * A loop-row component that takes forwarded children AND a per-row prop it
 * hands to a component in its OWN template: `<Row n={item.n}><b>…</b></Row>`,
 * where `Row` renders `<RowCounter initial={n} />` and `RowCounter` seeds a
 * signal from it. The sibling `loop-row-child-children-nested-row-prop`
 * delivers the per-row value to a component inside the forwarded children;
 * here it has to reach a component the row child itself owns, one level
 * further down than the row. A backend that builds the row child's nested
 * component once per loop must still deliver this value row by row.
 */
export const fixture = createFixture({
  id: 'loop-row-child-children-own-child-row-prop',
  description:
    'A loop-row child with forwarded children passes a per-row prop to a component in its own template, which seeds a signal from it',
  source: `
'use client'
import { Row } from './row'
type Item = { id: string; label: string; n: number }
export function Page({ items }: { items: Item[] }) {
  return (
    <ul>
      {items.map(item => (
        <Row key={item.id} n={item.n}>
          <b>{item.label}</b>
        </Row>
      ))}
    </ul>
  )
}
`,
  components: {
    './row.tsx': `
'use client'
import { RowCounter } from './row-counter'
export function Row({ n, children }: { n: number; children?: any }) {
  return <li>{children}<RowCounter initial={n} /></li>
}
`,
    './row-counter.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function RowCounter(props: { initial: number; note?: string }) {
  const [count, setCount] = createSignal(props.initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}
`,
  },
  props: { items: [{ id: 'a', label: 'A', n: 3 }, { id: 'b', label: 'B', n: 5 }] },
  expectedHtml: `
    <ul bf-s="test" bf="s2">
      <li bf-s="Row_*" data-key="a">
        <b><!--bf:^s0-->A<!--/--></b>
        <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->3<!--/--></button>
      </li>
      <li bf-s="Row_*" data-key="b">
        <b><!--bf:^s0-->B<!--/--></b>
        <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->5<!--/--></button>
      </li>
    </ul>
  `,
})
