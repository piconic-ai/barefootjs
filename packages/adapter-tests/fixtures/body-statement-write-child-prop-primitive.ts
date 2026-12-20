import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-primitive',
  description: 'Reads a folded primitive reassignment through a child prop',
  source: `
'use client'
function Child(props: { n: number }) { return <i>{props.n}</i> }
export function Parent() {
  let n = 1
  n += 1
  return <div><Child n={n} /></div>
}
`,
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->2<!--/--></i></div>
  `,
})
