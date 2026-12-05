import { createFixture } from '../src/types'

/**
 * The fragment-rooted twin of `client-parent-server-child`: the child has
 * no element of its own, so its scope comment carries the host link
 * (`<!--bf-scope:test_s0|h=test|m=s0-->`) and no props. Without the `|h=`
 * segment the hydration walk would resolve the comment as a second
 * instance of the host. `expectedHtml` is compared with scope comments
 * erased, so `exposure.hosted` carries the contract.
 */
export const fixture = createFixture({
  id: 'client-parent-server-fragment-child',
  description: 'A fragment-rooted no-directive child in a client component slot keeps its host link in the scope comment',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Pair } from './pair'
export function Panel({ name }: { name: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <dl data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>
      <Pair label={name} />
    </dl>
  )
}
`,
  components: {
    './pair.tsx': `
export function Pair({ label }: { label: string }) {
  return (
    <>
      <dt>name</dt>
      <dd>{label}</dd>
    </>
  )
}
`,
  },
  componentName: 'Panel',
  props: { name: 'Ada' },
  exposure: {
    roots: [{ scope: 'test', props: { name: 'Ada' } }],
    absent: [],
    hosted: [{ scope: 'test_s0', host: 'test', mount: 's0' }],
  },
  expectedHtml: `
    <dl bf-s="test" bf="s1" data-open="n">
      <dt>name</dt>
      <dd bf="s1"><!--bf:s0-->Ada<!--/--></dd>
    </dl>
  `,
})
