import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-destructuring-write',
  description: 'a module destructuring assignment writes a member of a literal object',
  source: `
'use client'
let CFG = { n: 1 };
[CFG.n] = [2]
export function ModuleLetReassignedConstReadDestructuringWrite() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
