import { createFixture } from '../src/types'

/**
 * The spellings of a `length` binding in a `.map()` callback (sibling of
 * `destructure-length-in-map`): renamed, with a default that never applies
 * (a string and an array always have a `length`), and nested under a field
 * or an index, beside an array rest whose `.length` is a member read. A
 * field called `items` is also a method of a Python dict.
 * `'a😀'` counts two UTF-16 code units for the emoji.
 */
export const fixture = createFixture({
  id: 'destructure-length-binding-shapes',
  description: 'Renamed, defaulted and nested { length } bindings in .map()',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function LengthBindings() {
  const [words] = createSignal<string[]>(['abc', 'a😀', ''])
  const [pairs] = createSignal<string[][]>([['xx', 'y'], ['zzz']])
  const [carts] = createSignal<{ items: string[] }[]>([{ items: ['a', 'b'] }, { items: [] }])
  const [tagged] = createSignal<{ name: string; tags: string[] }[]>([
    { name: 'ab', tags: ['p'] },
    { name: 'c', tags: [] },
  ])
  return (
    <div>
      <ul>
        {words().map(({ length: n }, i) => (
          <li key={i} title={n}>{n}</li>
        ))}
      </ul>
      <ul>
        {words().map(({ length = 9 }, i) => (
          <li key={i}>{length}</li>
        ))}
      </ul>
      <ul>
        {tagged().map(({ name: { length }, tags: { length: count } }) => (
          <li key={length} title={count}>{length}/{count}</li>
        ))}
      </ul>
      <ul>
        {pairs().map(([{ length }, ...rest]) => (
          <li key={length}>{length}+{rest.length}</li>
        ))}
      </ul>
      <ul>
        {carts().map(({ items: { length } }, i) => (
          <li key={i}>{length}</li>
        ))}
      </ul>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s2">
        <li bf="s1" data-key="0" title="3"><!--bf:s0-->3<!--/--></li>
        <li bf="s1" data-key="1" title="3"><!--bf:s0-->3<!--/--></li>
        <li bf="s1" data-key="2" title="0"><!--bf:s0-->0<!--/--></li>
      </ul>
      <ul bf="s4">
        <li data-key="0"><!--bf:s3-->3<!--/--></li>
        <li data-key="1"><!--bf:s3-->3<!--/--></li>
        <li data-key="2"><!--bf:s3-->0<!--/--></li>
      </ul>
      <ul bf="s8">
        <li bf="s7" data-key="2" title="1"><!--bf:s5-->2<!--/-->/<!--bf:s6-->1<!--/--></li>
        <li bf="s7" data-key="1" title="0"><!--bf:s5-->1<!--/-->/<!--bf:s6-->0<!--/--></li>
      </ul>
      <ul bf="s11">
        <li data-key="2"><!--bf:s9-->2<!--/-->+<!--bf:s10-->1<!--/--></li>
        <li data-key="3"><!--bf:s9-->3<!--/-->+<!--bf:s10-->0<!--/--></li>
      </ul>
      <ul bf="s13">
        <li data-key="0"><!--bf:s12-->2<!--/--></li>
        <li data-key="1"><!--bf:s12-->0<!--/--></li>
      </ul>
    </div>
  `,
})
