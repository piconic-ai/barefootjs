import { createFixture } from '../src/types'

/**
 * Found while reading item 2 of #4016: a component const whose
 * initializer runs a callback array method on a prop, read in markup. The
 * inline `{b.map(s => s).join('')}` and the memo form render.
 */
export const fixture = createFixture({
  id: 'component-const-mapped-join-read',
  description: 'A component const mapping and joining a defaulted prop renders the joined text (#4016)',
  source: `
'use client'
export function ComponentConstMappedJoinRead(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <p>{joined}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'component-const-mapped-join-read-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->y<!--/--></p>
  `,
})
