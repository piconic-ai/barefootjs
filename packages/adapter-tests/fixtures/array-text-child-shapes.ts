import { createFixture } from '../src/types'

/**
 * An array in child position renders its items one after another wherever
 * the value comes from: a prop of each declared array form (nullable,
 * optional, a union with a string, a tuple, `readonly`, an alias), a member
 * of an object prop, the operands of `??` and `?:`, an array literal, and
 * the result of an array method. Each item follows the JSX child rules: a
 * nil or boolean item renders nothing, a number prints as JS prints it, a
 * nested array flattens, a string is escaped. `{xs.join(',')}`, a template
 * literal and a string attribute keep the comma.
 */
export const fixture = createFixture({
  id: 'array-text-child-shapes',
  description: 'An array child renders its items one after another in every position it is read from',
  source: `
'use client'
type Tags = string[]
interface Base { tags: string[] }
interface Post { base: Base; notes?: string[]; next?: Base; rows: Base[] }
export function ArrayTextChildShapes(props: {
  xs: string[]
  opt?: string[]
  absent?: string[]
  nullable: string[] | null
  either: string | string[]
  text: string | string[]
  pair: [string, number]
  fixed: readonly string[]
  tags: Tags
  mixed: (string | number | boolean | null)[]
  nested: string[][]
  post: Post
  on: boolean
}) {
  return (
    <div title={\`\${props.xs}\`}>
      <p>{props.xs}</p>
      <p>{props.opt}</p>
      <p>{props.absent}</p>
      <p>{props.nullable}</p>
      <p>{props.either}</p>
      <p>{props.text}</p>
      <p>{props.pair}</p>
      <p>{props.fixed}</p>
      <p>{props.tags}</p>
      <p>{props.mixed}</p>
      <p>{props.nested}</p>
      <p>{props.nested[0]}</p>
      <p>{props.post.base.tags}</p>
      <p>{props.post.notes ?? 'none'}</p>
      <p>{props.post.next?.tags}</p>
      <p>{props.post.rows[0].tags}</p>
      <p>{props.absent ?? ['d', props.pair]}</p>
      <p>{props.on ? props.xs : 'off'}</p>
      <p>{props.on && props.xs}</p>
      <p>{[props.xs, '<i>', 1.5, props.on, null]}</p>
      <p>{[props.xs.includes('a'), props.xs.some(x => x === 'z'), 'k']}</p>
      <p>{props.xs.filter(x => x !== 'a')}</p>
      <p>{props.xs.slice(1)}</p>
      <p>{props.xs.concat(props.fixed)}</p>
      <p>{'a-b'.split('-')}</p>
      <p>{props.xs} tail</p>
      <p>{props.xs.join(',')}</p>
      <p>{\`\${props.xs}\`}</p>
    </div>
  )
}
`,
  props: {
    xs: ['a', '<b>', 'c,d'],
    opt: ['o', 'p'],
    nullable: ['n', 'm'],
    either: ['e', 'f'],
    text: 'a,b',
    pair: ['k', 1.5],
    fixed: ['x', 'y'],
    tags: ['t', 'u'],
    mixed: ['a', 1, true, null, false, 1e21, 0],
    nested: [['a', 'b'], [], ['c']],
    post: { base: { tags: ['g', 'h'] }, next: { tags: ['q', 'r'] }, rows: [{ tags: ['v', 'w'] }] },
    on: true,
  },
  expectedHtml: `
    <div bf-s="test" bf="s57" title="a,&lt;b&gt;,c,d">
      <p bf="s1"><!--bf:s0-->a&lt;b&gt;c,d<!--/--></p>
      <p bf="s3"><!--bf:s2-->op<!--/--></p>
      <p bf="s5"><!--bf:s4--><!--/--></p>
      <p bf="s7"><!--bf:s6-->nm<!--/--></p>
      <p bf="s9"><!--bf:s8-->ef<!--/--></p>
      <p bf="s11"><!--bf:s10-->a,b<!--/--></p>
      <p bf="s13"><!--bf:s12-->k1.5<!--/--></p>
      <p bf="s15"><!--bf:s14-->xy<!--/--></p>
      <p bf="s17"><!--bf:s16-->tu<!--/--></p>
      <p bf="s19"><!--bf:s18-->a11e+210<!--/--></p>
      <p bf="s21"><!--bf:s20-->abc<!--/--></p>
      <p bf="s23"><!--bf:s22-->ab<!--/--></p>
      <p bf="s25"><!--bf:s24-->gh<!--/--></p>
      <p bf="s27"><!--bf:s26-->none<!--/--></p>
      <p bf="s29"><!--bf:s28-->qr<!--/--></p>
      <p bf="s31"><!--bf:s30-->vw<!--/--></p>
      <p bf="s33"><!--bf:s32-->dk1.5<!--/--></p>
      <p bf="s36"><!--bf-cond-start:s34--><!--bf:s35-->a&lt;b&gt;c,d<!--/--><!--bf-cond-end:s34--></p>
      <p bf="s39"><!--bf-cond-start:s37--><!--bf:s38-->a&lt;b&gt;c,d<!--/--><!--bf-cond-end:s37--></p>
      <p bf="s41"><!--bf:s40-->a&lt;b&gt;c,d&lt;i&gt;1.5<!--/--></p>
      <p bf="s43"><!--bf:s42-->k<!--/--></p>
      <p bf="s45"><!--bf:s44-->&lt;b&gt;c,d<!--/--></p>
      <p bf="s47"><!--bf:s46-->&lt;b&gt;c,d<!--/--></p>
      <p bf="s49"><!--bf:s48-->a&lt;b&gt;c,dxy<!--/--></p>
      <p><!--bf:s50-->ab<!--/--></p>
      <p bf="s52"><!--bf:s51-->a&lt;b&gt;c,d<!--/--> tail</p>
      <p bf="s54"><!--bf:s53-->a,&lt;b&gt;,c,d<!--/--></p>
      <p bf="s56"><!--bf:s55-->a,&lt;b&gt;,c,d<!--/--></p>
    </div>
  `,
})
