import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-condition',
  description: 'a const snapshots a reassigned module let for a condition',
  escapes: [{ kind: 'client-directive', fixture: 'module-let-reassigned-const-read-condition-client' }],
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadCondition() {
  return <div>{B > 1 ? <b>big</b> : <i>small</i>}</div>
}
`,
  expectedHtml: `
    <div bf-s="test"><b>big</b></div>
  `,
})
