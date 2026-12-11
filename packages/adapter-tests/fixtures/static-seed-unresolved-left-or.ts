import { createFixture } from '../src/types'

/**
 * A signal reads a module string with .at() on the left of ||. JS yields 'b'
 * for both the title and the text. Lenient evaluation seeded 'none' instead.
 */
export const fixture = createFixture({
  id: 'static-seed-unresolved-left-or',
  description: 'a signal uses the character from a module string in its title and text',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const S = 'abc'
export function StaticSeedUnresolvedLeftOr() {
  const [v] = createSignal(S.at(1) || 'none')
  return <p title={v()}>{v()}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1" title="b"><!--bf:s0-->b<!--/--></p>
  `,
})
