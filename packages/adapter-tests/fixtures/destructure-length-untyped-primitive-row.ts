import { createFixture } from '../src/types'

/**
 * A destructured `length` off `any` rows that hold numbers and booleans. JS
 * reads `undefined`, which renders nothing; a runtime that measures the
 * printed value would invent a length (`12` gives `2`).
 */
export const fixture = createFixture({
  id: 'destructure-length-untyped-primitive-row',
  description: 'Destructured { length } of numbers and booleans in an any[] prop',
  source: `
export function PrimitiveRows(props: { rows: any[] }) {
  return (
    <ul>
      {props.rows.map(({ length }, i) => <li key={i}>{length}</li>)}
    </ul>
  )
}
`,
  props: { rows: [12, true, false, 1.5] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0--><!--/--></li>
      <li data-key="1"><!--bf:s0--><!--/--></li>
      <li data-key="2"><!--bf:s0--><!--/--></li>
      <li data-key="3"><!--bf:s0--><!--/--></li>
    </ul>
  `,
})
