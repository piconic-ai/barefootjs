'use client'

import { createSignal } from '@barefootjs/client'

export function DestructuredPropCallbackCapture({ rows, flag }: {
  rows: { on: boolean }[]
  flag: boolean
}) {
  const count = rows.filter(_p => _p.on === flag).length
  const [selected, setSelected] = createSignal(0)
  return <button onClick={() => setSelected(count)}>{count}/{selected()}</button>
}
