import { createFixture } from '../src/types'

/**
 * A boolean renders nothing: a local function, a signal and a const holding an
 * `.includes()` / `.some()` result, and a block memo returning one, keep the
 * boolean type read off their text.
 */
export const fixture = createFixture({
  id: 'memo-type-boolean-reads-render-nothing',
  description: 'Boolean method results read through a function, a seed, a const and a block memo render nothing',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function MemoTypeBooleanReadsRenderNothing() {
  const [tags] = createSignal(['x', 'yyy'])
  const has = () => tags().includes('x')
  const [seeded] = createSignal(!tags() ? undefined : tags().includes('x'))
  const fixed = !tags() ? undefined : tags().some(t => t === 'x')
  const block = createMemo(() => { const key = 'x'; return tags()?.includes(key) })
  return <p>{has()}{seeded()}{fixed}{block()}</p>
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s4"><!--bf:s0--><!--/--><!--bf:s1--><!--/--><!--bf:s2--><!--/--><!--bf:s3--><!--/--></p>
  `,
})
