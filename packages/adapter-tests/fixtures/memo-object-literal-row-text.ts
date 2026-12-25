import { createFixture } from '../src/types'

/**
 * A row of an object memo's array printed whole: an object is no text.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-row-text',
  description: 'A row object of an object memo printed as text renders nothing',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralRowText() {
  const [a] = createSignal('v')
  const m = createMemo((): any => ({ rows: [{ id: a() }] }))
  return <ul>{m().rows.map((row: any) => <li key={row.id}>{row}</li>)}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s1"><li data-key="v"><!--bf:s0--><!--/--></li></ul>
  `,
})
