import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-module-record-index-compare',
  description: 'Memo seed compares a dynamically indexed module record value with a string',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const DATA = { first: 'one', second: 'two' }
export function C(props: { key: 'first' | 'second' }) {
  const v = createMemo(() => DATA[props.key] === 'two' ? 'selected' : 'other')
  return <p>{v()}</p>
}
`,
  props: { key: 'second' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->selected<!--/--></p>
  `,
})
