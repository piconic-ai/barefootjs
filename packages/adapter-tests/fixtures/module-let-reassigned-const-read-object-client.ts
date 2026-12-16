import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-object-client',
  description: 'the client-directive escape for the object read',
  source: `
'use client'
const CFG = { n: 1 }
CFG.n = 3
export function ModuleLetReassignedConstReadObjectClient() {
  return <p>{/* @client */ CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test"><!--bf:s0--><!--/--></p>
  `,
})
