import { createFixture } from '../src/types'

/**
 * A component without the directive passes several JSX children to a
 * `"use client"` component. The children are rendered on the server, into
 * the client component's slot; none of them is data, so none reaches its
 * payload: a JSX value in an array is written as `null` (spec/compiler.md,
 * "What a server component sends to the browser"). The client child among
 * them is its own root with its own props.
 */
export const fixture = createFixture({
  id: 'server-component-client-child-jsx-children',
  description: 'JSX children a no-directive component passes to a client component are rendered, not serialized',
  source: `
import { Panel } from './panel'
import { Avatar } from './avatar'
type User = { name: string; email: string }
export function Profile({ token, user }: { token: string; user: User }) {
  return (
    <section data-sig={token.length}>
      <Panel title={user.name}>
        <p>{user.name}</p>
        <Avatar name={user.name} />
      </Panel>
    </section>
  )
}
`,
  components: {
    './panel.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Panel(props: { title: string; children?: any }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div data-open={open() ? 'y' : 'n'}>
      <button onClick={() => setOpen(v => !v)}>{props.title}</button>
      {props.children}
    </div>
  )
}
`,
    './avatar.tsx': `
'use client'
export function Avatar({ name }: { name: string }) {
  return <b>{name}</b>
}
`,
  },
  componentName: 'Profile',
  props: { token: 'tok_4100_SECRET', user: { name: 'Ada', email: 'ada@example.test' } },
  exposure: {
    roots: [
      { scope: 'Panel_*', props: { title: 'Ada', children: [null, null] } },
      { scope: 'Avatar_*', props: { name: 'Ada' } },
    ],
    absent: ['tok_4100_SECRET', 'ada@example.test'],
  },
  expectedHtml: `
    <section bf-s="test" bf="s4" data-sig="15"><div bf-s="Panel_*" bf="s2" data-open="n"><button bf="s1"><!--bf:s0-->Ada<!--/--></button><p bf="^s1"><!--bf:^s0-->Ada<!--/--></p><b bf-s="Avatar_*" bf="s1"><!--bf:s0-->Ada<!--/--></b></div></section>
  `,
})
