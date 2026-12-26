import { createFixture } from '../src/types'

/**
 * A `.map()` callback that destructures each value of `Object.values(o)`.
 * `object-values-named-row` names the row instead.
 */
export const fixture = createFixture({
  id: 'object-values-destructured-row',
  description: 'Destructured rows over Object.values()',
  escapes: [{ kind: 'rewrite', fixture: 'object-values-named-row' }],
  source: `
export function ValueRows(props: { rows: Record<string, { name: string }> }) {
  return (
    <ul>
      {Object.values(props.rows).map(({ name }) => <li key={name}>{name}</li>)}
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
