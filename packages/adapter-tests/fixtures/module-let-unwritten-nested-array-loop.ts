import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-unwritten-nested-array-loop',
  description: 'a never-written array let folds as a loop source when its rows are arrays',
  source: `
'use client'
let rows = [[1], [2]]
export function ModuleLetUnwrittenNestedArrayLoop() {
  return <div>{rows.map(row => <span key={row[0]}>{row[0]}</span>)}</div>
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <span data-key="1"><!--bf:s0-->1<!--/--></span>
      <span data-key="2"><!--bf:s0-->2<!--/--></span>
    </div>
  `,
})
