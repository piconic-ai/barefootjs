import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-let-never-written-const-read',
  description: 'a never-written module let supplies literal values through const aliases in text and attributes',
  source: `
'use client'
let n = 1
const B = n
const Chain = B
export function ModuleLetNeverWrittenConstRead() {
  return <p data-n={B}><span>{B}</span><span>{Chain}</span></p>
}
`,
  expectedHtml: `
    <p bf-s="test" data-n="1">
      <span>1</span>
      <span>1</span>
    </p>
  `,
})
