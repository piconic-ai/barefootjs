import { createFixture } from '../src/types'

/**
 * A `"use client"` component rendered by a component without the directive
 * is its own hydration root: it carries `bf-r` and a `bf-p` holding its own
 * props, evaluated on the server (`name` is `user.name`'s value). The parent
 * serializes nothing, so the rest of `user` and `token` never reach the
 * HTML. `expectedHtml` is compared with `bf-r` / `bf-p` erased, so
 * `exposure` carries the contract.
 */
export const fixture = createFixture({
  id: 'server-component-client-child',
  description: 'A client child of a no-directive component is its own root with its own props',
  source: `
import { Avatar } from './avatar'
type User = { name: string; email: string }
export function Profile({ token, user }: { token: string; user: User }) {
  return (
    <section data-sig={token.length}>
      <Avatar name={user.name} />
    </section>
  )
}
`,
  components: {
    './avatar.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Avatar({ name }: { name: string }) {
  const [open, setOpen] = createSignal(false)
  return <button data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>{name}</button>
}
`,
  },
  componentName: 'Profile',
  props: { token: 'tok_4100_SECRET', user: { name: 'Ada', email: 'ada@example.test' } },
  exposure: {
    roots: [{ scope: 'Avatar_*', props: { name: 'Ada' } }],
    absent: ['tok_4100_SECRET', 'ada@example.test'],
  },
  expectedHtml: `
    <section bf-s="test" bf="s1" data-sig="15"><button bf-s="Avatar_*" bf="s1" data-open="n"><!--bf:s0-->Ada<!--/--></button></section>
  `,
})
