import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-delete',
  description: 'a module initializer deletes a property before markup reads it',
  source: `
'use client'
const CFG: { n?: string } = { n: 'v' }
const removed = delete CFG.n
export function ModuleLetReassignedConstReadDelete() {
  return <p>{CFG.n ?? 'gone'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">gone</p>
  `,
})
