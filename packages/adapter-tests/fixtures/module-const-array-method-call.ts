import { createFixture } from '../src/types'

/**
 * A method call on a module array-literal const (`QS.join('-')`,
 * `QS.includes('a')`) is the method's result. The template receives the
 * props, not the module's consts, so a backend that reads `QS` as a
 * template variable calls the method on an unbound name.
 */
export const fixture = createFixture({
  id: 'module-const-array-method-call',
  description: 'a method call on a module array const renders its result',
  source: `
'use client'
const QS = ['a', 'b']
const FLAGS: Array<boolean | number> = [true, false]
const ZERO = [0]
const EMPTY: string[] = []
const ROWS = ['c', 'd']
const MIXED: (boolean | number | number[])[] = [false, [1]]
const NESTED = [['a'], ['b']]
const NEEDLE = 'a'
export function ModuleConstArrayMethodCall(props: { nestedBoolean?: boolean; joinChain?: boolean; namedNeedle?: boolean }) {
  return <div title={QS.join(':')}>
    <p>{QS.join('-')}|{QS.includes('a') ? 'y' : 'n'}|{QS.includes('z') ? 'y' : 'n'}</p>
    <p>{QS.map(q => q + '!').join('-')}|{EMPTY.join('-')}</p>
    <p>{FLAGS.map(flag => 'v=' + flag).join('-')}|{FLAGS.includes(0) ? 'y' : 'n'}|{ZERO.join() === '0' ? 'y' : 'n'}</p>
    <ul>{ROWS.map(QS => <li key={QS}>{QS.includes('c') ? 'y' : 'n'}</li>)}</ul>
    {props.nestedBoolean === true ? <p>{MIXED.includes(0) ? 'y' : 'n'}</p> : null}
    {props.joinChain === true
      ? <p>{QS.slice(1).join('-')}|{NESTED.flat().join('-')}|{MIXED.slice(1).join('-') === '1' ? 'y' : 'n'}</p>
      : null}
    {props.namedNeedle === true ? <p>{QS.includes(NEEDLE) ? 'y' : 'n'}</p> : null}
  </div>
}
`,
  // The primary SSR snapshot must include the markers for all three branches.
  props: { nestedBoolean: true, joinChain: true, namedNeedle: true },
  dataPoints: [
    { name: 'nested-boolean', props: { nestedBoolean: true } },
    { name: 'join-chain', props: { joinChain: true } },
    { name: 'named-needle', props: { namedNeedle: true } },
  ],
  expectedHtml: `
    <div bf-s="test" bf="s18" title="a:b">
      <p><!--bf:s0-->a-b<!--/-->|<!--bf-cond-start:s1-->y<!--bf-cond-end:s1-->|<!--bf-cond-start:s2-->n<!--bf-cond-end:s2--></p>
      <p><!--bf:s3-->a!-b!<!--/-->|<!--bf:s4--><!--/--></p>
      <p><!--bf:s5-->v=true-v=false<!--/-->|<!--bf-cond-start:s6-->n<!--bf-cond-end:s6-->|<!--bf-cond-start:s7-->y<!--bf-cond-end:s7--></p>
      <ul bf="s9">
        <li data-key="c"><!--bf-cond-start:s8-->y<!--bf-cond-end:s8--></li>
        <li data-key="d"><!--bf-cond-start:s8-->n<!--bf-cond-end:s8--></li>
      </ul>
      <p bf-c="s10"><!--bf-cond-start:s11-->n<!--bf-cond-end:s11--></p>
      <p bf-c="s12"><!--bf:s13-->b<!--/-->|<!--bf:s14-->a-b<!--/-->|<!--bf-cond-start:s15-->y<!--bf-cond-end:s15--></p>
      <p bf-c="s16"><!--bf-cond-start:s17-->y<!--bf-cond-end:s17--></p>
    </div>
  `,
})
