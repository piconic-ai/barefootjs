import { createFixture } from '../src/types'

/**
 * A memo filtering or slicing a typed signal of objects, rendered as a list:
 * each row keeps its fields, and the predicate reads the signal it closes over.
 */
export const fixture = createFixture({
  id: 'memo-filtered-signal-rows-fields',
  description: 'Rows of a memo filtering or slicing a signal of objects render their fields',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Todo = { id: string; title: string; done: boolean }
export function MemoFilteredSignalRowsFields() {
  const [todos] = createSignal<Todo[]>([
    { id: 't1', title: 'one', done: false },
    { id: 't2', title: 'two', done: true },
  ])
  const [hideDone] = createSignal(true)
  const open = createMemo(() => todos().filter(t => !hideDone() || !t.done))
  const rest = createMemo(() => todos().slice(1))
  return (
    <div>
      <ul>{open().map(t => <li key={t.id}>{t.title}</li>)}</ul>
      <ol>{rest().map(t => <li key={t.id}>{t.title}</li>)}</ol>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1"><li data-key="t1"><!--bf:s0-->one<!--/--></li></ul>
      <ol bf="s3"><li data-key="t2"><!--bf:s2-->two<!--/--></li></ol>
    </div>
  `,
})
