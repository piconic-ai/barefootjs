import { createFixture } from '../src/types'

/** The child prop read site of `component-const-mapped-join-read`. */
export const fixture = createFixture({
  id: 'component-const-callback-method-child-prop',
  description: 'A component const running a callback array method feeds a child prop (#4159)',
  source: `
'use client'
function Kid(props: { n?: string }) {
  return <i>{props.n}</i>
}

export function ComponentConstCallbackMethodChildProp(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <div><Kid n={joined} /></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->y<!--/--></i></div>
  `,
})
