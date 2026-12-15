import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-empty-edges',
  description: 'Empty settled arrays in loop sources, row reads and nested destructuring',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { entry: { empty: [], rows: [{ arr: [] }, { arr: [3, 4] }] } }
export function C() {
  const [entry] = createSignal(CFG.entry)
  return <div>
    <ul>{entry().empty.map((n, i) => <li key={i}>{n}</li>)}</ul>
    <ul>{entry().rows.map(({ arr: [n] }, i) => <li key={i}>{n}</li>)}</ul>
    <ol>{entry().rows.map(({ arr: [, second] }, i) => <li key={i}>{second}</li>)}</ol>
    <ul>{entry().rows.map((r, i) => <li key={i}>{r.arr[0]}:{r.arr.length}:{r.arr[undefined]}</li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1"></ul>
      <ul bf="s3">
        <li data-key="0"><!--bf:s2--><!--/--></li>
        <li data-key="1"><!--bf:s2-->3<!--/--></li>
      </ul>
      <ol bf="s5">
        <li data-key="0"><!--bf:s4--><!--/--></li>
        <li data-key="1"><!--bf:s4-->4<!--/--></li>
      </ol>
      <ul bf="s9">
        <li data-key="0"><!--bf:s6--><!--/-->:<!--bf:s7-->0<!--/-->:<!--bf:s8--><!--/--></li>
        <li data-key="1"><!--bf:s6-->3<!--/-->:<!--bf:s7-->2<!--/-->:<!--bf:s8--><!--/--></li>
      </ul>
    </div>
  `,
})
