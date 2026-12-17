import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-values-alias',
  description: 'Object.values returns references to nested objects modified during module initialization',
  source: `
'use client'
const CFG = { a: { n: 1 } }
const [first] = Object.values(CFG)
first.n = 2
export function ModuleLetReassignedConstReadValuesAlias() {
  return <p>{CFG.a.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
