import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-booleans-in-rows',
  description: 'Boolean display, truthiness and coercion through settled row bindings',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { rows: [
  { ok: true, flags: [false], nested: [{ ok: false }] },
  { ok: false, flags: [true], nested: [{ ok: true }] }
] }
export function C() {
  const [rows] = createSignal(CFG.rows)
  return <div>
    <p>{rows()[0].ok}</p>
    <ul>{rows().map((r, i) => <li key={i}>
      <b>{r.ok}:{r.ok ? 'y' : 'n'}:{String(r.ok)}:{r.flags[0]}:{r.flags[i]}</b>
      <ul>{r.nested.map((r, j) => <li key={j}>{r.ok}</li>)}</ul>
    </li>)}</ul>
    <ol>{rows().map(({ ok }, i) => <li key={i}>{ok}</li>)}</ol>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0--><!--/--></p>
      <ul bf="s9">
        <li data-key="0">
          <b><!--bf:s2--><!--/-->:<!--bf-cond-start:s3-->y<!--bf-cond-end:s3-->:<!--bf:s4-->true<!--/-->:<!--bf:s5--><!--/-->:<!--bf:s6--><!--/--></b>
          <ul bf="s8"><li data-key-1="0"><!--bf:s7--><!--/--></li></ul>
        </li>
        <li data-key="1">
          <b><!--bf:s2--><!--/-->:<!--bf-cond-start:s3-->n<!--bf-cond-end:s3-->:<!--bf:s4-->false<!--/-->:<!--bf:s5--><!--/-->:<!--bf:s6--><!--/--></b>
          <ul bf="s8"><li data-key-1="0"><!--bf:s7--><!--/--></li></ul>
        </li>
      </ul>
      <ol bf="s11">
        <li data-key="0"><!--bf:s10--><!--/--></li>
        <li data-key="1"><!--bf:s10--><!--/--></li>
      </ol>
    </div>
  `,
})
