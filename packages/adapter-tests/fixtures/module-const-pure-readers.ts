import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-const-pure-readers',
  description: 'reading a module object with built-in readers leaves its value foldable',
  source: `
'use client'
const CFG = { n: 1 }
const keys = Object.keys(CFG)
const values = Object.values(CFG)
const entries = Object.entries(CFG)
const stringified = JSON.stringify(CFG)
const isArray = Array.isArray(CFG)
const copy = structuredClone(CFG)
const frozen = Object.freeze(CFG)
export function ModuleConstPureReaders() {
  return <p>{CFG.n}</p>
}
`,
  expectedHtml: `
    <p bf-s="test">1</p>
  `,
})
