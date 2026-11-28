import { createFixture } from '../src/types'

/**
 * `{ b = fallback }` beside a body `const fallback` declared after the
 * const that reads `b`, with `b` supplied: the default never runs, so a
 * client mount renders `B`. The template's spelling of `b` is decided from
 * the whole body, so it never names a binding the template does not declare.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-scope-late-supplied',
  description: 'A supplied prop whose default names a module binding a later body const shadows renders the supplied value',
  source: `
'use client'
const fallback = 'module'
export function DestructureDefaultParamInlinedConstScopeLateSupplied({ b = fallback }: { b?: string }) {
  const local = [b]
  const fallback = 'local'
  return <p>{local[0]}|{fallback}</p>
}
`,
  props: { b: 'B' },
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->B<!--/-->|<!--bf:s1-->local<!--/--></p>
  `,
})
