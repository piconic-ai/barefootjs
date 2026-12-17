import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-const-scalar-member-argument',
  description: 'a helper receives scalar member reads during module initialization',
  source: `
'use client'
const CFG = { n: 1 }
const direct = String(CFG.n)
const n = CFG.n
const indirect = String(n)
export function ModuleConstScalarMemberArgument() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">1</p>
  `,
})
