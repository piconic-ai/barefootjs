import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-memo',
  description: 'Reads a mutated child input through a memo',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
function Child(props: { items: string[] }) { return <i>{props.items.length}</i> }
export function Parent() {
  const items = ['y']
  const derived = createMemo(() => items)
  items.push('z')
  return <div><Child items={derived()} /></div>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'body-statement-write-child-prop-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->2<!--/--></i></div>
  `,
})
