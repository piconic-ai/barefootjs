import { createFixture } from '../src/types'

/**
 * An array prop the component's props type inherits, through `extends` and
 * through an intersection, read as a text child.
 */
export const fixture = createFixture({
  id: 'array-text-child-inherited',
  description: 'An array prop inherited by the props type renders its items one after another',
  source: `
'use client'
import { Tags } from './tags'
interface Base { tags: string[] }
interface Props extends Base { notes: string[] }
export function ArrayTextChildInherited({ tags, notes }: Props) {
  return <div><p>{tags}</p><p>{notes}</p><Tags items={tags} label="l" /></div>
}
`,
  components: {
    './tags.tsx': `
'use client'
interface Items { items: string[] }
export function Tags({ items, label }: Items & { label: string }) {
  return <i title={label}>{items}</i>
}
`,
  },
  props: { tags: ['a', '<b>'], notes: ['n', 'm'] },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->a&lt;b&gt;<!--/--></p>
      <p bf="s3"><!--bf:s2-->nm<!--/--></p>
      <i bf-s="test_s4" bf="s1" title="l"><!--bf:s0-->a&lt;b&gt;<!--/--></i>
    </div>
  `,
})
