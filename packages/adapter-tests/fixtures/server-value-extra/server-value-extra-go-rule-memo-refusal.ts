import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-memo-refusal',
  description: 'A server-read memo constructor value',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  const value = createMemo(() => props.word.split('-').length)
  return <p>{value()}</p>
}
`,
  props: { word: 'first-second', key: 'b' },
  escapes: [{ kind: 'client-directive', fixture: 'server-value-extra-go-rule-memo-refusal-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->2<!--/--></p>
  `,
})
