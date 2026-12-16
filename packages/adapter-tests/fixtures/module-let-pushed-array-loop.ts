import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-pushed-array-loop',
  description: 'pushing to a module array let invalidates its initializer as a loop source',
  source: `
'use client'
let rows = [1, 2]
rows.push(3)
export function ModuleLetPushedArrayLoop() {
  return <div>{rows.map(row => <span key={row}>{row}</span>)}</div>
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s1">
      <span data-key="1"><!--bf:s0-->1<!--/--></span>
      <span data-key="2"><!--bf:s0-->2<!--/--></span>
      <span data-key="3"><!--bf:s0-->3<!--/--></span>
    </div>
  `,
})
