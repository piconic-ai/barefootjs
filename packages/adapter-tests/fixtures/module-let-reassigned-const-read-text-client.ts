import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-text-client',
  description: 'the client-directive escape for the text read',
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadTextClient() {
  return <p>{/* @client */ B}</p>
}
`,
  expectedHtml: `
    <p bf-s="test"><!--bf:s0--><!--/--></p>
  `,
})
