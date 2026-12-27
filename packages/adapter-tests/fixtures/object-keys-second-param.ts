import { createFixture } from '../src/types'

/**
 * A second `.map()` param beside an `Object.keys()` one, unread: the first
 * stays the key.
 */
export const fixture = createFixture({
  id: 'object-keys-second-param',
  description: 'Object.keys() rows with an unread second param render the key',
  source: `
export function KeyRows(props: { rows: Record<string, string> }) {
  return (
    <ul>
      {Object.keys(props.rows).map((k, _i) => <li key={k}>{k}</li>)}
    </ul>
  )
}
`,
  props: { rows: { a: 'x', b: 'y' } },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="a"><!--bf:s0-->a<!--/--></li>
      <li data-key="b"><!--bf:s0-->b<!--/--></li>
    </ul>
  `,
})
