import { createFixture } from '../src/types'

/**
 * Children nested in a component whose `children` prop is declared as an
 * array of strings.
 */
export const fixture = createFixture({
  id: 'array-typed-children-prop',
  description: 'Children nested in a component that types them as a string array render in place',
  source: `
'use client'
import { Box } from './box'
export function ArrayTypedChildrenProp({ xs }: { xs: string[] }) {
  return <Box>{xs}</Box>
}
`,
  components: {
    './box.tsx': `
'use client'
export function Box({ children }: { children: string[] }) {
  return <b>{children}</b>
}
`,
  },
  props: { xs: ['a', '<b>'] },
  expectedHtml: `
    <b bf-s="test_s1"><!--bf:^s0-->a&lt;b&gt;<!--/--></b>
  `,
})
