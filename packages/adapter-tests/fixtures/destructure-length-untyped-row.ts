import { createFixture } from '../src/types'

/**
 * A destructured `length` off strings and arrays the declared type does not
 * prove: the prop is `any[]`. JS reads their length.
 */
export const fixture = createFixture({
  id: 'destructure-length-untyped-row',
  description: 'Destructured { length } of strings and arrays in an any[] prop',
  source: `
export function UntypedRows(props: { rows: any[] }) {
  return (
    <ul>
      {props.rows.map(({ length }, i) => <li key={i}>{length}</li>)}
    </ul>
  )
}
`,
  props: { rows: ['abc', ['x', 'y']] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0-->3<!--/--></li>
      <li data-key="1"><!--bf:s0-->2<!--/--></li>
    </ul>
  `,
})
