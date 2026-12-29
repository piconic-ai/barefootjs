import { createFixture } from '../src/types'

/**
 * A `.map()` over a copying array method of a module-scope array const
 * (`L.slice(0, 2)`, `L.toReversed()`, `L.concat(M)`) renders its rows. No
 * template binds the const, so the chain is folded at compile time.
 */
export const fixture = createFixture({
  id: 'module-const-loop-source-copy',
  description: 'A copying array method over a module array const `.map()`\'d renders its rows on every adapter',
  source: `
'use client'

const LIST = ['c', 'a', 'b']
const MORE = ['z']
const NESTED = [['d'], ['e']]
const ROWS = [{ id: 'x' }, { id: 'y' }]
const HEAD = LIST.slice(0, 2)

export function ModuleConstLoopSourceCopy() {
  return (
    <div>
      <ul>{LIST.slice(0, 2).map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{LIST.slice(-2).map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{LIST.toReversed().map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{LIST.slice().reverse().map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{LIST.concat(MORE).map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{NESTED.flat().map(v => <li key={v}>{v}</li>)}</ul>
      <ul>{ROWS.toReversed().map(row => <li key={row.id}>{row.id}</li>)}</ul>
      <ul>{HEAD.map(v => <li key={v}>{v}</li>)}</ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li data-key="c"><!--bf:s0-->c<!--/--></li>
        <li data-key="a"><!--bf:s0-->a<!--/--></li>
      </ul>
      <ul bf="s3">
        <li data-key="a"><!--bf:s2-->a<!--/--></li>
        <li data-key="b"><!--bf:s2-->b<!--/--></li>
      </ul>
      <ul bf="s5">
        <li data-key="b"><!--bf:s4-->b<!--/--></li>
        <li data-key="a"><!--bf:s4-->a<!--/--></li>
        <li data-key="c"><!--bf:s4-->c<!--/--></li>
      </ul>
      <ul bf="s7">
        <li data-key="b"><!--bf:s6-->b<!--/--></li>
        <li data-key="a"><!--bf:s6-->a<!--/--></li>
        <li data-key="c"><!--bf:s6-->c<!--/--></li>
      </ul>
      <ul bf="s9">
        <li data-key="c"><!--bf:s8-->c<!--/--></li>
        <li data-key="a"><!--bf:s8-->a<!--/--></li>
        <li data-key="b"><!--bf:s8-->b<!--/--></li>
        <li data-key="z"><!--bf:s8-->z<!--/--></li>
      </ul>
      <ul bf="s11">
        <li data-key="d"><!--bf:s10-->d<!--/--></li>
        <li data-key="e"><!--bf:s10-->e<!--/--></li>
      </ul>
      <ul bf="s13">
        <li data-key="y"><!--bf:s12-->y<!--/--></li>
        <li data-key="x"><!--bf:s12-->x<!--/--></li>
      </ul>
      <ul bf="s15">
        <li data-key="c"><!--bf:s14-->c<!--/--></li>
        <li data-key="a"><!--bf:s14-->a<!--/--></li>
      </ul>
    </div>
  `,
})
