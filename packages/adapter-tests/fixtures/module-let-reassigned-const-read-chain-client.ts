import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-chain-client',
  description: 'the client-directive escape for the chain read',
  source: `
'use client'
let n = 1
n = 2
const A = n
const B = A
const D = B
export function ModuleLetReassignedConstReadChainClient() {
  return <p>{/* @client */ D}</p>
}
`,
  expectedHtml: `
    <p bf-s="test"><!--bf:s0--><!--/--></p>
  `,
})
