import { createFixture } from '../src/types'

/**
 * Markup among the items of an array child: a JSX-valued prop inside an
 * array literal renders as markup, and the string beside it is escaped.
 */
export const fixture = createFixture({
  id: 'array-text-child-markup-item',
  description: 'A JSX-valued prop inside an array child stays markup beside an escaped string',
  source: `
'use client'
import { Panel } from './panel'
export function ArrayTextChildMarkupItem() {
  return <Panel title={<b>x</b>} />
}
`,
  components: {
    './panel.tsx': `
'use client'
export function Panel({ title }: { title: any }) {
  return <p>{[title, '<y>', 1]}</p>
}
`,
  },
  expectedHtml: `
    <p bf-s="test_s0" bf="s1"><!--bf:s0--><b bf-s="test">x</b>&lt;y&gt;1<!--/--></p>
  `,
})
