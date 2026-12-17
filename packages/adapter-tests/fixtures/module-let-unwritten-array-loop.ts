import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-unwritten-array-loop',
  description: 'a never-written module array let folds as a static loop source',
  source: `
'use client'
let rows = [1, 2]
export function ModuleLetUnwrittenArrayLoop() {
  return <div>{rows.map(row => <span key={row}>{row}</span>)}</div>
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <span data-key="1"><!--bf:s0-->1<!--/--></span>
      <span data-key="2"><!--bf:s0-->2<!--/--></span>
    </div>
  `,
})
