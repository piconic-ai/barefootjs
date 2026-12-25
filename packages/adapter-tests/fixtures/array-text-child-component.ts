import { createFixture } from '../src/types'

/**
 * An array handed to a child component: nested as its children, nested
 * beside other content, in a loop row, and as a prop the child renders as a
 * text child.
 */
export const fixture = createFixture({
  id: 'array-text-child-component',
  description: 'An array nested in or passed to a child component renders its items one after another',
  source: `
'use client'
import { Box } from './box'
import { Tags } from './tags'
export function ArrayTextChildComponent({ xs, rows }: { xs: string[]; rows: { id: string; tags: string[] }[] }) {
  return (
    <div>
      <Box>{xs}</Box>
      <Box>x{xs}<i>y</i></Box>
      <Tags tags={xs} />
      <Tags tags={['p', 'q']} />
      <Tags />
      <ul>{rows.map(row => <li key={row.id}><Box>{row.tags}</Box><Tags tags={row.tags} /></li>)}</ul>
    </div>
  )
}
`,
  components: {
    './box.tsx': `
'use client'
export function Box({ children }: { children?: any }) {
  return <b>{children}</b>
}
`,
    './tags.tsx': `
'use client'
export function Tags({ tags = ['d', 'e'] }: { tags?: string[] }) {
  return <i>{tags}</i>
}
`,
  },
  props: { xs: ['a', '<b>'], rows: [{ id: '1', tags: ['c', 'd'] }] },
  expectedHtml: `
    <div bf-s="test">
      <b bf-s="test_s1"><!--bf:^s0-->a&lt;b&gt;<!--/--></b>
      <b bf-s="test_s3">x<!--bf:^s2-->a&lt;b&gt;<!--/--><i>y</i></b>
      <i bf-s="test_s4" bf="s1"><!--bf:s0-->a&lt;b&gt;<!--/--></i>
      <i bf-s="test_s5" bf="s1"><!--bf:s0-->pq<!--/--></i>
      <i bf-s="test_s6" bf="s1"><!--bf:s0-->de<!--/--></i>
      <ul bf="s10"><li data-key="1"><b bf-s="test_s8"><!--bf:^s7-->cd<!--/--></b><i bf-s="test_s9" bf="s1"><!--bf:s0-->cd<!--/--></i></li></ul>
    </div>
  `,
})
