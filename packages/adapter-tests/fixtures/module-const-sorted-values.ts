import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-const-sorted-values',
  description: 'sorting a fresh values array leaves the shared objects unchanged',
  source: `
'use client'
const CFG = { a: { n: 1 }, b: { n: 2 } };
Object.values(CFG).sort((a, b) => b.n - a.n)
export function ModuleConstSortedValues() {
  return <p>{CFG.a.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">1</p>
  `,
})
