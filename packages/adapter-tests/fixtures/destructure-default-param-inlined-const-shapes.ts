import { createFixture } from '../src/types'

/**
 * Component-scope consts reading parameter props whose defaults are not
 * primitive literals, through every expression shape and read position: an
 * array default read by a call and a ternary, an object default read in a
 * template literal, a computed default, a renamed binding (`items: list =
 * [...]`), a const reading another such const, a memo over one, one read in the
 * row of a loop over the renamed prop beside a direct read, a signal seeded
 * from the prop, a direct read in markup, and a conditional on one, beside a rest binding read for one key. The client template binds each
 * prop with its default once, so an omitted prop renders its default.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-shapes',
  description: 'Inlined consts over parameter props with allocating or computed defaults apply each default in every shape and position',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function DestructureDefaultParamInlinedConstShapes({ b = ['y', 'z'], o = { k: 'v' }, n = 1 + 1, items: list = ['p', 'q'], ...rest }: { b?: string[]; o?: { k: string }; n?: number; items?: string[]; id?: string }) {
  const joined = b.join('-')
  const pick = b.length > 1 ? 'many' : 'one'
  const text = \`\${o.k}:\${n}\`
  const sizes = [list.length, n]
  const chained = [joined, sizes[0]]
  const shout = createMemo(() => joined + '!')
  const [first] = createSignal(b[0])
  return (
    <div id={rest.id}>
      <p>{joined}|{pick}|{text}|{sizes[1]}|{chained[0]}|{chained[1]}|{shout()}|{first()}|{b.length}</p>
      <ul>{list.map((x) => <li key={x}>{x}:{pick}:{b[0]}</li>)}</ul>
      {sizes[0] > 1 ? <span>{chained[0]}</span> : <em>none</em>}
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s18">
      <p bf="s9"><!--bf:s0-->y-z<!--/-->|<!--bf:s1-->many<!--/-->|<!--bf:s2-->v:2<!--/-->|<!--bf:s3-->2<!--/-->|<!--bf:s4-->y-z<!--/-->|<!--bf:s5-->2<!--/-->|<!--bf:s6-->y-z!<!--/-->|<!--bf:s7-->y<!--/-->|<!--bf:s8-->2<!--/--></p>
      <ul bf="s14">
        <li bf="s13" data-key="p"><!--bf:s10-->p<!--/-->:<!--bf:s11-->many<!--/-->:<!--bf:s12-->y<!--/--></li>
        <li bf="s13" data-key="q"><!--bf:s10-->q<!--/-->:<!--bf:s11-->many<!--/-->:<!--bf:s12-->y<!--/--></li>
      </ul>
      <span bf-c="s15" bf="s17"><!--bf:s16-->y-z<!--/--></span>
    </div>
  `,
  dataPoints: [
    { name: 'all-present', props: { b: ['s'], o: { k: 'w' }, n: 5, items: ['r'], id: 'x' } },
  ],
})
