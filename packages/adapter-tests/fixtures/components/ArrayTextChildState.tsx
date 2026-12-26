'use client'

/**
 * An array held in state and read as a text child: a signal, a memo of it, a
 * method result, a ternary arm and a row field. A click replaces the array,
 * so the client's update prints the same text the server rendered.
 */
import { createMemo, createSignal } from '@barefootjs/client'

export function ArrayTextChildState({ initial }: { initial: string[] }) {
  const [tags, setTags] = createSignal(initial)
  const [mixed, setMixed] = createSignal<(string | number | boolean | null)[]>(['m', null, true, 1.5])
  const [rows, setRows] = createSignal([{ id: '1', cells: ['r', 's'] }])
  const same = createMemo(() => tags())
  const again = createMemo(() => same())
  const rest = createMemo(() => tags().slice(1))
  const update = () => {
    setTags(['c,d', '<i>', 'e'])
    setMixed([false, 0, 'n'])
    setRows([{ id: '1', cells: ['t', 'u'] }, { id: '2', cells: ['v', 'w'] }])
  }
  return (
    <div>
      <button className="update" onClick={update}>update</button>
      <button className="clear" onClick={() => setTags([])}>clear</button>
      <p className="signal">{tags()}</p>
      <p className="mixed">{mixed()}</p>
      <p className="memo">{again()}</p>
      <p className="rest">{rest()}</p>
      <p className="ternary">{tags().length > 0 ? tags() : 'none'}</p>
      <ul>{rows().map(row => <li key={row.id}>{row.cells}</li>)}</ul>
    </div>
  )
}
