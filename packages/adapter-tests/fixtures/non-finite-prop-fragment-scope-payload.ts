import { createFixture } from '../src/types'

/**
 * The fragment-root twin of `non-finite-prop-hydration-payload`: a
 * fragment-rooted `"use client"` component has no root element for `bf-p`,
 * so its props travel as JSON in the `<!--bf-scope:id|{…}-->` comment. That
 * JSON is `JSON.stringify` of the props too: `Infinity`, `-Infinity` and
 * `NaN` are `null`, while the template still prints them as JS does.
 *
 * `expectedHtml` comparison strips the scope comments, so the payload is
 * asserted by the hydration payload conformance suite
 * (`src/hydration-payload-conformance.ts`).
 */
export const fixture = createFixture({
  id: 'non-finite-prop-fragment-scope-payload',
  description: 'A non-finite number prop is null in a fragment root\'s scope-comment payload',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function NonFinitePropFragmentScopePayload(props: { ratio: number; floor: number; score: number; count: number }) {
  const [on, setOn] = createSignal(false)
  return (
    <>
      <button data-on={on()} onClick={() => setOn(!on())}>{props.ratio}</button>
      <span>{props.floor}</span>
      <span>{props.score}</span>
      <span>{props.count}</span>
    </>
  )
}
`,
  props: { ratio: Infinity, floor: -Infinity, score: NaN, count: 2 },
  expectedHtml: `
    <button bf="s1" data-on="false"><!--bf:s0-->Infinity<!--/--></button>
    <span bf="s3"><!--bf:s2-->-Infinity<!--/--></span>
    <span bf="s5"><!--bf:s4-->NaN<!--/--></span>
    <span bf="s7"><!--bf:s6-->2<!--/--></span>
  `,
})
