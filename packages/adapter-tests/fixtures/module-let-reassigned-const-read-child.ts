import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-child',
  description: 'a server child input reads a const declared after a module let changes',
  source: `
'use client'
let n = 1
n = 2
const B = n
function ValueChild({ value }: { value: number }) { return <span>{value}</span> }
export function ModuleLetReassignedConstReadChild() {
  return <div><ValueChild value={B} /></div>
}
`,
  expectedHtml: `
    <div bf-s="test"><span bf-s="test_s0" bf="s1"><!--bf:s0-->2<!--/--></span></div>
  `,
})
