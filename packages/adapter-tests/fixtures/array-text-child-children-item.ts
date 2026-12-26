import { createFixture } from '../src/types'

/**
 * Children inside an array literal in child position: the nested element
 * renders as markup, and the string beside it is escaped.
 */
export const fixture = createFixture({
  id: 'array-text-child-children-item',
  description: 'Children inside an array child stay markup beside an escaped string',
  source: `
'use client'
import { Box } from './box'
export function ArrayTextChildChildrenItem() {
  return <Box><b>x</b></Box>
}
`,
  components: {
    './box.tsx': `
'use client'
export function Box(props: { children?: any }) {
  return <p>{[props.children, '<y>']}</p>
}
`,
  },
  expectedHtml: `
    <p bf-s="test_s0"><b>x</b>&lt;y&gt;</p>
  `,
})
