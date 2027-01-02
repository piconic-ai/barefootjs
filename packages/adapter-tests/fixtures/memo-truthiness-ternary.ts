import { createFixture } from '../src/types'

/**
 * A memo's ternary over a string or number tests it the way JavaScript does:
 * `''` and `0` take the second arm.
 */
export const fixture = createFixture({
  id: 'memo-truthiness-ternary',
  description: 'A memo choosing by the truthiness of a string or number signal renders the chosen arm',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTruthinessTernary(props: { title?: string }) {
  const [name] = createSignal('a')
  const [blank] = createSignal('')
  const [count] = createSignal(2)
  const [zero] = createSignal(0)
  const [title] = createSignal(props.title)
  const [on] = createSignal(true)
  const [off] = createSignal(false)
  const named = createMemo(() => name() ? 'named' : 'anonymous')
  const empty = createMemo(() => blank() ? 'filled' : 'empty')
  const some = createMemo(() => count() ? 'some' : 'none')
  const none = createMemo(() => zero() ? 'some' : 'none')
  const titled = createMemo(() => title() ? 'titled' : 'untitled')
  const picked = createMemo(() => zero() ? on() : off())
  return <p data-picked={picked() ? 'yes' : 'no'}>{named()} {empty()} {some()} {none()} {titled()}</p>
}
`,
  props: { title: 'T' },
  expectedHtml: `
    <p bf-s="test" bf="s5" data-picked="no"><!--bf:s0-->named<!--/--><!--bf:s1-->empty<!--/--><!--bf:s2-->some<!--/--><!--bf:s3-->none<!--/--><!--bf:s4-->titled<!--/--></p>
  `,
})
