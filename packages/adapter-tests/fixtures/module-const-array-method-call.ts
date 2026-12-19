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
export function ModuleConstArrayMethodCall() {
  return <div title={QS.join(':')}>
    <p>{QS.join('-')}|{QS.includes('a') ? 'y' : 'n'}|{QS.includes('z') ? 'y' : 'n'}</p>
    <p>{QS.map(q => q + '!').join('-')}|{EMPTY.join('-')}</p>
    <p>{FLAGS.map(flag => 'v=' + flag).join('-')}|{FLAGS.includes(0) ? 'y' : 'n'}|{ZERO.join() === '0' ? 'y' : 'n'}</p>
    <ul>{ROWS.map(QS => <li key={QS}>{QS.includes('c') ? 'y' : 'n'}</li>)}</ul>
  </div>
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s10" title="a:b">
      <p><!--bf:s0-->a-b<!--/-->|<!--bf-cond-start:s1-->y<!--bf-cond-end:s1-->|<!--bf-cond-start:s2-->n<!--bf-cond-end:s2--></p>
      <p><!--bf:s3-->a!-b!<!--/-->|<!--bf:s4--><!--/--></p>
      <p><!--bf:s5-->v=true-v=false<!--/-->|<!--bf-cond-start:s6-->n<!--bf-cond-end:s6-->|<!--bf-cond-start:s7-->y<!--bf-cond-end:s7--></p>
      <ul bf="s9">
        <li data-key="c"><!--bf-cond-start:s8-->y<!--bf-cond-end:s8--></li>
        <li data-key="d"><!--bf-cond-start:s8-->n<!--bf-cond-end:s8--></li>
      </ul>
    </div>
  `,
})
