import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-reference-identity',
  description: 'Read a memo that compares a static mapped element by reference',
  escapes: [
    { kind: 'rewrite', fixture: 'strict-equality-reference-rewrite' },
    { kind: 'client-directive', fixture: 'component-const-render-reference-identity-client' },
  ],
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const ROWS = [1, 2]
export function Demo() {
  const values = ROWS.map(() => ROWS)
  const same = createMemo(() => values[0] === ROWS)
  return <p>{same() ? 'yes' : 'no'}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf-cond-start:s0-->yes<!--bf-cond-end:s0--></p>
  `,
})
