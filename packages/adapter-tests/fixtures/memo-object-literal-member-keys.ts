import { createFixture } from '../src/types'

/**
 * The keys of a memo's object literal are read as written: two keys that
 * differ only by case, a key that is no identifier, an initialism (`id`), and
 * a key the object lacks, which renders nothing.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-member-keys',
  description: 'A member of an object memo is read by its exact key',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function MemoObjectLiteralMemberKeys() {
  const [a] = createSignal('v')
  const m = createMemo((): any => ({ name: a(), Name: 'upper', 'data-x': a() + '!', id: 'i' }))
  return <p>{m().name}|{m().Name}|{m()['data-x']}|{m().id}|{m().NAME}|{m().NAME ?? 'none'}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s6"><!--bf:s0-->v<!--/-->|<!--bf:s1-->upper<!--/-->|<!--bf:s2-->v!<!--/-->|<!--bf:s3-->i<!--/-->|<!--bf:s4--><!--/-->|<!--bf:s5-->none<!--/--></p>
  `,
})
