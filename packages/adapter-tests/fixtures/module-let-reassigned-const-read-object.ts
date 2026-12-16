import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-object',
  description: 'a module const member is read after a module initialization statement changes it',
  escapes: [{ kind: 'client-directive', fixture: 'module-let-reassigned-const-read-object-client' }],
  source: `
'use client'
const CFG = { n: 1 }
CFG.n = 3
export function ModuleLetReassignedConstReadObject() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">3</p>
  `,
})
