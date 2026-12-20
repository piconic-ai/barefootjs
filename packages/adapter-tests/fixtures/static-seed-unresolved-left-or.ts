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
import { createMemo, createSignal } from '@barefootjs/client'
const S = 'abc'
type Props = { variant?: string; empty?: boolean }
export function StaticSeedUnresolvedLeftOr({ variant, empty = false }: Props) {
  const [v] = createSignal(S.at(1) || 'none')
  const [or] = createSignal(S.slice(1, empty ? 1 : 2) || 'none')
  const [nullish] = createSignal(S.slice(1, empty ? 1 : 2) ?? 'none')
  const orMemo = createMemo(() => S.slice(1, empty ? 1 : 2) || 'none')
  const nullishMemo = createMemo(() => S.slice(1, empty ? 1 : 2) ?? 'none')
  const [orFromMemo] = createSignal(orMemo())
  const [nullishFromMemo] = createSignal(nullishMemo())
  const value = createMemo(() =>
    variant === 'or' ? or()
      : variant === 'nullish' ? nullish()
      : variant === 'or-memo' ? orFromMemo()
      : variant === 'nullish-memo' ? nullishFromMemo()
      : v())
  return <p title={value()}>{value()}</p>
}
`,
  props: {},
  dataPoints: [
    { name: 'string-or', props: { variant: 'or' } },
    { name: 'string-nullish', props: { variant: 'nullish' } },
    { name: 'string-or-memo', props: { variant: 'or-memo' } },
    { name: 'string-nullish-memo', props: { variant: 'nullish-memo' } },
    { name: 'empty-or', props: { variant: 'or', empty: true } },
    { name: 'empty-nullish', props: { variant: 'nullish', empty: true } },
    { name: 'empty-or-memo', props: { variant: 'or-memo', empty: true } },
    { name: 'empty-nullish-memo', props: { variant: 'nullish-memo', empty: true } },
  ],
  expectedHtml: `
    <p bf-s="test" bf="s1" title="b"><!--bf:s0-->b<!--/--></p>
  `,
})
