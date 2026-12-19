import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-render-undefined',
  description: 'Join a static mapped array of undefined values with a local separator',
  source: `
'use client'
export function Demo() {
  const undefined = 'real'
  const sep = '-'
  const values = [1, 2].map(() => void 0)
  return <p>{values.join(sep)}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test"><!--bf:s0-->-<!--/--></p>
  `,
})
