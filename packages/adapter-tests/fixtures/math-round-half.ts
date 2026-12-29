import { createFixture } from '../src/types'

/**
 * `Math.round` as JS defines it: a half goes toward +Infinity, a zero result
 * keeps the operand's sign (printed "0", but visible as `-Infinity` after a
 * division), and a value just below one half rounds down.
 */
export const fixture = createFixture({
  id: 'math-round-half',
  description: 'Math.round rounds a half toward +Infinity and keeps the sign of a zero result',
  source: `
export function MathRoundHalf({ half, small, below, list }: { half: number; small: number; below: number; list: number[] }) {
  return <p data-v={Math.round(half)}>{Math.round(half)}|{Math.round(small)}|{1 / Math.round(small)}|{Math.round(below)}|{list.map(x => Math.round(x)).join(',')}</p>
}
`,
  props: { half: -2.5, small: -0.4, below: 0.49999999999999994, list: [-1.5, 2.5, 0.49999999999999994] },
  expectedHtml: `
    <p bf-s="test" bf="s5" data-v="-2"><!--bf:s0-->-2<!--/-->|<!--bf:s1-->0<!--/-->|<!--bf:s2-->-Infinity<!--/-->|<!--bf:s3-->0<!--/-->|<!--bf:s4-->-1,3,0<!--/--></p>
  `,
})
