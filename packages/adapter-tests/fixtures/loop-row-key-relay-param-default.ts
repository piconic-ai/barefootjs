import { createFixture } from '../src/types'

/**
 * Keyed rows whose component takes the row key itself (`keyRelay`: it returns
 * another component, or a fragment that starts with one) and reads a
 * parameter prop with an array default through a component-scope const
 * (`{ tags = ['t'] }`, `const first = [tags[0], label]`). The client template
 * takes the row key beside its props and binds the prop with its default
 * once, so an omitted `tags` renders the default and each row keeps its key
 * where the server render puts it.
 */
export const fixture = createFixture({
  id: 'loop-row-key-relay-param-default',
  description: 'A key-relaying row component reading an array-defaulted parameter prop through a const renders the default and the row key',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
function Kid({ label }: { label?: string }) {
  return <b>{label}</b>
}
function Relay({ tags = ['t'], label }: { tags?: string[]; label?: string }) {
  const first = [tags[0], label]
  return <Kid label={first.join(':')} />
}
function FragRelay({ tags = ['u', 'v'], label }: { tags?: string[]; label?: string }) {
  const sizes = [tags.length, label]
  return (
    <>
      <Kid label={label} />
      <i>{sizes[0]}|{tags[1]}</i>
    </>
  )
}
export function Host(props: { items: string[] }) {
  const [items] = createSignal(props.items)
  return (
    <div>
      <ul>{items().map((x) => <Relay key={x} label={x} />)}</ul>
      <ol>{items().map((x) => <FragRelay key={x} label={x} />)}</ol>
      <p>{items().map((x) => <Relay key={x} label={x} tags={[x + '!']} />)}</p>
    </div>
  )
}
`,
  props: { items: ['a', 'b'] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <b bf-s="Relay_*_s0" bf="s1"><!--bf:s0-->t:a<!--/--></b>
        <b bf-s="Relay_*_s0" bf="s1"><!--bf:s0-->t:b<!--/--></b>
      </ul>
      <ol bf="s3">
        <b bf-s="FragRelay_*_s0" bf="s1"><!--bf:s0-->a<!--/--></b>
        <i bf="s3" data-key="a"><!--bf:s1-->2<!--/-->|<!--bf:s2-->v<!--/--></i>
        <b bf-s="FragRelay_*_s0" bf="s1"><!--bf:s0-->b<!--/--></b>
        <i bf="s3" data-key="b"><!--bf:s1-->2<!--/-->|<!--bf:s2-->v<!--/--></i>
      </ol>
      <p bf="s5">
        <b bf-s="Relay_*_s0" bf="s1"><!--bf:s0-->a!:a<!--/--></b>
        <b bf-s="Relay_*_s0" bf="s1"><!--bf:s0-->b!:b<!--/--></b>
      </p>
    </div>
  `,
})
