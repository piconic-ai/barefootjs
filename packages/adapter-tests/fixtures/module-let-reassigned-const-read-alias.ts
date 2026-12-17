import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-alias',
  description: 'a write through a module alias invalidates the original object',
  source: `
'use client'
const CFG = { n: 1 }
const alias = CFG
alias.n = 2
export function ModuleLetReassignedConstReadAlias() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
