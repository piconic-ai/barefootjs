import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-reassigned-alias',
  description: 'a reassigned alias exposes an object through a previously scalar member',
  source: `
'use client'
const CFG = { a: { value: { n: 1 } } }
function bump(value: { n: number }) { value.n++ }
let alias = { value: 0 }
alias = CFG.a
bump(alias.value)
export function ModuleLetReassignedConstReadReassignedAlias() {
  return <p>{CFG.a.value.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
