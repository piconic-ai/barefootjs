import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-client',
  description: 'Defer the child call in body-statement-write-child-prop to the client',
  source: `
'use client'
function BodyStatementWriteChild(props: { items: string[] }) {
  return <i>{props.items.length}</i>
}
export function BodyStatementWriteChildProp() {
  const items = ['y']
  items.push('z')
  return <div>{/* @client */ items.length ? <BodyStatementWriteChild items={items} /> : null}</div>
}
`,
  expectedHtml: `
    <div bf-s="test"><!--bf-cond-start:s1--><!--bf-cond-end:s1--></div>
  `,
})
