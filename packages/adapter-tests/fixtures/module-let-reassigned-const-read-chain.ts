import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-chain',
  description: 'a chain of consts snapshots a reassigned module let',
  escapes: [{ kind: 'client-directive', fixture: 'module-let-reassigned-const-read-chain-client' }],
  source: `
'use client'
let n = 1
n = 2
const A = n
const B = A
const D = B
export function ModuleLetReassignedConstReadChain() {
  return <p>{D}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
