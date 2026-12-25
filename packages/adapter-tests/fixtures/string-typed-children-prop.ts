import { createFixture } from '../src/types'

/**
 * An element nested in a component whose `children` prop is declared as a
 * required string, read on its own and inside an array.
 */
export const fixture = createFixture({
  id: 'string-typed-children-prop',
  description: 'Children nested in a component that types them as a string render in place',
  source: `
'use client'
import { Box } from './box'
export function StringTypedChildrenProp({ label }: { label: string }) {
  return <Box><b>{label}</b></Box>
}
`,
  components: {
    './box.tsx': `
'use client'
export function Box(props: { children: string }) {
  return <p>{props.children}</p>
}
`,
  },
  props: { label: 'x' },
  expectedHtml: `
    <p bf-s="test_s2"><b bf="^s1"><!--bf:^s0-->x<!--/--></b></p>
  `,
})
