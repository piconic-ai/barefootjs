import { createFixture } from '../src/types'

/** Keep the JavaScript result as the contract for this shared BF101 refusal. */
export const fixture = createFixture({
  id: 'body-statement-write-child-prop',
  description: 'A binding a body statement writes, handed to a child as a prop, renders the written value',
  source: `
'use client'
function BodyStatementWriteChild(props: { items: string[] }) {
  return <i>{props.items.length}</i>
}
export function BodyStatementWriteChildProp() {
  const items = ['y']
  items.push('z')
  return <div><BodyStatementWriteChild items={items} /></div>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'body-statement-write-child-prop-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->2<!--/--></i></div>
  `,
})
