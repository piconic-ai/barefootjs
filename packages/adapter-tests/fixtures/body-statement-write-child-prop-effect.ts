import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-effect',
  description: 'Mutates a child input only in a client effect',
  source: `
'use client'
import { createEffect } from '@barefootjs/client'
function Child(props: { items: string[] }) { return <i>{props.items.length}</i> }
export function Parent() {
  const items = ['y']
  createEffect(() => { items.push('z') })
  return <div><Child items={items} /></div>
}
`,
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->1<!--/--></i></div>
  `,
})
