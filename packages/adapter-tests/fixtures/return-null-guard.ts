import { createFixture } from '../src/types'
/**
 * `if (c) return null` before a single element (spec/compiler.md "`return
 * null` guards"): the component renders the element or nothing inside its
 * scope pair. Covers an omitted, `true` and `false` boolean, a `false` passed
 * against a `true` default, a renamed prop, a signal seeded from a prop, `&&`,
 * a chain of two guards, and the text `"0"` and `0` inside the element.
 */
export const fixture = createFixture({
  id: 'return-null-guard',
  description: 'An `if (c) return null` guard renders nothing',
  source: `
'use client'
import { A } from './a'
import { Note } from './note'
export function ReturnNullGuard() {
  return (
    <div>
      <A name="omitted" />
      <A name="on" flag={true} />
      <A name="off" flag={false} />
      <Note text="kept" />
      <Note text="0" />
      <Note count={0} />
      <Note hidden text="hidden" />
      <Note muted text="muted" />
    </div>
  )
}
`,
  components: {
    './note.tsx': `
'use client'
export function Note(props: { text?: string; count?: number; hidden?: boolean; muted?: boolean }) {
  if (props.hidden) {
    return null
  }
  if (props.muted) return null
  return <em>{props.text}{props.count}</em>
}
`,
    './a.tsx': `
'use client'
import { B } from './b'
import { C } from './c'
import { D } from './d'
import { E } from './e'
export function A(props: { name: string; flag?: boolean }) {
  return (
    <span>
      <B flag={props.flag} />
      <C flag={props.flag} />
      <D flag={props.flag} />
      <E flag={props.flag} />
    </span>
  )
}
`,
    './b.tsx': `
'use client'
export function B({ flag }: { flag?: boolean }) {
  if (!flag) return null
  return <b title="t">flag</b>
}
`,
    './c.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props: { flag?: boolean }) {
  const [on] = createSignal(props.flag)
  if (on() && !props.flag) return null
  if (!on()) return null
  return <i>signal</i>
}
`,
    './d.tsx': `
'use client'
export function D({ flag = true }: { flag?: boolean }) {
  if (!flag) return null
  return <u>dflt</u>
}
`,
    './e.tsx': `
'use client'
export function E({ flag: on }: { flag?: boolean }) {
  if (!on) return null
  return <s>renamed</s>
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <span bf-s="test_s0"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s0--><!--bf-cond-end:s0--><u bf-c="s0">dflt</u><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <span bf-s="test_s1">
        <b bf-c="s0" title="t">flag</b>
        <i bf-c="s0">signal</i>
        <u bf-c="s0">dflt</u>
        <s bf-c="s0">renamed</s>
      </span>
      <span bf-s="test_s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s0--><!--bf-cond-end:s0--><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <em bf-c="s3" bf="s2"><!--bf:s0-->kept<!--/--><!--bf:s1--><!--/--></em>
      <em bf-c="s3" bf="s2"><!--bf:s0-->0<!--/--><!--bf:s1--><!--/--></em>
      <em bf-c="s3" bf="s2"><!--bf:s0--><!--/--><!--bf:s1-->0<!--/--></em>
      <!--bf-cond-start:s3-->
      <!--bf-cond-end:s3-->
      <!--bf-cond-start:s3-->
      <!--bf-cond-end:s3-->
    </div>
  `,
})
