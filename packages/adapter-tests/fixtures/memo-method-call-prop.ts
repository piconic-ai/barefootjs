import { createFixture } from '../src/types'

/**
 * The full repro of #4050: `createMemo(() => props.x.localeCompare('m'))`
 * read in text. No template lowers `localeCompare`, so the memo used to
 * render empty (or `0` on Go) where Hono renders `1`.
 */
export const fixture = createFixture({
  id: 'memo-method-call-prop',
  description: 'A memo calling a method outside the catalogue on a string prop renders the result (#4050)',
  escapes: [{ kind: 'client-directive', fixture: 'memo-method-call-prop-client' }],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function MemoMethodCallProp(props: { x: string }) {
  const after = createMemo(() => props.x.localeCompare('m'))
  return <p>{after()}</p>
}
`,
  props: { x: 'q' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->1<!--/--></p>
  `,
})
