import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-attribute',
  description: 'a const snapshots a reassigned module let for an attribute read',
  escapes: [{ kind: 'client-directive', fixture: 'module-let-reassigned-const-read-attribute-client' }],
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadAttribute() {
  return <p data-n={B}>value</p>
}
`,
  expectedHtml: `
    <p bf-s="test" data-n="2">value</p>
  `,
})
