import { createFixture } from '../src/types'

/**
 * A component without `"use client"` is rendered on the server and never
 * runs in the browser, so none of its props are serialized: no `bf-r`, no
 * `bf-p`. `token` is only the input of a server-side computation and
 * `user.email` is never rendered; neither value may occur in the HTML.
 * `expectedHtml` is compared with `bf-r` / `bf-p` erased, so `exposure`
 * carries the contract.
 */
export const fixture = createFixture({
  id: 'server-component-props',
  description: 'A no-directive component serializes none of its props',
  source: `
type User = { name: string; email: string }
export function Row({ token, user, debug }: { token: string; user: User; debug?: boolean }) {
  const sig = token.length
  if (debug) console.log(user)
  return <p data-sig={sig}>{user.name}</p>
}
`,
  componentName: 'Row',
  props: { token: 'tok_4100_SECRET', user: { name: 'Ada', email: 'ada@example.test' }, debug: false },
  exposure: {
    roots: [],
    absent: ['tok_4100_SECRET', 'ada@example.test'],
  },
  expectedHtml: `
    <p bf-s="test" bf="s1" data-sig="15"><!--bf:s0-->Ada<!--/--></p>
  `,
})
