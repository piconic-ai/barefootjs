import { createFixture } from '../src/types'

/**
 * The full repro of #4018: `const mk = () => ({ k: V })`, `const B = mk()`,
 * `createSignal(B.k)` read in an attribute and in text. blade, twig and go-
 * template rendered the seed empty where Hono renders `v`. The direct read
 * (no signal) is `module-helper-reads-module-const`.
 */
export const fixture = createFixture({
  id: 'signal-seed-module-helper-const-member',
  description: 'A signal seeded from a const built by a module helper that reads a module const renders the member (#4018)',
  escapes: [{ kind: 'client-directive', fixture: 'signal-seed-module-helper-const-member-client' }],
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const V = 'v'
const mk = () => ({ k: V })
const B = mk()
export function SignalSeedModuleHelperConstMember() {
  const [s] = createSignal(B.k)
  return <p title={s()}>{s()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1" title="v"><!--bf:s0-->v<!--/--></p>
  `,
})
