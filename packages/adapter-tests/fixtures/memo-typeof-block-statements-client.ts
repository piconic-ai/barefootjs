import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'memo-typeof-block-statements-client',
  description: 'Defer the block memo computing a prop type to the client',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeofBlockStatements(props: { x: string }) {
  const kind = createMemo(() => {
    const t = typeof props.x
    return t
  })
  return <p>{/* @client */ kind()}</p>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
