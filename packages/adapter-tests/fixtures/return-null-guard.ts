import { createFixture } from '../src/types'
/**
 * `if (c) return null` before a single element (spec/compiler.md "`return
 * null` guards"): the component renders the element or nothing inside its
 * scope pair. The values discriminate where a template language's truthiness
 * differs from JS (an empty array renders, `0` does not) and cover a
 * destructuring default, a renamed prop, a comparison, a chain of two guards
 * and attribute and text reads of a prop that is missing while guarded.
 */
export const fixture = createFixture({
  id: 'return-null-guard',
  description: 'An `if (c) return null` guard renders nothing',
  source: `
'use client'
import { A } from './a'
import { Note } from './note'
export function ReturnNullGuard() {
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
      <A name="off" show={false} />
      <Note text="" kind="info" />
      <Note text="muted" kind="info" muted />
    </div>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
export function Note(props: { text: string; kind: string; muted?: boolean }) {
  if (!props.text) {
    return null
  }
  if (props.muted) return null
  return <em>{props.text}</em>
}
`,
    './a.tsx': `
'use client'
import { B } from './b'
import { C } from './c'
import { D } from './d'
import { E } from './e'
export function A(props: { name: string; items?: string[]; user?: { n: string }; kind?: string; count?: number; show?: boolean }) {
  return (
    <span>
      <B items={props.items} />
      <C user={props.user} />
      <D show={props.show} />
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
export function C(props: { user?: { n: string } }) {
  if (!props.user) return null
  return <i title={props.user.n}>obj</i>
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
        <b bf-c="s0">items</b>
        <!--bf-cond-start:s1-->
        <!--bf-cond-end:s1-->
        <u bf-c="s0">dflt</u>
        <!--bf-cond-start:s2-->
        <!--bf-cond-end:s2-->
      </span>
      <span bf-s="test_s1"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s1--><!--bf-cond-end:s1--><u bf-c="s0">dflt</u><!--bf-cond-start:s2--><!--bf-cond-end:s2--></span>
      <span bf-s="test_s2">
        <!--bf-cond-start:s0-->
        <!--bf-cond-end:s0-->
        <i bf-c="s1" bf="s0" title="u">obj</i>
        <u bf-c="s0">dflt</u>
        <!--bf-cond-start:s2-->
        <!--bf-cond-end:s2-->
      </span>
      <span bf-s="test_s3"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s1--><!--bf-cond-end:s1--><u bf-c="s0">dflt</u><!--bf-cond-start:s2--><!--bf-cond-end:s2--></span>
      <span bf-s="test_s4"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s1--><!--bf-cond-end:s1--><u bf-c="s0">dflt</u><!--bf-cond-start:s2--><!--bf-cond-end:s2--></span>
      <span bf-s="test_s5"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s1--><!--bf-cond-end:s1--><u bf-c="s0">dflt</u><!--bf-cond-start:s2--><!--bf-cond-end:s2--></span>
      <em bf-c="s2" bf="s1"><!--bf:s0-->kept<!--/--></em>
      <span bf-s="test_s7"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s1--><!--bf-cond-end:s1--><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s2--><!--bf-cond-end:s2--></span>
      <!--bf-cond-start:s2-->
      <!--bf-cond-end:s2-->
      <!--bf-cond-start:s2-->
      <!--bf-cond-end:s2-->
    </div>
  `,
})
