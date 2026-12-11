import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-loop',
  description: 'Each loop row independently includes or omits its script type',
  source: `
'use client'
export function ScriptTypeLoop({ rows }: { rows: { id: string; on: boolean }[] }) {
  return <div>{rows.map(row => <script key={row.id} type={row.on ? 'module' : undefined}></script>)}</div>
}
`,
  props: { rows: [{ id: 'a', on: true }, { id: 'b', on: false }] },
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <script bf="s0" data-key="a" type="module"></script>
      <script bf="s0" data-key="b"></script>
    </div>
  `,
})
