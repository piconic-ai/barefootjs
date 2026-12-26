import { createFixture } from '../src/types'

/**
 * Object rows with a `length` field of their own (sibling of
 * `destructure-length-in-map`): the binding reads the field, whatever it
 * holds (a number, `0`, a string, an object destructured further, nothing),
 * not a count. A field spelled `Length` is another field.
 */
export const fixture = createFixture({
  id: 'destructure-length-object-row',
  description: 'Destructured { length } of object rows that have a length field',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

type Plank = { id: string; length: number }

export function LengthFields(props: { planks: Plank[] }) {
  const [sizes] = createSignal<{ length: string }[]>([{ length: '10cm' }, { length: '7' }])
  const [ropes] = createSignal<{ length: { unit: string; value: number } }[]>([
    { length: { unit: 'cm', value: 3 } },
  ])
  const [items] = createSignal<{ id: string; length?: number }[]>([{ id: 'a' }, { id: 'b', length: 4 }])
  const [boards] = createSignal<{ size: Record<string, number> }[]>([{ size: { length: 7 } }, { size: { Length: 9 } }])
  return (
    <div>
      <ul>
        {props.planks.map(({ id, length }) => (
          <li key={id} title={length}>{length}</li>
        ))}
      </ul>
      <ul>
        {sizes().map(({ length }) => (
          <li key={length}>{length}</li>
        ))}
      </ul>
      <ul>
        {ropes().map(({ length: { unit, value } }) => (
          <li key={unit}>{value}{unit}</li>
        ))}
      </ul>
      <ul>
        {items().map(({ id, length }) => (
          <li key={id} title={length}>{length}</li>
        ))}
      </ul>
      <ul>
        {boards().map(({ size: { length } }, i) => (
          <li key={i}>{length}</li>
        ))}
      </ul>
    </div>
  )
}
`,
  props: { planks: [{ id: 'a', length: 7 }, { id: 'b', length: 0 }] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s2">
        <li bf="s1" data-key="a" title="7"><!--bf:s0-->7<!--/--></li>
        <li bf="s1" data-key="b" title="0"><!--bf:s0-->0<!--/--></li>
      </ul>
      <ul bf="s4">
        <li data-key="10cm"><!--bf:s3-->10cm<!--/--></li>
        <li data-key="7"><!--bf:s3-->7<!--/--></li>
      </ul>
      <ul bf="s7"><li data-key="cm"><!--bf:s5-->3<!--/--><!--bf:s6-->cm<!--/--></li></ul>
      <ul bf="s10">
        <li bf="s9" data-key="a"><!--bf:s8--><!--/--></li>
        <li bf="s9" data-key="b" title="4"><!--bf:s8-->4<!--/--></li>
      </ul>
      <ul bf="s12">
        <li data-key="0"><!--bf:s11-->7<!--/--></li>
        <li data-key="1"><!--bf:s11--><!--/--></li>
      </ul>
    </div>
  `,
})
