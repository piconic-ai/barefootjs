import { createFixture } from '../src/types'

/**
 * Composite loop row whose nested child has an object-literal memo reading the per-row prop in bracket form: `createMemo<Record<string, number>>(() => ({ value: props["n"] * 2 }))`. Rows carry distinct `n`, so a child built once shows the first row value in every row.
 */
export const fixture = createFixture({
  id: 'composite-row-child-derived-object-memo-bracket',
  description: 'Nested child in a dynamic loop row has an object-literal memo reading the per-row prop in bracket form',
  componentName: 'CompositeRowChildDerivedObjectMemoBracket',
  source: `
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
type Row = { id: number; label: string; n: number }
function Badge(props: { text: string; n: number }) {
  const dbl = createMemo<Record<string, number>>(() => ({ value: props['n'] * 2 }))
  return <span class="badge">{props.text}:{dbl().value}</span>
}
export function CompositeRowChildDerivedObjectMemoBracket(props: { rows: Row[] }) {
  const [rows] = createSignal<Row[]>(props.rows)
  return (
    <ul>
      {rows().map(row => (
        <li key={row.id}>
          <Badge text={row.label} n={row.n} />
        </li>
      ))}
    </ul>
  )
}
`,
  props: { rows: [{ id: 1, label: 'one', n: 3 }, { id: 2, label: 'two', n: 5 }] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="1"><span bf-s="test_s0" bf="s2" class="badge"><!--bf:s0-->one<!--/-->:<!--bf:s1-->6<!--/--></span></li>
      <li data-key="2"><span bf-s="test_s0" bf="s2" class="badge"><!--bf:s0-->two<!--/-->:<!--bf:s1-->10<!--/--></span></li>
    </ul>
  `,
})
