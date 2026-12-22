import { createFixture } from '../src/types'

/**
 * The full repro of #3981: two memos over one string prop, `createMemo(()
 * => typeof props.x)` and `createMemo(() => props.x.localeCompare('m'))`,
 * read side by side in text. No template lowers either body, so each used
 * to render empty (or `0` on Go) where Hono renders `string` and `1`. The
 * `typeof` half alone is `memo-typeof-prop`, the method half alone is
 * `memo-method-call-prop`.
 */
export const fixture = createFixture({
  id: 'memo-typeof-method-call-prop',
  description: 'Two memos over a string prop, one applying typeof and one calling a method outside the catalogue, render their values (#3981)',
  escapes: [{ kind: 'client-directive', fixture: 'memo-typeof-method-call-prop-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoTypeofMethodCallProp(props: { x: string }) {
  const kind = createMemo(() => typeof props.x)
  const after = createMemo(() => props.x.localeCompare('m'))
  return <p>{kind()}{after()}</p>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->string<!--/--><!--bf:s1-->1<!--/--></p>
  `,
})
