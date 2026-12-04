import { createFixture } from '../src/types'

/**
 * A keyed loop row passing its child an array literal built from the row
 * (`tags={[x + '!']}`) beside a plain row read (`label={x}`): each row renders the child with that array.
 */
export const fixture = createFixture({
  id: 'loop-row-array-literal-child-prop',
  description: 'A loop row passing an array literal built from the row as a child prop renders each row',
  source: `
'use client'
function Tags({ tags, label }: { tags: string[]; label: string }) {
  return <b>{label}:{tags[0]}</b>
}
export function Host(props: { items: string[] }) {
  return <p>{props.items.map((x) => <Tags key={x} label={x} tags={[x + '!']} />)}</p>
}
`,
  props: { items: ['a', 'b'] },
  expectedHtml: `
    <p bf-s="test" bf="s1">
      <b bf-s="Tags_*" bf="s2" data-key="a"><!--bf:s0-->a<!--/-->:<!--bf:s1-->a!<!--/--></b>
      <b bf-s="Tags_*" bf="s2" data-key="b"><!--bf:s0-->b<!--/-->:<!--bf:s1-->b!<!--/--></b>
    </p>
  `,
})
