import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-null-rows',
  description: 'Null and undefined members with optional chaining and nullish coalescing in settled rows',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { rows: [
  { detail: null, value: undefined },
  { detail: undefined, value: null },
  { detail: { label: 'present' }, value: 0 }
] }
export function C() {
  const [rows] = createSignal(CFG.rows)
  return <div>
    <ul>{rows().map((r, i) => <li key={i}>{r.detail?.label}:{r.detail?.label ?? 'missing'}:{r.value ?? 'none'}</li>)}</ul>
    <ol>{rows().map(({ detail, value }, i) => <li key={i}>{detail?.label ?? 'missing'}:{value ?? 'none'}</li>)}</ol>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s3">
        <li data-key="0"><!--bf:s0--><!--/-->:<!--bf:s1-->missing<!--/-->:<!--bf:s2-->none<!--/--></li>
        <li data-key="1"><!--bf:s0--><!--/-->:<!--bf:s1-->missing<!--/-->:<!--bf:s2-->none<!--/--></li>
        <li data-key="2"><!--bf:s0-->present<!--/-->:<!--bf:s1-->present<!--/-->:<!--bf:s2-->0<!--/--></li>
      </ul>
      <ol bf="s6">
        <li data-key="0"><!--bf:s4-->missing<!--/-->:<!--bf:s5-->none<!--/--></li>
        <li data-key="1"><!--bf:s4-->missing<!--/-->:<!--bf:s5-->none<!--/--></li>
        <li data-key="2"><!--bf:s4-->present<!--/-->:<!--bf:s5-->0<!--/--></li>
      </ol>
    </div>
  `,
})
