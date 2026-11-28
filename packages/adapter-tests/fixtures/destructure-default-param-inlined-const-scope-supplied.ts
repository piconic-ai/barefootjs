import { createFixture } from '../src/types'

/**
 * `{ b = fallback }` beside a body `const fallback` declared before the
 * const that reads `b`, with `b` supplied: the default never runs, so a
 * client mount renders `B` whichever way the template spells the default.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-scope-supplied',
  description: 'A supplied prop whose default names a module binding a body const shadows renders the supplied value',
  source: `
'use client'
const fallback = 'module'
export function DestructureDefaultParamInlinedConstScopeSupplied({ b = fallback }: { b?: string }) {
  const fallback = 'local'
  const local = [b]
  return <p>{local[0]}|{fallback}</p>
}
`,
  props: { b: 'B' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->B<!--/-->|<!--bf:s1-->local<!--/--></p>
  `,
})
