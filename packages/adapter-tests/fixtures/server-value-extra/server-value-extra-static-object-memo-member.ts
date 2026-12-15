import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-static-object-memo-member',
  description: 'A memo exposes a member of a settled module object',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
const CFG = { row: { title: 'x' } }
export function C() {
  const value = createMemo(() => CFG.row)
  return <p>{value().title}</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s1"><!--bf:s0-->x<!--/--></p>
  `,
})
