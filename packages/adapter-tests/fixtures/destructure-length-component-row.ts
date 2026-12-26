import { createFixture } from '../src/types'

/**
 * A destructured `length` passed to a component that is the loop row itself
 * (sibling of `destructure-length-in-map`), as the row's key too, over
 * string and array rows. A component nested in the row's element is in
 * `destructure-length-row-sources`.
 */
export const fixture = createFixture({
  id: 'destructure-length-component-row',
  description: 'Destructured { length } passed to a component that is the loop row',
  source: `
'use client'
function Count(props: { n: number }) {
  return <li>{props.n}</li>
}

export function LengthRows(props: { words: string[]; pairs: string[][] }) {
  return (
    <div>
      <ul>
        {props.words.map(({ length }) => <Count key={length} n={length} />)}
      </ul>
      <ol>
        {props.pairs.map(({ length }, i) => <Count key={i} n={length} />)}
      </ol>
    </div>
  )
}
`,
  props: { words: ['abc', 'd'], pairs: [['x', 'y'], []] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li bf-s="Count_*" bf="s1" data-key="3"><!--bf:s0-->3<!--/--></li>
        <li bf-s="Count_*" bf="s1" data-key="1"><!--bf:s0-->1<!--/--></li>
      </ul>
      <ol bf="s3">
        <li bf-s="Count_*" bf="s1" data-key="0"><!--bf:s0-->2<!--/--></li>
        <li bf-s="Count_*" bf="s1" data-key="1"><!--bf:s0-->0<!--/--></li>
      </ol>
    </div>
  `,
})
