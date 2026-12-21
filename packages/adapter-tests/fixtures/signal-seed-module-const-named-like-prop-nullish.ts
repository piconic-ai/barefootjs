import { createFixture } from '../src/types'

/**
 * The full repro of #4039: `const children = 'module'` at module scope,
 * `createSignal(children ?? 'missing')` in a component that also declares
 * an optional `children` prop it never reads. go-template rendered the seed
 * empty where Hono renders `module`.
 */
export const fixture = createFixture({
  id: 'signal-seed-module-const-named-like-prop-nullish',
  description: 'A signal seeded by a nullish fallback over a module const named like a prop renders the module const (#4039)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const children = 'module'
export function SignalSeedModuleConstNamedLikePropNullish(props: { children?: unknown }) {
  const [v] = createSignal(children ?? 'missing')
  return <b>{v()}</b>
}
`,
  props: {},
  expectedHtml: `
    <b bf-s="test" bf="s1"><!--bf:s0-->module<!--/--></b>
  `,
})
