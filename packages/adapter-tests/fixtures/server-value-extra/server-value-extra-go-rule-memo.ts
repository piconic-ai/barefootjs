import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-memo',
  description: 'A server-read memo constructor value',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const labels = { a: 'first', b: 'second' }

export function Parent(props: { word: string; key: 'a' | 'b' }) {
  const value = createMemo(() => labels[props.key] ?? 'missing')
  return <p>{value()}</p>
}
`,
  props: { word: 'first-second', key: 'b' },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->second<!--/--></p>
  `,
})
