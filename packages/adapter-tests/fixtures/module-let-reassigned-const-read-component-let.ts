import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-component-let',
  description: 'a straight-line component reassignment is folded before the const reads it',
  source: `
'use client'
export function ModuleLetReassignedConstReadComponentLet() {
  let n = 1
  n = 2
  const B = n
  return <p>{B}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
