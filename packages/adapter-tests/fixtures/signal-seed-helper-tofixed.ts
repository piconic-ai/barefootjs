import { createFixture } from '../src/types'

/**
 * Item 3 of #4007: `const fixed = () => (1 + 2).toFixed(1)` and
 * `createSignal(fixed())`. go-template rendered the seed empty where Hono
 * renders `3.0`.
 */
export const fixture = createFixture({
  id: 'signal-seed-helper-tofixed',
  description: 'A signal seeded through a helper returning (1 + 2).toFixed(1) renders the formatted number (#4007)',
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-helper-tofixed-client' }],
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function SignalSeedHelperToFixed() {
  const fixed = () => (1 + 2).toFixed(1)
  const [v] = createSignal(fixed())
  return <p>{v()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->3.0<!--/--></p>
  `,
})
