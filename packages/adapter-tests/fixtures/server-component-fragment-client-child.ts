import { createFixture } from '../src/types'

/**
 * A `"use client"` component that returns a fragment has no element of its
 * own, so under a component without the directive its hydration root is the
 * scope comment, and its props ride in that comment
 * (`<!--bf-scope:Badge_x|{…}-->`). Two things follow for the payload:
 *
 *   - the child marker `|h=…|m=…` is read by position, so a prop value that
 *     holds `|h=` does not turn the root into a child nobody initializes;
 *   - nothing is decoded inside an HTML comment and `-->` ends it, so the
 *     JSON is written with `<` and `>` escaped and a value cannot cut the
 *     payload short or leave the comment as markup.
 *
 * `expectedHtml` is compared with the payload erased, so `exposure` carries
 * both: the root's props parse back to exactly what was passed.
 */
export const fixture = createFixture({
  id: 'server-component-fragment-client-child',
  description: 'A fragment-rooted client child of a no-directive component is a comment-scope root with its own props',
  source: `
import { Badge } from './badge'
type User = { name: string; email: string }
export function Profile({ token, user }: { token: string; user: User }) {
  return (
    <section data-sig={token.length}>
      <Badge label={user.name} />
    </section>
  )
}
`,
  components: {
    './badge.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Badge({ label }: { label: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <>
      <button onClick={() => setOpen(v => !v)}>{label}</button>
      <i data-open={open() ? 'y' : 'n'}></i>
    </>
  )
}
`,
  },
  componentName: 'Profile',
  props: { token: 'tok_4100_SECRET', user: { name: 'A|h=x|m=y-->da<b>', email: 'ada@example.test' } },
  exposure: {
    roots: [{ scope: 'Badge_*', props: { label: 'A|h=x|m=y-->da<b>' } }],
    absent: ['tok_4100_SECRET', 'ada@example.test'],
  },
  expectedHtml: `
    <section bf-s="test" bf="s1" data-sig="15">
      <button bf="s1"><!--bf:s0-->A|h=x|m=y--&gt;da&lt;b&gt;<!--/--></button>
      <i bf="s2" data-open="n"></i>
    </section>
  `,
})
