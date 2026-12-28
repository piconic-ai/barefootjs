import { createFixture } from '../src/types'

/**
 * A literal index inside a callback the runtime evaluator runs: a string
 * reads its UTF-16 code unit (`w[0]`, the usual way to build initials), a
 * tuple or nested array reads its element (`p[1]`).
 */
export const fixture = createFixture({
  id: 'callback-literal-index',
  description: 'w[0] / pair[1] inside .map / .filter / .reduce callbacks',
  source: `
export function CallbackLiteralIndex(props: { name: string; pairs: [string, number][] }) {
  return (
    <div title={props.name.split(' ').map(w => w[0]).join('')}>
      <p>{props.name.split(' ').map(w => w[0]).join('').toUpperCase()}</p>
      <p>{props.name.split(' ').filter(w => w['0'] === 'l').join(',')}</p>
      <p>{props.name.split(' ').map(w => w[9]).join('-')}</p>
      <p>{props.pairs.map(p => p[0]).join(', ')}</p>
      <p>{props.pairs.reduce((sum, p) => sum + p[1], 0)}</p>
    </div>
  )
}
`,
  props: { name: 'ada lovelace', pairs: [['x', 2], ['y', 1]] },
  expectedHtml: `
    <div bf-s="test" bf="s10" title="al">
      <p bf="s1"><!--bf:s0-->AL<!--/--></p>
      <p bf="s3"><!--bf:s2-->lovelace<!--/--></p>
      <p bf="s5"><!--bf:s4-->-<!--/--></p>
      <p bf="s7"><!--bf:s6-->x, y<!--/--></p>
      <p bf="s9"><!--bf:s8-->3<!--/--></p>
    </div>
  `,
})
