import { createFixture } from '../src/types'

/**
 * Component-scope consts reading parameter props whose defaults are not
 * primitive literals, through every expression shape and read position: an
 * array default read by a call and a ternary, an object default read in a
 * template literal, a computed default, a renamed binding (`items: list =
 * [...]`), a const reading another such const, a memo over one, one read in the
 * row of a loop over the renamed prop beside a direct read, a direct read in
 * markup, and a conditional on one, beside a rest binding read for one key. The client template binds each
 * prop with its default once, so an omitted prop renders its default.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-shapes',
  description: 'Inlined consts over parameter props with allocating or computed defaults apply each default in every shape and position',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
export function DestructureDefaultParamInlinedConstShapes({ b = ['y', 'z'], o = { k: 'v' }, n = 1 + 1, items: list = ['p', 'q'], ...rest }: { b?: string[]; o?: { k: string }; n?: number; items?: string[]; id?: string }) {
  const joined = b.join('-')
  const pick = b.length > 1 ? 'many' : 'one'
  const text = \`\${o.k}:\${n}\`
  const sizes = [list.length, n]
  const chained = [joined, sizes[0]]
  const shout = createMemo(() => joined + '!')
  return (
    <div id={rest.id}>
      <p>{joined}|{pick}|{text}|{sizes[1]}|{chained[0]}|{chained[1]}|{shout()}|{b.length}</p>
      <ul>{list.map((x) => <li key={x}>{x}:{pick}:{b[0]}</li>)}</ul>
      {sizes[0] > 1 ? <span>{chained[0]}</span> : <em>none</em>}
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" bf="s17">
      <p bf="s8"><!--bf:s0-->y-z<!--/-->|<!--bf:s1-->many<!--/-->|<!--bf:s2-->v:2<!--/-->|<!--bf:s3-->2<!--/-->|<!--bf:s4-->y-z<!--/-->|<!--bf:s5-->2<!--/-->|<!--bf:s6-->y-z!<!--/-->|<!--bf:s7-->2<!--/--></p>
      <ul bf="s13">
        <li bf="s12" data-key="p"><!--bf:s9-->p<!--/-->:<!--bf:s10-->many<!--/-->:<!--bf:s11-->y<!--/--></li>
        <li bf="s12" data-key="q"><!--bf:s9-->q<!--/-->:<!--bf:s10-->many<!--/-->:<!--bf:s11-->y<!--/--></li>
      </ul>
      <span bf-c="s14" bf="s16"><!--bf:s15-->y-z<!--/--></span>
    </div>
  `,
  dataPoints: [
    { name: 'all-present', props: { b: ['s'], o: { k: 'w' }, n: 5, items: ['r'], id: 'x' } },
  ],
})
