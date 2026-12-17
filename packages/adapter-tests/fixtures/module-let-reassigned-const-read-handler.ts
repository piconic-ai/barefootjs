import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-handler',
  description: 'a write in a deferred handler preserves the module member value during SSR',
  source: `
'use client'
const CFG = { n: 1 }
export function ModuleLetReassignedConstReadHandler() {
  return <button onClick={() => { CFG.n = 3 }}>{CFG.n}</button>
}
`,
  expectedHtml: `
    <button bf-s="test" bf="s0">1</button>
  `,
})
