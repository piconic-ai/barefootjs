import { createFixture } from '../src/types'

/**
 * Item 2 of #3985: `<Kid n={api.count()} />` for
 * `const api = { count: () => b.length }`. Every template adapter refuses it
 * (BF101). The `[...b, 'z']` spread written in place of the call is
 * `destructure-default-spread-inline-child-prop`.
 */
export const fixture = createFixture({
  id: 'child-prop-literal-const-method-call',
  description: 'A child prop fed by a literal const method call renders the computed value (#3985)',
  source: `
'use client'
function Kid(props: { n?: number }) {
  return <i>{props.n}</i>
}

export function ChildPropLiteralConstMethodCall(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const api = { count: () => b.length }
  return <div><Kid n={api.count()} /></div>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'child-prop-literal-const-method-call-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->1<!--/--></i></div>
  `,
})
