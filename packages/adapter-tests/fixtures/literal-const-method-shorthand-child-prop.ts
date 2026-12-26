import { createFixture } from '../src/types'

/**
 * The method-shorthand sibling of
 * `child-prop-literal-const-method-call`.
 */
export const fixture = createFixture({
  id: 'literal-const-method-shorthand-child-prop',
  description: 'A child prop fed by a literal const shorthand method renders the computed value',
  source: `
'use client'
function Kid(props: { n?: number }) {
  return <i>{props.n}</i>
}

export function LiteralConstMethodShorthandChildProp(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count() { return b.length } }
  return <div><Kid n={api.count()} /></div>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'literal-const-method-shorthand-child-prop-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->1<!--/--></i></div>
  `,
})
