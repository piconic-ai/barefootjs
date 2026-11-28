import { createFixture } from '../src/types'

/**
 * A child component whose memo returns an object literal typed as a record: `createMemo<Record<string, number>>(() => ({ value: props.n * 2 }))`.
 */
export const fixture = createFixture({
  id: 'memo-object-body-record-type-child',
  description: 'A child memo returning an object literal typed as a record renders the member',
  componentName: 'MemoObjectBodyRecordTypeChild',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function Kid(props: { n: number }) {
  const dbl = createMemo<Record<string, number>>(() => ({ value: props.n * 2 }))
  return <i>{dbl().value}</i>
}
export function MemoObjectBodyRecordTypeChild() {
  return <div><Kid n={3} /><Kid n={4} /></div>
}
`,
  expectedHtml: `
    <div bf-s="test">
      <i bf-s="test_s0" bf="s1"><!--bf:s0-->6<!--/--></i>
      <i bf-s="test_s1" bf="s1"><!--bf:s0-->8<!--/--></i>
    </div>
  `,
})
