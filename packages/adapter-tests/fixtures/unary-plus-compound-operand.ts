import { createFixture } from '../src/types'

/**
 * Unary plus over a compound operand under another operator. An operand
 * already proven a number is emitted without a runtime call, so the source
 * grouping has to survive: `a * +(a - b)` is `10` for `a = 5, b = 3`, not
 * `a * a - b`.
 */
export const fixture = createFixture({
  id: 'unary-plus-compound-operand',
  description: 'Unary plus over a compound operand keeps its grouping (a * +(a - b) → 10)',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
export function UnaryPlusCompoundOperand() {
  const [a] = createSignal(5)
  const [b] = createSignal(3)
  return (
    <p data-product={a() * +(a() - b())}>
      <span>{a() * +(a() - b())}</span>
      <span>{a() - +(b() - 1)}</span>
      <span>{+(a() - b()) * 4}</span>
    </p>
  )
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s6" data-product="10">
      <span bf="s1"><!--bf:s0-->10<!--/--></span>
      <span bf="s3"><!--bf:s2-->3<!--/--></span>
      <span bf="s5"><!--bf:s4-->8<!--/--></span>
    </p>
  `,
})
