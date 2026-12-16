import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-attribute-client',
  description: 'the client-directive escape for the attribute read',
  source: `
'use client'
let n = 1
n = 2
const B = n
export function ModuleLetReassignedConstReadAttributeClient() {
  return <p data-n={/* @client */ B}>value</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s0">value</p>
  `,
})
