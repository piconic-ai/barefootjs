import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'destructure-default-capitalized-children',
  description: 'A capitalized Children data prop keeps its raw and defaulted values',
  source: `
export function DestructureDefaultCapitalizedChildren(props: { Children?: string }) {
  const base = 'a'
  const { Children: value = base + 'b' } = props
  return <p>{value}|{props.Children ?? 'raw'}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->ab<!--/-->|<!--bf:s1-->raw<!--/--></p>
  `,
  dataPoints: [
    { name: 'provided', props: { Children: 'value' } },
    { name: 'empty', props: { Children: '' } },
  ],
})
