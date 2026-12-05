import { createFixture } from '../src/types'

/**
 * `loop-row-child-children-own-child-row-prop` at the other places a row
 * component can sit: the row of a loop nested in another loop's row, a row
 * whose prop is computed from the loop index, and a component inside
 * another row component's forwarded children. In each, `Row` hands the
 * per-row `n` to the `Leaf` in its own template, which seeds a signal from
 * it.
 */
export const fixture = createFixture({
  id: 'loop-row-child-own-child-row-prop-positions',
  description:
    'A row component passes a per-row prop to a component in its own template: in a nested loop, from the loop index, and inside forwarded children',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

function Leaf(props: { initial: number }) {
  const [count, setCount] = createSignal(props.initial)
  return <button onClick={() => setCount(c => c + 1)}>{count()}</button>
}

function Row({ n, children }: { n: number; children?: any }) {
  return <li>{children}<Leaf initial={n} /></li>
}

function Box({ children }: { children?: any }) {
  return <div class="box">{children}</div>
}

type Item = { id: string; n: number }
type Group = { name: string; rows: Item[] }
export function LoopRowChildOwnChildRowPropPositions({ groups, items }: { groups: Group[]; items: Item[] }) {
  return (
    <section>
      <div class="nested">
        {groups.map(g => (
          <ul key={g.name}>
            {g.rows.map(o => (
              <Row key={o.id} n={o.n}>
                <b>{o.id}</b>
              </Row>
            ))}
          </ul>
        ))}
      </div>
      <ul class="index">
        {items.map((o, i) => (
          <Row key={o.id} n={o.n + i}>
            <b>{o.id}</b>
          </Row>
        ))}
      </ul>
      <div class="forwarded">
        {items.map(o => (
          <Box key={o.id}>
            <Row n={o.n} />
          </Box>
        ))}
      </div>
    </section>
  )
}
`,
  props: {
    groups: [
      { name: 'x', rows: [{ id: 'a', n: 3 }, { id: 'b', n: 5 }] },
      { name: 'y', rows: [{ id: 'c', n: 7 }] },
    ],
    items: [{ id: 'p', n: 2 }, { id: 'q', n: 4 }],
  },
  expectedHtml: `
    <section bf-s="test">
      <div bf="s3" class="nested">
        <ul bf="s2" data-key="x">
          <li bf-s="Row_*" data-key="a">
            <b><!--bf:^s0-->a<!--/--></b>
            <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->3<!--/--></button>
          </li>
          <li bf-s="Row_*" data-key="b">
            <b><!--bf:^s0-->b<!--/--></b>
            <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->5<!--/--></button>
          </li>
        </ul>
        <ul bf="s2" data-key="y"><li bf-s="Row_*" data-key="c"><b><!--bf:^s0-->c<!--/--></b><button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->7<!--/--></button></li></ul>
      </div>
      <ul bf="s6" class="index">
        <li bf-s="Row_*" data-key="p">
          <b><!--bf:^s4-->p<!--/--></b>
          <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->2<!--/--></button>
        </li>
        <li bf-s="Row_*" data-key="q">
          <b><!--bf:^s4-->q<!--/--></b>
          <button bf-s="Row_*_s0" bf="s1"><!--bf:s0-->5<!--/--></button>
        </li>
      </ul>
      <div bf="s9" class="forwarded">
        <div bf-s="Box_*" class="box" data-key="p"><li bf-s="test_s7"><button bf-s="test_s7_s0" bf="s1"><!--bf:s0-->2<!--/--></button></li></div>
        <div bf-s="Box_*" class="box" data-key="q"><li bf-s="test_s7"><button bf-s="test_s7_s0" bf="s1"><!--bf:s0-->4<!--/--></button></li></div>
      </div>
    </section>
  `,
})
