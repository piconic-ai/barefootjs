import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'markup-local-function-read-branch-scope',
  description: 'A bare function renders empty inside its block and leaves the module value visible outside',
  source: `
'use client'
const value = 42
export function MarkupLocalFunctionReadBranchScope(props: { early: boolean }) {
  if (props.early) {
    function value() { return 1 }
    return <p>{value}</p>
  }
  return <p>{value}</p>
}
`,
  props: { early: false },
  dataPoints: [
    { name: 'branch-function', props: { early: true } },
    { name: 'fallback-module-value', props: { early: false } },
  ],
  expectedHtml: `
    <p bf-s="test">42</p>
  `,
})
