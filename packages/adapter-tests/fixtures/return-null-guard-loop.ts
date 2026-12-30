import { createFixture } from '../src/types'

/**
 * Keyed list rows that a `return null` guard hides. A hidden row is still one
 * row (its scope pair), so hydration pairs every later item with its own row.
 */
export const fixture = createFixture({
  id: 'return-null-guard-loop',
  description: 'Keyed rows hidden by a `return null` guard',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Row } from './row'
export function ReturnNullGuardLoop() {
  const [items] = createSignal([
    { id: 'a', show: true },
    { id: 'b', show: false },
    { id: 'c', show: true },
  ])
  return (
    <ul>
      {items().map(item => <Row key={item.id} show={item.show} name={item.id} />)}
    </ul>
  )
}
`,
  components: {
    './row.tsx': `
'use client'
export function Row(props: { show: boolean; name: string }) {
  if (!props.show) return null
  return <li>{props.name}</li>
}
`,
  },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li bf-c="s2" bf="s1" data-key="a"><!--bf:s0-->a<!--/--></li>
      <!--bf-cond-start:s2-->
      <!--bf-cond-end:s2-->
      <li bf-c="s2" bf="s1" data-key="c"><!--bf:s0-->c<!--/--></li>
    </ul>
  `,
})
