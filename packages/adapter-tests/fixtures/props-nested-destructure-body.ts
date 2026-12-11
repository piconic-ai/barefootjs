import { createFixture } from '../src/types'

/**
 * JavaScript binds `c` to 2 in this component body. The compiler refuses the
 * nested declaration pattern with BF101 instead of leaving `c` unbound.
 */
export const fixture = createFixture({
  id: 'props-nested-destructure-body',
  description: 'A nested props destructure in the component body is refused',
  source: `
export function Note(props: { o: { c: number } }) {
  const { o: { c } } = props
  return <b>{c}</b>
}
`,
  props: { o: { c: 2 } },
  expectedHtml: `
    <b bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></b>
  `,
})
