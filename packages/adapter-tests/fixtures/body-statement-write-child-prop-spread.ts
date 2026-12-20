import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-spread',
  description: 'A computed child attribute is evaluated before a static spread overwrites it',
  source: `
'use client'
function SpreadChild(props: { label: string }) {
  return <i>{props.label}</i>
}
export function SpreadChildParent(props: { items: { name: string }[] }) {
  props.items.push({ name: 'second' })
  return <div><SpreadChild label={props.items[1].name} {...{ label: 'ok' }} /></div>
}
`,
  props: { items: [{ name: 'first' }] },
  escapes: [{ kind: 'client-directive', fixture: 'body-statement-write-child-prop-spread-client' }],
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0" bf="s1"><!--bf:s0-->ok<!--/--></i></div>
  `,
})
