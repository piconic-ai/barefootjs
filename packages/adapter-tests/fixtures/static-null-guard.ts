import { createFixture } from '../src/types'
/**
 * A static `if (c) return null` guard renders nothing: an empty scope pair
 * around `<!--bf-empty-->` (spec/compiler.md "Empty scopes"). The values
 * discriminate where a template language's truthiness differs from JS (an
 * empty array renders, `0` does not) and cover a destructuring default, a
 * renamed prop, a comparison, a chain of two guards, and JSX branches that
 * end in `return null`.
 */
export const fixture = createFixture({
  id: 'static-null-guard',
  description: 'A static `if (c) return null` guard renders nothing',
  source: `
'use client'
import { A } from './a'
import { Note } from './note'
import { Pick } from './pick'
export function StaticNullGuard() {
  const empty: string[] = []
  return (
    <div>
      <A name="arr-empty" items={empty} />
      <A name="arr-omitted" />
      <A name="obj" user={{ n: 'u' }} />
      <A name="dflt" />
      <A name="renamed" kind="x" />
      <A name="zero" count={0} />
      <Note text="kept" kind="info" />
      <Note text="" kind="info" />
      <Note text="muted" kind="off" />
      <Pick kind="a" />
      <Pick kind="b" />
      <Pick kind="c" />
    </div>
  )
}
`,
  components: {
    './pick.tsx': `
'use client'
export function Pick(props: { kind: string }) {
  if (props.kind === 'a') return <var>a</var>
  if (props.kind === 'b') return <kbd>b</kbd>
  return null
}
`,
    './note.tsx': `
'use client'
export function Note(props: { text: string; kind: string }) {
  if (!props.text) {
    return null
  }
  if (props.kind === 'off') return null
  return <em>{props.text}</em>
}
`,
    './a.tsx': `
'use client'
import { B } from './b'
import { C } from './c'
import { D } from './d'
import { E } from './e'
export function A(props: { name: string; items?: string[]; user?: { n: string }; kind?: string; count?: number }) {
  return (
    <span>
      <B items={props.items} />
      <C user={props.user} />
      <D />
      <E count={props.count} />
    </span>
  )
}
`,
    './b.tsx': `
'use client'
export function B({ items }: { items?: string[] }) {
  if (!items) return null
  return <b>items</b>
}
`,
    './c.tsx': `
'use client'
export function C({ user }: { user?: { n: string } }) {
  if (!user) return null
  return <i>{user.n}</i>
}
`,
    './d.tsx': `
'use client'
export function D({ show = true }: { show?: boolean }) {
  if (!show) return null
  return <u>dflt</u>
}
`,
    './e.tsx': `
'use client'
export function E({ count: total }: { count?: number }) {
  if (!total) return null
  return <s>{total}</s>
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <span bf-s="test_s0">
        <b bf-s="test_s0_s0">items</b>
        <!--bf-empty-->
        <u bf-s="test_s0_s2">dflt</u>
        <!--bf-empty-->
      </span>
      <span bf-s="test_s1"><!--bf-empty--><!--bf-empty--><u bf-s="test_s1_s2">dflt</u><!--bf-empty--></span>
      <span bf-s="test_s2">
        <!--bf-empty-->
        <i bf-s="test_s2_s1" bf="s1"><!--bf:s0-->u<!--/--></i>
        <u bf-s="test_s2_s2">dflt</u>
        <!--bf-empty-->
      </span>
      <span bf-s="test_s3"><!--bf-empty--><!--bf-empty--><u bf-s="test_s3_s2">dflt</u><!--bf-empty--></span>
      <span bf-s="test_s4"><!--bf-empty--><!--bf-empty--><u bf-s="test_s4_s2">dflt</u><!--bf-empty--></span>
      <span bf-s="test_s5"><!--bf-empty--><!--bf-empty--><u bf-s="test_s5_s2">dflt</u><!--bf-empty--></span>
      <em bf-s="test_s6" bf="s1"><!--bf:s0-->kept<!--/--></em>
      <!--bf-empty-->
      <!--bf-empty-->
      <var bf-s="test_s9">a</var>
      <kbd bf-s="test_s10">b</kbd>
      <!--bf-empty-->
    </div>
  `,
})
