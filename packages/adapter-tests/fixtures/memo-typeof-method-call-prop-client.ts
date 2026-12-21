import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-typeof-method-call-prop-client',
  description: 'The client-directive escape of memo typeof method call prop',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeofMethodCallPropClient(props: { x: string }) {
  const kind = createMemo(() => typeof props.x)
  const after = createMemo(() => props.x.localeCompare('m'))
  return <p>{/* @client */ kind()}{/* @client */ after()}</p>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0--><!--/--><!--bf:s1--><!--/--></p>
  `,
})
