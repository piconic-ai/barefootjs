import { createFixture } from '../src/types'

/**
 * The `/* @client *\/` twin of `component-const-filter-read`.
 */
export const fixture = createFixture({
  id: 'component-const-filter-read-client',
  description: 'A client-only read of a component const holding a filtered array compiles',
  source: `
'use client'
export function ComponentConstFilterReadClient(props: { xs: string[] }) {
  const tags = props.xs.filter(x => x !== 'b')
  return <p>{/* @client */ tags}</p>
}
`,
  props: { xs: ['a', 'b', 'c'] },
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0--><!--/--></p>
  `,
})
