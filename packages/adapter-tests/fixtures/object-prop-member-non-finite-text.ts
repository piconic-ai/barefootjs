import { createFixture } from '../src/types'

/**
 * A non-finite number member of an object prop as a text child. JS prints
 * `Infinity`, `-Infinity` and `NaN`, as it does for a top-level number prop
 * (`non-finite-prop-hydration-payload`). The component is static, so there
 * is no hydration payload and only the printed text is compared.
 */
export const fixture = createFixture({
  id: 'object-prop-member-non-finite-text',
  description: 'A non-finite number member of an object prop prints as Infinity, -Infinity or NaN',
  source: `
export function ObjectPropMemberNonFiniteText(props: { range: { min: number; max: number; mean: number; step: number } }) {
  return (
    <p>
      <span>{props.range.min}</span>
      <span>{props.range.max}</span>
      <span>{props.range.mean}</span>
      <span>{props.range.step}</span>
    </p>
  )
}
`,
  props: { range: { min: -Infinity, max: Infinity, mean: NaN, step: 2 } },
  expectedHtml: `
    <p bf-s="test">
      <span bf="s1"><!--bf:s0-->-Infinity<!--/--></span>
      <span bf="s3"><!--bf:s2-->Infinity<!--/--></span>
      <span bf="s5"><!--bf:s4-->NaN<!--/--></span>
      <span bf="s7"><!--bf:s6-->2<!--/--></span>
    </p>
  `,
})
