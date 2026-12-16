import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-signal-refusal-client',
  description: 'A client-only signal constructor value',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  const [value] = createSignal(props.word.split('-').length)
  return <p>{/* @client */ value()}</p>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
