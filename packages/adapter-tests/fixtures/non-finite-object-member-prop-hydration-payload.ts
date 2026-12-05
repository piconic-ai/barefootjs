import { createFixture } from '../src/types'

/**
 * A non-finite number as a member of an object prop (`range.max`).
 * `JSON.stringify` writes `null` at every depth, so the `bf-p` payload is
 * `{"range":{"min":0,"max":null},"label":"load"}`. The template reads only
 * the finite member, so the fixture is about the payload alone; printing a
 * non-finite member is `object-prop-member-non-finite-text`.
 *
 * `expectedHtml` comparison strips `bf-p`, so the payload is asserted by the
 * hydration payload conformance suite (`src/hydration-payload-conformance.ts`).
 */
export const fixture = createFixture({
  id: 'non-finite-object-member-prop-hydration-payload',
  description: 'A non-finite number member of an object prop is null in the bf-p hydration payload',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function NonFiniteObjectMemberPropHydrationPayload(props: { range: { min: number; max: number }; label: string }) {
  const [on, setOn] = createSignal(false)
  return (
    <button data-on={on()} onClick={() => setOn(!on())}>
      <span>{props.label}</span>
      <span>{props.range.min}</span>
    </button>
  )
}
`,
  props: { range: { min: 0, max: Infinity }, label: 'load' },
  expectedHtml: `
    <button bf-s="test" bf="s4" data-on="false">
      <span bf="s1"><!--bf:s0-->load<!--/--></span>
      <span bf="s3"><!--bf:s2-->0<!--/--></span>
    </button>
  `,
})
