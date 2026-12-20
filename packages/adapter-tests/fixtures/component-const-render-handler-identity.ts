import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-handler-identity',
  description: 'Render a scalar projection when only a click handler compares the mapped array',
  source: `
'use client'
export function HandlerReferenceChild() {
  const values = [1, 2].map(x => x + '')
  return <button onClick={() => console.log(values === values)}>{values.length}</button>
}
`,
  props: {},
  expectedHtml: `
    <button bf-s="test" bf="s0">2</button>
  `,
})
