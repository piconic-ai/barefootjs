import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-handler',
  description: 'Reads a mutated child input only in an event handler',
  source: `
'use client'
function Child(props: { items: string[] }) { return <button onClick={() => console.log(props.items.length)}>Count</button> }
export function Parent(props: { items: string[] }) {
  props.items.push('z')
  return <div><Child items={props.items} /></div>
}
`,
  props: { items: ['y'] },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s0">Count</button></div>
  `,
})
