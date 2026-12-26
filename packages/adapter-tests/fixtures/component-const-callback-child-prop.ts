import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-child-prop',
  description: 'A callback-computed component const handed to a child renders there',
  source: `
'use client'
function Kid(props: { label?: string }) {
  return <i>{props.label}</i>
}

export function ComponentConstCallbackChildProp(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <div><Kid label={joined} /></div>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'component-const-callback-child-prop-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->y<!--/--></i></div>
  `,
})
