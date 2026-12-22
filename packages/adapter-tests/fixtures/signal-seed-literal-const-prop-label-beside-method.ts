import { createFixture } from '../src/types'

/**
 * Item 3 of #3985 with a member read from a prop
 * (`label: props.title ?? 'ok'`). Every template adapter refuses it (BF101)
 * because of the function member; without that member it renders.
 */
export const fixture = createFixture({
  id: 'signal-seed-literal-const-prop-label-beside-method',
  description: 'A signal seeded from a prop-derived literal const member renders it when the object also holds a function (#3985)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedLiteralConstPropLabelBesideMethod(props: { title?: string }) {
  const api = { label: props.title ?? 'ok', count: () => 1 }
  const [s] = createSignal(api.label)
  return <p>{s()}</p>
}
`,
  props: {},
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-literal-const-prop-label-beside-method-client' }],
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->ok<!--/--></p>
  `,
})
