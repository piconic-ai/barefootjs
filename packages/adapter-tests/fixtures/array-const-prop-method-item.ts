import { createFixture } from '../src/types'

/**
 * A component const array whose items are a string method and a length of
 * another const, read as a text child.
 */
export const fixture = createFixture({
  id: 'array-const-prop-method-item',
  description: 'An array const holding method results renders them one after another',
  source: `
'use client'
export function ArrayConstPropMethodItem(props: { s: string }) {
  const t = props.s
  const items = [t.trim(), t.length]
  return <p>{items}</p>
}
`,
  props: { s: ' ab ' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ab4<!--/--></p>
  `,
})
