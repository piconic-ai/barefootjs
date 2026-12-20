import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-event',
  description: 'Mutates a child input only in an event handler',
  source: `
'use client'
function Child(props: { items: string[] }) { return <i>{props.items.length}</i> }
export function Parent() {
  const items = ['y']
  return <div><button onClick={() => items.push('z')}><Child items={items} /></button></div>
}
`,
  expectedHtml: `
    <div bf-s="test"><button bf="s1"><i bf-s="test_s0" bf="s1"><!--bf:s0-->1<!--/--></i></button></div>
  `,
})
