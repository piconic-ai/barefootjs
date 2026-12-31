import { createFixture } from '../src/types'

/**
 * `return null` guards on `string` and `number` values: every host's test
 * follows JavaScript, so `''`, `0` and an omitted value are falsy while the
 * strings `"0"` and `" "` are truthy. Covers required and optional props,
 * the negated and plain forms, a `||` chain, destructure defaults and signals.
 */
export const fixture = createFixture({
  id: 'return-null-guard-scalar',
  description: 'A `return null` guard on a string or number follows JavaScript truthiness',
  source: `
'use client'
import { Text } from './text'
import { Count } from './count'
import { Dflt } from './dflt'
export function ReturnNullGuardScalar() {
  return (
    <div>
      <Text />
      <Text label="" />
      <Text label="0" />
      <Text label=" " />
      <Text label="x" />
      <Count />
      <Count count={0} />
      <Count count={1} />
      <Count count={-1} />
      <Dflt />
      <Dflt label="" />
      <Dflt count={0} />
    </div>
  )
}
`,
  components: {
    './text.tsx': `
'use client'
import { Req } from './req'
import { Signals } from './signals'
import { Not } from './not'
export function Text(props: { label?: string }) {
  return (
    <span>
      <Req label={props.label ?? ''} />
      <Not label={props.label} />
      <Signals label={props.label} />
    </span>
  )
}
`,
    './req.tsx': `
'use client'
export function Req({ label }: { label: string }) {
  if (!label) return null
  return <b>req</b>
}
`,
    './not.tsx': `
'use client'
export function Not(props: { label?: string }) {
  if (props.label) return null
  return <i>none</i>
}
`,
    './signals.tsx': `
'use client'
import { createSignal } from '@barefootjs/client'
export function Signals(props: { label?: string }) {
  const [own] = createSignal(props.label)
  const [zero] = createSignal('0')
  const [none] = createSignal(0)
  if (!own() || !zero()) return null
  if (none()) return null
  return <u>sig</u>
}
`,
    './count.tsx': `
'use client'
import { Num } from './num'
export function Count(props: { count?: number }) {
  return (
    <span>
      <Num count={props.count} />
    </span>
  )
}
`,
    './dflt.tsx': `
'use client'
export function Dflt({ label = 'x', count = 2 }: { label?: string; count?: number }) {
  if (!label || !count) return null
  return <s>dflt</s>
}
`,
    './num.tsx': `
'use client'
export function Num(props: { count?: number }) {
  if (!props.count) return null
  return <em>num</em>
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <span bf-s="test_s0"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><i bf-c="s0">none</i><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <span bf-s="test_s1"><!--bf-cond-start:s0--><!--bf-cond-end:s0--><i bf-c="s0">none</i><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <span bf-s="test_s2">
        <b bf-c="s0">req</b>
        <!--bf-cond-start:s0-->
        <!--bf-cond-end:s0-->
        <u bf-c="s0">sig</u>
      </span>
      <span bf-s="test_s3">
        <b bf-c="s0">req</b>
        <!--bf-cond-start:s0-->
        <!--bf-cond-end:s0-->
        <u bf-c="s0">sig</u>
      </span>
      <span bf-s="test_s4">
        <b bf-c="s0">req</b>
        <!--bf-cond-start:s0-->
        <!--bf-cond-end:s0-->
        <u bf-c="s0">sig</u>
      </span>
      <span bf-s="test_s5"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <span bf-s="test_s6"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></span>
      <span bf-s="test_s7"><em bf-c="s0">num</em></span>
      <span bf-s="test_s8"><em bf-c="s0">num</em></span>
      <s bf-c="s0">dflt</s>
      <!--bf-cond-start:s0-->
      <!--bf-cond-end:s0-->
      <!--bf-cond-start:s0-->
      <!--bf-cond-end:s0-->
    </div>
  `,
})
