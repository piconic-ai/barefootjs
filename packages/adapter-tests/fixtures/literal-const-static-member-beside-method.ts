import { createFixture } from '../src/types'

/**
 * The static entries of a literal const object whose other entries no
 * template can read (`literal-const-method-shorthand-text`,
 * `component-const-callback-unreadable-read`) still render.
 */
export const fixture = createFixture({
  id: 'literal-const-static-member-beside-method',
  description: 'A static entry beside a shorthand method or an unreadable callback renders its value (#4159)',
  source: `
'use client'
export function LiteralConstStaticMemberBesideMethod(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { label: 'l', size: 2, count() { return b.length } }
  const record = { first: b.map(([c]) => c).join(''), label: 'r' }
  return <p>{api.label}{api.size}{record.label}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s3"><!--bf:s0-->l<!--/--><!--bf:s1-->2<!--/--><!--bf:s2-->r<!--/--></p>
  `,
})
