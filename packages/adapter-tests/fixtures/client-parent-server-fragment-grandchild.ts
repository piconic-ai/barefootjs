import { createFixture } from '../src/types'

/**
 * The fragment-rooted twin of `client-parent-server-grandchild`: `Panel`,
 * `Rows` and `Pair` have no element of their own. `Panel` is registered as
 * a comment-scoped component, so the hydration walk would take any scope
 * comment whose id starts with its id for an instance of it. The comments
 * of `Rows` and `Pair` carry the host links that prevent that, and no
 * props. `Note` is the element-rooted child of a fragment-rooted server
 * component: its link is in `bf-h` / `bf-m`.
 * `expectedHtml` is compared with scope comments erased, so
 * `exposure.hosted` carries the contract.
 */
export const fixture = createFixture({
  id: 'client-parent-server-fragment-grandchild',
  description: 'A fragment-rooted no-directive component two levels below a client component keeps a host link in its scope comment',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Rows } from './rows'
export function Panel({ name }: { name: string }) {
  const [open, setOpen] = createSignal(false)
  return (
    <>
      <button data-open={open() ? 'y' : 'n'} onClick={() => setOpen(v => !v)}>toggle</button>
      <Rows label={name} />
    </>
  )
}
`,
  components: {
    './rows.tsx': `
import { Pair } from './pair'
import { Note } from './note'
export function Rows({ label }: { label: string }) {
  return (
    <>
      <dt>kind</dt>
      <dd>person</dd>
      <Pair label={label} />
      <Note label={label} />
    </>
  )
}
`,
    './note.tsx': `
export function Note({ label }: { label: string }) {
  return <p className="note">{label}</p>
}
`,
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
    hosted: [
      { scope: 'test_s1', host: 'test', mount: 's1' },
      { scope: 'test_s1_s0', host: 'test_s1', mount: 's0' },
      { scope: 'test_s1_s1', host: 'test_s1', mount: 's1' },
    ],
  },
  expectedHtml: `
    <button bf="s0" data-open="n">toggle</button>
    <dt>kind</dt>
    <dd>person</dd>
    <dt>name</dt>
    <dd bf="s1"><!--bf:s0-->Ada<!--/--></dd>
    <p bf-s="test_s1_s1" bf="s1" class="note"><!--bf:s0-->Ada<!--/--></p>
  `,
})
