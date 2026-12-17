import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-control',
  description: 'an unchanged module const supplies another const with a literal value',
  source: `
'use client'
const n = 1
const B = n
export function ModuleLetReassignedConstReadControl() {
  return <p>{B}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">1</p>
  `,
})
