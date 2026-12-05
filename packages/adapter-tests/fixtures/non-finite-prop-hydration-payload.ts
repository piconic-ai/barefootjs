import { createFixture } from '../src/types'

/**
 * A `"use client"` component given `Infinity`, `-Infinity` and `NaN` props.
 * The template prints each one as JS does (`Infinity` / `-Infinity` / `NaN`),
 * and the hydration payload (`bf-p`) is `JSON.stringify` of the props, where
 * a non-finite number is `null`. A finite sibling (`count`) rides along so
 * that only the non-finite values change.
 *
 * `expectedHtml` comparison strips `bf-p`, so the payload is asserted by the
 * hydration payload conformance suite (`src/hydration-payload-conformance.ts`).
 */
export const fixture = createFixture({
  id: 'non-finite-prop-hydration-payload',
  description: 'A non-finite number prop prints as JS does and is null in the bf-p hydration payload',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function NonFinitePropHydrationPayload(props: { ratio: number; floor: number; score: number; count: number }) {
  const [on, setOn] = createSignal(false)
  return (
    <button data-on={on()} onClick={() => setOn(!on())}>
      <span>{props.ratio}</span>
      <span>{props.floor}</span>
      <span>{props.score}</span>
      <span>{props.count}</span>
    </button>
  )
}
`,
  props: { ratio: Infinity, floor: -Infinity, score: NaN, count: 2 },
  expectedHtml: `
    <button bf-s="test" bf="s8" data-on="false">
      <span bf="s1"><!--bf:s0-->Infinity<!--/--></span>
      <span bf="s3"><!--bf:s2-->-Infinity<!--/--></span>
      <span bf="s5"><!--bf:s4-->NaN<!--/--></span>
      <span bf="s7"><!--bf:s6-->2<!--/--></span>
    </button>
  `,
})
