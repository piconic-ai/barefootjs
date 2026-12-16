import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-array-loop',
  description: 'reassigning a module array let invalidates its initializer as a loop source',
  source: `
'use client'
let rows = [1, 2]
rows = [3]
export function ModuleLetReassignedArrayLoop() {
  return <div>{rows.map(row => <span key={row}>{row}</span>)}</div>
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s1"><span data-key="3"><!--bf:s0-->3<!--/--></span></div>
  `,
})
