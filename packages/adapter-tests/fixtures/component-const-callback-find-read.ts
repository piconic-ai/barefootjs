import { createFixture } from '../src/types'

/**
 * The syntax does not say what kind of value `find()` returns, and one that
 * is a boolean prints nothing, so this read is not refused where the backend
 * renders an unbound name as empty.
 */
export const fixture = createFixture({
  id: 'component-const-callback-find-read',
  description: 'A component const holding a found element renders it as text',
  source: `
'use client'
export function ComponentConstCallbackFindRead(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const found = b.find(s => s !== '')
  return <p>{found}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'component-const-callback-find-read-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->y<!--/--></p>
  `,
})
