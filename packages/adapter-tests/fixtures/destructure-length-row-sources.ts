import { createFixture } from '../src/types'

/**
 * Where the rows of a destructured `length` come from and where the binding
 * is read (sibling of `destructure-length-in-map`): props, an inline
 * constant array, a memo that filters, a sorted source, an outer row's
 * nested array and the first character of a string row; in an attribute, a template literal, a comparison,
 * arithmetic, a condition and a child component's prop.
 */
export const fixture = createFixture({
  id: 'destructure-length-row-sources',
  description: 'Destructured { length } over prop, constant, memo, sorted and nested rows',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'

function Count(props: { n: number }) {
  return <b>{props.n}</b>
}

export function LengthSources(props: { words: string[]; groups: string[][]; names: string[] }) {
  const [names] = createSignal<string[]>(['carol', 'al', 'bob'])
  const long = createMemo(() => names().filter(({ length }) => length > 2))
  return (
    <div>
      <ul>
        {props.words.map(({ length }) => (
          <li key={length} id={\`w-\${length}\`} class={length > 2 ? 'long' : 'short'} data-next={length + 1}>
            {length > 0 && <Count n={length} />}
          </li>
        ))}
      </ul>
      <ul>
        {props.groups.map(({ length }, i) => (
          <li key={i} title={length}>
            {props.groups[i].map(({ length }) => <i key={length}>{length}</i>)}
          </li>
        ))}
      </ul>
      <ul>
        {props.names.map(([{ length }], i) => <li key={i}>{length}</li>)}
      </ul>
      <ul>
        {['one', 'three'].map(({ length }) => <li key={length}>{length}</li>)}
      </ul>
      <ul>
        {long().map(({ length }) => <li key={length}>{length}</li>)}
      </ul>
      <ul>
        {names().toSorted((a, b) => a.length - b.length).map(({ length }) => <li key={length}>{length}</li>)}
      </ul>
    </div>
  )
}
`,
  props: { words: ['abc', 'a', ''], groups: [['xx', 'y'], []], names: ['ab', 'c'] },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s3">
        <li bf="s2" class="long" data-key="3" data-next="4" id="w-3"><!--bf-cond-start:s0--><b bf-s="test_s1" bf="s1"><!--bf:s0-->3<!--/--></b><!--bf-cond-end:s0--></li>
        <li bf="s2" class="short" data-key="1" data-next="2" id="w-1"><!--bf-cond-start:s0--><b bf-s="test_s1" bf="s1"><!--bf:s0-->1<!--/--></b><!--bf-cond-end:s0--></li>
        <li bf="s2" class="short" data-key="0" data-next="1" id="w-0"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></li>
      </ul>
      <ul bf="s6">
        <li bf="s5" data-key="0" title="2">
          <i data-key-1="2"><!--bf:s4-->2<!--/--></i>
          <i data-key-1="1"><!--bf:s4-->1<!--/--></i>
        </li>
        <li bf="s5" data-key="1" title="0"></li>
      </ul>
      <ul bf="s8">
        <li data-key="0"><!--bf:s7-->1<!--/--></li>
        <li data-key="1"><!--bf:s7-->1<!--/--></li>
      </ul>
      <ul bf="s10">
        <li data-key="3"><!--bf:s9-->3<!--/--></li>
        <li data-key="5"><!--bf:s9-->5<!--/--></li>
      </ul>
      <ul bf="s12">
        <li data-key="5"><!--bf:s11-->5<!--/--></li>
        <li data-key="3"><!--bf:s11-->3<!--/--></li>
      </ul>
      <ul bf="s14">
        <li data-key="2"><!--bf:s13-->2<!--/--></li>
        <li data-key="3"><!--bf:s13-->3<!--/--></li>
        <li data-key="5"><!--bf:s13-->5<!--/--></li>
      </ul>
    </div>
  `,
})
