import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-matrix-array-of-arrays',
  description: 'Nested settled arrays through indexed reads, length and nested keyed loops',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
const CFG = { rows: [[1, 2], [3]] }
function Child({ value }: { value: number[][] }) {
  return <b>{value[0][1]}</b>
}
export function C() {
  const [rows] = createSignal(CFG.rows)
  const first = createMemo(() => rows())
  const second = createMemo(() => first())
  const row = createMemo(() => second()[0])
  const sameRow = createMemo(() => row())
  const next = createMemo(() => sameRow()[1] + 1)
  return <div>
    <p>{rows().length}:{rows()[0].length}:{rows()[0][1]}</p>
    {rows()[1][0] === 3 && <i>yes</i>}
    <p>{first()[1][0]}:{second()[0][0]}:{sameRow().length}:{next()}</p>
    <Child value={second()} />
    <ul>{second().map((row, i) => <li key={row[0]}>
      {i}:{row.length}
      <ol>{row.map((n, j) => <li key={n}>{j}:{n}</li>)}</ol>
    </li>)}</ul>
  </div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s17">
      <p bf="s3"><!--bf:s0-->2<!--/-->:<!--bf:s1-->2<!--/-->:<!--bf:s2-->2<!--/--></p>
      <i bf-c="s4">yes</i>
      <p bf="s9"><!--bf:s5-->3<!--/-->:<!--bf:s6-->1<!--/-->:<!--bf:s7-->2<!--/-->:<!--bf:s8-->3<!--/--></p>
      <b bf-s="test_s10" bf="s1"><!--bf:s0-->2<!--/--></b>
      <ul bf="s16">
        <li data-key="1"><!--bf:s11-->0<!--/-->:<!--bf:s12-->2<!--/--><ol bf="s15"><li data-key-1="1"><!--bf:s13-->0<!--/-->:<!--bf:s14-->1<!--/--></li><li data-key-1="2"><!--bf:s13-->1<!--/-->:<!--bf:s14-->2<!--/--></li></ol></li>
        <li data-key="3"><!--bf:s11-->1<!--/-->:<!--bf:s12-->1<!--/--><ol bf="s15"><li data-key-1="3"><!--bf:s13-->0<!--/-->:<!--bf:s14-->3<!--/--></li></ol></li>
      </ul>
    </div>
  `,
})
