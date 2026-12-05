import { createFixture } from '../src/types'

/**
 * A component without `"use client"` that returns a fragment has no element
 * to carry `bf-s`, so its scope id rides on a comment pair
 * (`<!--bf-scope:test-->…<!--bf-/scope:test-->`). That comment is the
 * fragment's `bf-s`: it holds the id alone. The props payload a hydration
 * root writes after the id (`|{…}`) is not there, so
 * the values of `token` and `user` are absent from the HTML.
 * `expectedHtml` is compared with scope comments erased, so `exposure`
 * carries the contract.
 */
export const fixture = createFixture({
  id: 'server-component-fragment-root',
  description: 'A fragment-rooted no-directive component writes its scope comment without a props payload',
  source: `
type User = { name: string; email: string }
export function Row({ token, user, debug }: { token: string; user: User; debug?: boolean }) {
  return (
    <>
      <dt data-sig={token.length}>name</dt>
      <dd>{user.name}</dd>
    </>
  )
}
`,
  props: { token: 'tok_4100_SECRET', user: { name: 'Ada', email: 'ada@example.test' }, debug: false },
  exposure: {
    roots: [],
    absent: ['tok_4100_SECRET', 'ada@example.test'],
  },
  expectedHtml: `
    <dt bf="s0" data-sig="15">name</dt>
    <dd bf="s2"><!--bf:s1-->Ada<!--/--></dd>
  `,
})
