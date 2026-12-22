import { createFixture } from '../src/types'

/** The attribute read site of `component-const-mapped-join-read`. */
export const fixture = createFixture({
  id: 'component-const-callback-method-attribute',
  description: 'A component const running a callback array method renders in an attribute (#4159)',
  source: `
'use client'
export function ComponentConstCallbackMethodAttribute(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return <p title={joined}>x</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s0" title="y">x</p>
  `,
})
