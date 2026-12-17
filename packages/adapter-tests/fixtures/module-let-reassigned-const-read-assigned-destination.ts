import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-assigned-destination',
  description: 'Object.assign stores a shared member on an existing module binding',
  source: `
'use client'
const CFG = { a: { n: 1 } };
const target: Partial<typeof CFG> = {};
Object.assign(target, CFG);
target.a!.n = 2
export function ModuleLetReassignedConstReadAssignedDestination() {
  return <p>{CFG.a.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
