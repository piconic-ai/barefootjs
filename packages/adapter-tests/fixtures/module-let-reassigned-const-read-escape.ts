import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-escape',
  description: 'a module object passed to an opaque call can be changed before render',
  source: `
'use client'
const CFG = { n: 1 }
function update(value: { n: number }) { value.n = 2 }
update(CFG)
export function ModuleLetReassignedConstReadEscape() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
