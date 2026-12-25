import { createFixture } from '../src/types'

/**
 * A memo spreading a declared object prop, alone and followed by an entry of
 * its own. The prop has a named type, so a typed backend holds it as a struct.
 * `note` is absent, so its reads take the fallback.
 */
export const fixture = createFixture({
  id: 'memo-object-literal-spread-prop',
  description: 'A memo spreading an object prop renders the spread members',
  source: `
'use client'
import { createMemo } from '@barefootjs/client'
type Item = { name: string; dataUrl: string; note?: string }
export function MemoObjectLiteralSpreadProp(props: { item: Item }) {
  const copy = createMemo(() => ({ ...props.item }))
  const more = createMemo(() => ({ ...props.item, count: 1 }))
  return <p>{copy().name}|{copy().dataUrl}|{copy().note ?? 'none'}|{more().name}|{more().note ?? 'none'}|{more().count}</p>
}
`,
  props: { item: { name: 'n', dataUrl: '/u' } },
  expectedHtml: `
    <p bf-s="test" bf="s6"><!--bf:s0-->n<!--/-->|<!--bf:s1-->/u<!--/-->|<!--bf:s2-->none<!--/-->|<!--bf:s3-->n<!--/-->|<!--bf:s4-->none<!--/-->|<!--bf:s5-->1<!--/--></p>
  `,
})
