import { createFixture } from '../src/types'

/**
 * A `.map()` callback that names each value of `Object.values(o)` and reads its
 * fields in the body: the escape of `object-values-destructured-row`.
 */
export const fixture = createFixture({
  id: 'object-values-named-row',
  description: 'Named rows over Object.values()',
  source: `
export function ValueRows(props: { rows: Record<string, { name: string }> }) {
  return (
    <ul>
      {Object.values(props.rows).map(row => <li key={row.name}>{row.name}</li>)}
    </ul>
  )
}
`,
  props: { rows: { a: { name: 'x' }, b: { name: 'y' } } },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="x"><!--bf:s0-->x<!--/--></li>
      <li data-key="y"><!--bf:s0-->y<!--/--></li>
    </ul>
  `,
})
