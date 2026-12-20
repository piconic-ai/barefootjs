import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'body-statement-write-child-prop-spread-client',
  description: 'Defer the child call with the overwritten attribute to the client',
  source: `
'use client'
function SpreadChild(props: { label: string }) {
  return <i>{props.label}</i>
}
export function SpreadChildParent(props: { items: { name: string }[] }) {
  props.items.push({ name: 'second' })
  return <div>{/* @client */ props.items.length ? <SpreadChild label={props.items[1].name} {...{ label: 'ok' }} /> : null}</div>
}
`,
  props: { items: [{ name: 'first' }] },
  expectedHtml: `
    <div bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
