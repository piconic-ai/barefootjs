import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'markup-local-function-read-branch-scope',
  description: 'A bare function renders empty, tests truthy, and short-circuits unreachable calls inside its block. Member reads use the local function even when props carry a same-named value.',
  source: `
'use client'
const value = 42
export function MarkupLocalFunctionReadBranchScope(props: { early: boolean; value?: number; measure?: { length: number } }) {
  if (props.early) {
    function value() { return 1 }
    function pick() { return '' }
    function measure(n: number, factor = 2) { return n * factor }
    return <p>{value}|{value ?? <i>nullish</i>}|{value || <i>falsy</i>}|{value && <b>and</b>}|{value ? <b>then</b> : <i>else</i>}|{(value as unknown) ?? 'nullish'}|{(value) || 'falsy'}|{(pick() || value) || 'fallback'}|{props.value && value}|{\`test:\${(props.value || value) && 'yes'}\`}|{(value || pick()) || <i>or</i>}|{(value ?? pick()) || <i>nullish</i>}|{(!value && pick()) || <i>and</i>}|{measure.length}|{measure?.length}|{measure['length']}</p>
  }
  return <p>{value}</p>
}
`,
  props: { early: true, value: 9, measure: { length: 99 } },
  dataPoints: [
    { name: 'branch-function', props: { early: true, value: 9, measure: { length: 99 } } },
    { name: 'branch-function-with-zero-prop', props: { early: true, value: 0 } },
    { name: 'branch-function-without-prop', props: { early: true } },
    { name: 'fallback-module-value', props: { early: false } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s18">
      <!--bf:s2-->
      <!--/-->|<!--bf-cond-start:s3-->
      <!--bf-cond-end:s3-->|<!--bf-cond-start:s4-->
      <!--bf-cond-end:s4-->|<b bf-c="s5">and</b>|<b bf-c="s6">then</b>|<!--bf:s7-->
      <!--/-->|<!--bf:s8-->
      <!--/-->|<!--bf:s9-->
      <!--/-->|<!--bf:s10-->
      <!--/-->|<!--bf:s11-->test:yes<!--/-->|<!--bf-cond-start:s12-->
      <!--bf-cond-end:s12-->|<!--bf-cond-start:s13-->
      <!--bf-cond-end:s13-->|<i bf-c="s14">and</i>|<!--bf:s15-->1<!--/-->|<!--bf:s16-->1<!--/-->|<!--bf:s17-->1<!--/-->
    </p>
  `,
})
