import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-text',
  description: 'a const snapshots a reassigned module let for a text read',
  escapes: [{ kind: 'client-directive', fixture: 'module-let-reassigned-const-read-text-client' }],
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadText() {
  return <p>{B}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
