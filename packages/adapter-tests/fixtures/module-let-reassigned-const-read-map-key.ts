import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-map-key',
  description: 'iteration over Map keys exposes a shared module member',
  source: `
'use client'
const CFG = { a: { n: 1 } };
const map = new Map([[CFG.a, 0]]);
for (const key of map.keys()) key.n = 2
export function ModuleLetReassignedConstReadMapKey() {
  return <p>{CFG.a.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
