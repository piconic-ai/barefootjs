import { createFixture } from '../src/types'

/**
 * A `"use client"` component inside an `<Async>` boundary of a component
 * without the directive. The streamed part is rendered by the server
 * component, so the client child is still its own hydration root with its
 * own props, and the parent's other props stay on the server. (The reference
 * streams the boundary through Hono `<Suspense>`; the children here resolve
 * synchronously, so every adapter renders them in place.)
 */
export const fixture = createFixture({
  id: 'server-component-async-client-child',
  description: 'A client child inside an Async boundary of a no-directive component is its own root',
  source: `
import { Async } from '@barefootjs/client'
import { Avatar } from './avatar'
type User = { name: string; email: string }
export function Profile({ token, user }: { token: string; user: User }) {
  return (
    <section data-sig={token.length}>
      <Async fallback={<p>Loading...</p>}>
        <Avatar name={user.name} />
      </Async>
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
