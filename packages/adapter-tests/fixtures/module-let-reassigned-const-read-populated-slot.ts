import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-populated-slot',
  description: 'a nested write follows a write that fills a previously empty module slot',
  source: `
'use client'
const CFG: { a?: { n: number } } = {};
CFG.a = { n: 1 };
CFG.a.n = 2
export function ModuleLetReassignedConstReadPopulatedSlot() {
  return <p>{CFG.a?.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
