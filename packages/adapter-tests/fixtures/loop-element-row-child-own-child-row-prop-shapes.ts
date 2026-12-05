import { createFixture } from '../src/types'

/**
 * Sibling shapes of `loop-row-child-children-own-child-row-prop`, where the
 * row is a plain element and the component sits inside it, so it renders
 * from one instance built per slot rather than per row: an aliased
 * destructured prop (`{ n: amount }`), a body const computed from it and
 * handed on (`half`, a fraction for an odd `n`), a second hop of forwarding
 * (`Row` to `Mid` to `Leaf`), string and boolean values next to the number
 * (`''`, `0` and `false` on the middle row), and a memo over the seeded
 * signal at the far end.
 */
export const fixture = createFixture({
  id: 'loop-element-row-child-own-child-row-prop-shapes',
  description:
    'A component in an element loop row passes per-row props through two levels of its own nested components: aliased, via a body const, string/number/boolean',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'

function Leaf(props: { initial: number; tag: string; on: boolean }) {
  const [count, setCount] = createSignal(props.initial)
  const twice = createMemo(() => count() * 2)
  return <button data-tag={props.tag} data-on={props.on ? 'y' : 'n'} onClick={() => setCount(c => c + 1)}>{count()}/{twice()}</button>
}

function Mid({ start, tag, on }: { start: number; tag: string; on: boolean }) {
  return <span><Leaf initial={start} tag={tag} on={on} /></span>
}

function Row({ n: amount, tag, on }: { n: number; tag: string; on: boolean }) {
  const half = amount / 2
  return <p><Mid start={half} tag={tag} on={on} /></p>
}

type Item = { id: string; n: number; tag: string; on: boolean }
export function LoopElementRowChildOwnChildRowPropShapes({ items }: { items: Item[] }) {
  return (
    <div>
      {items.map(item => (
        <section key={item.id}>
          <Row n={item.n} tag={item.tag} on={item.on} />
        </section>
      ))}
    </div>
  )
}
`,
  props: {
    items: [
      { id: 'a', n: 3, tag: 'x', on: true },
      { id: 'b', n: 0, tag: '', on: false },
      { id: 'c', n: 5, tag: 'z', on: true },
    ],
  },
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <section data-key="a"><p bf-s="test_s0"><span bf-s="test_s0_s0"><button bf-s="test_s0_s0_s0" bf="s2" data-on="y" data-tag="x"><!--bf:s0-->1.5<!--/-->/<!--bf:s1-->3<!--/--></button></span></p></section>
      <section data-key="b"><p bf-s="test_s0"><span bf-s="test_s0_s0"><button bf-s="test_s0_s0_s0" bf="s2" data-on="n" data-tag=""><!--bf:s0-->0<!--/-->/<!--bf:s1-->0<!--/--></button></span></p></section>
      <section data-key="c"><p bf-s="test_s0"><span bf-s="test_s0_s0"><button bf-s="test_s0_s0_s0" bf="s2" data-on="y" data-tag="z"><!--bf:s0-->2.5<!--/-->/<!--bf:s1-->5<!--/--></button></span></p></section>
    </div>
  `,
})
