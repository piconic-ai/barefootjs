import { createFixture } from '../src/types'

/**
 * A parameter prop with an array default (`{ d = ['y'] }`) read through a
 * component-scope const (`const one = [d]`), directly in markup, and through
 * a memo (`createMemo(() => d)`): JS binds the default once, so every read is
 * the same array and an omitted prop renders `same` twice. The client
 * template reads all three through its one binding of the prop. The template
 * adapters refuse the comparisons (BF101); the strict-equality twins show the
 * escape.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-identity-reads',
  description: 'A const read, a direct read and a memo read of a parameter prop with an array default see one array',
  escapes: [
    { kind: 'rewrite', fixture: 'strict-equality-reference-rewrite' },
    { kind: 'client-directive', fixture: 'strict-equality-reference-client' },
  ],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function DestructureDefaultParamInlinedConstIdentityReads({ d = ['y'] }: { d?: string[] }) {
  const one = [d]
  const echo = createMemo(() => d)
  return <p>{one[0] === d ? 'same' : 'different'}|{echo() === one[0] ? 'same' : 'different'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf-cond-start:s0-->same<!--bf-cond-end:s0-->|<!--bf-cond-start:s1-->same<!--bf-cond-end:s1--></p>
  `,
})
