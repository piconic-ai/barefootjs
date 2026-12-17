import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-values-callback',
  description: 'an array callback mutates a shared member of a fresh values array',
  source: `
'use client'
const CFG = { a: { n: 1 } }
const vs = Object.values(CFG);
vs.forEach(v => { v.n = 2 })
export function ModuleLetReassignedConstReadValuesCallback() {
  return <p>{CFG.a.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
