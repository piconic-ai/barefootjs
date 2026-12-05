import { createFixture } from '../src/types'

/**
 * Non-finite numbers as array elements, one level below the props object.
 * `JSON.stringify` writes `null` at every depth, so the `bf-p` payload is
 * `{"samples":[1,null,null],"label":"load"}`; a marshal step that only
 * looks at top-level values would leave them.
 *
 * `expectedHtml` comparison strips `bf-p`, so the payload is asserted by the
 * hydration payload conformance suite (`src/hydration-payload-conformance.ts`).
 */
export const fixture = createFixture({
  id: 'non-finite-array-prop-hydration-payload',
  description: 'A non-finite number inside an array prop is null in the bf-p hydration payload',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function NonFiniteArrayPropHydrationPayload(props: { samples: number[]; label: string }) {
  const [on, setOn] = createSignal(false)
  return (
    <button data-on={on()} onClick={() => setOn(!on())}>
      <span>{props.label}</span>
      <span>{props.samples.length}</span>
    </button>
  )
}
`,
  props: { samples: [1, NaN, -Infinity], label: 'load' },
  expectedHtml: `
    <button bf-s="test" bf="s4" data-on="false">
      <span bf="s1"><!--bf:s0-->load<!--/--></span>
      <span bf="s3"><!--bf:s2-->3<!--/--></span>
    </button>
  `,
})
