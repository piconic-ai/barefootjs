import { createFixture } from '../src/types'

/**
 * A three-way if / else-if / else conditional-return chain. The
 * two-branch form is pinned by `if-statement`; the else-if link is a
 * distinct IRIfStatement shape (alternate is itself a conditional).
 */
export const fixture = createFixture({
  id: 'else-if-chain',
  description: 'if / else-if / else conditional returns pick the right branch',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function ElseIfChain(props: { level?: string }) {
  const [count, setCount] = createSignal(0)
  if (props.level === 'high') {
    return <strong>high:{count()}</strong>
  } else if (props.level === 'mid') {
    return <em>mid:{count()}</em>
  }
  return <span>low:{count()}</span>
}
`,
  props: { level: 'mid' },
  // Branch selection parity per level value.
  dataPoints: [
    { name: 'high', props: { level: 'high' } },
    { name: 'absent', props: {} },
    { name: 'empty-level', props: { level: '' } },
  ],
  expectedHtml: `
    <em bf-s="test" bf="s3">mid:<!--bf:s2-->0<!--/--></em>
  `,
})
