import { createFixture } from '../src/types'

/**
 * The twin of `destructure-default-param-inlined-const-scope` with the body
 * const declared after the const that reads the prop: an omitted `b` still
 * reads the module `fallback`. The client template reads the omitted prop
 * without its default (limitation `param-default-shadowed-by-body-binding`).
 */
export const fixture = createFixture({
  id: 'destructure-default-param-inlined-const-scope-late',
  description: 'A parameter default naming a module binding a later body const shadows resolves in parameter scope',
  source: `
'use client'
const fallback = 'module'
export function DestructureDefaultParamInlinedConstScopeLate({ b = fallback }: { b?: string }) {
  const local = [b]
  const fallback = 'local'
  return <p>{local[0]}|{fallback}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf:s0-->module<!--/-->|<!--bf:s1-->local<!--/--></p>
  `,
})
