import { createFixture } from '../src/types'

/**
 * `b` is declared a string array, so the found element prints as text, which
 * no template computes from the const's name.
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
