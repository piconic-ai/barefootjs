import { createFixture } from '../../src/types'

/**
 * `.toSorted()` / `.sort()` with no comparator orders by each element's string
 * form, in code-unit order: `10` before `9`, `B` before `a`. The template
 * adapters rendered an empty value (or failed at render) here. The receivers
 * are method results: on a bare name the call may read a user member.
 */
export const fixture = createFixture({
  id: 'array-sort-default',
  description: '.toSorted() and a chained .sort() with no comparator order by string value',
  props: { names: ['b', '9', 'B', '', 'a', '10'], nums: [10, 9, 1] },
  source: `
function ArraySortDefault({ names, nums }: { names: string[]; nums: number[] }) {
  return (
    <div title={names.slice().toSorted().join()}>
      <p>{nums.slice().sort().join()}</p>
      <b>{names.filter(n => n !== '').sort().join()}</b>
    </div>
  )
}
export { ArraySortDefault }
`,
  expectedHtml: `
    <div bf-s="test" bf="s4" title=",10,9,B,a,b">
      <p bf="s1"><!--bf:s0-->1,10,9<!--/--></p>
      <b bf="s3"><!--bf:s2-->10,9,B,a,b<!--/--></b>
    </div>
  `,
})
