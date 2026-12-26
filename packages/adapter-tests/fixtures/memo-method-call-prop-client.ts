import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-method-call-prop-client',
  description: 'The client-directive escape of memo method call prop',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoMethodCallPropClient(props: { x: string }) {
  const after = createMemo(() => props.x.localeCompare('m'))
  return <p>{/* @client */ after()}</p>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
