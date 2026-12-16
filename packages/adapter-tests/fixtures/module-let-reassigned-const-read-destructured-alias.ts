import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-destructured-alias',
  description: 'a module destructure aliases a nested object modified during initialization',
  source: `
'use client'
const CFG = { a: { b: 1 } }
const { a: alias } = CFG
alias.b = 2
export function ModuleLetReassignedConstReadDestructuredAlias() {
  return <p>{CFG.a.b}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
