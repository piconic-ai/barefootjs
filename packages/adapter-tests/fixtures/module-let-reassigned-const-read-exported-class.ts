import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-reassigned-const-read-exported-class',
  componentName: 'ClassStaticWrite',
  description: 'an exported class static initializer changes a folded module value',
  source: `
'use client'
const CFG = { n: 1 };
export class Init { static updated = ++CFG.n }
export function ClassStaticWrite() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">2</p>
  `,
})
