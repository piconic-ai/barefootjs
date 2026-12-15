import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-memo-refusal-client',
  description: 'A client-only memo constructor value',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  const value = createMemo(() => props.word.split('-').length)
  return <p>{/* @client */ value()}</p>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
