import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-condition-client',
  description: 'the client-directive escape for the condition read',
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadConditionClient() {
  return <div>{/* @client */ B > 1 ? <b>big</b> : <i>small</i>}</div>
}
`,
  expectedHtml: `
    <div bf-s="test"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></div>
  `,
})
