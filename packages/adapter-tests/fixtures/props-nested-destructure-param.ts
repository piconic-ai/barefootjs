import { createFixture } from '../src/types'

/**
 * JavaScript binds `x` to 1 in this parameter. The compiler refuses the
 * nested parameter pattern with BF101 instead of leaving `x` unbound.
 */
export const fixture = createFixture({
  id: 'props-nested-destructure-param',
  description: 'A nested props destructure in the parameter is refused',
  source: `
export function Note({ o: { x = 1 } = {} }: { o?: { x?: number } }) {
  return <b>{x}</b>
}
`,
  props: {},
  expectedHtml: `
    <b bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></b>
  `,
})
