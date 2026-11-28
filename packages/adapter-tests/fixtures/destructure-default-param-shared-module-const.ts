import { createFixture } from '../src/types'

/**
 * Two parameter props defaulting to one module array const (`const shared =
 * ['x']`, `{ a = shared, b = shared }`), compared with each other, with the
 * const read directly in markup, and through a component-scope const: JS
 * evaluates the module const once, so with both props omitted every
 * comparison is `same`. The client template binds the const once and both
 * prop defaults read that binding. The template adapters refuse the
 * comparisons (BF101); the strict-equality twins show the escape.
 */
export const fixture = createFixture({
  id: 'destructure-default-param-shared-module-const',
  description: 'Parameter defaults naming one module array const and a direct read of it see one array',
  escapes: [
    { kind: 'rewrite', fixture: 'strict-equality-reference-rewrite' },
    { kind: 'client-directive', fixture: 'strict-equality-reference-client' },
  ],
  source: `
'use client'
const shared = ['x']
export function DestructureDefaultParamSharedModuleConst({ a = shared, b = shared }: { a?: string[]; b?: string[] }) {
  const pair = [a, b]
  return <p>{a === b ? 'same' : 'different'}|{a === shared ? 'same' : 'different'}|{pair[1] === shared ? 'same' : 'different'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s3"><!--bf-cond-start:s0-->same<!--bf-cond-end:s0-->|<!--bf-cond-start:s1-->same<!--bf-cond-end:s1-->|<!--bf-cond-start:s2-->same<!--bf-cond-end:s2--></p>
  `,
})
