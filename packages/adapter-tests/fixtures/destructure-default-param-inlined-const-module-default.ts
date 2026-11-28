import { createFixture } from '../src/types'

/**
 * A parameter default naming a module const the body does not shadow
 * (`{ b = fallback }`, `const local = [b]`): an omitted `b` reads the module
 * value. The client template evaluates the default where it can read that
 * const, not only where the init body can.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-module-default',
  description: 'An inlined const reading a parameter prop whose default names a module const applies the default',
  source: `
'use client'
const fallback = 'module'
export function DestructureDefaultParamInlinedConstModuleDefault({ b = fallback }: { b?: string }) {
  const local = [b]
  return <p>{local[0] ?? 'empty'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->module<!--/--></p>
  `,
  dataPoints: [
    { name: 'b-present', props: { b: 'B' } },
  ],
})
