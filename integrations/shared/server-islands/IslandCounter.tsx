'use client'

import { createSignal } from '@barefootjs/client'

interface IslandCounterProps {
  label: string
  initial?: number
}

/**
 * A client component a server component renders. It is its own hydration
 * root: its props reach the browser, the server component's do not.
 */
export function IslandCounter(props: IslandCounterProps) {
  const [count, setCount] = createSignal(props.initial ?? 0)

  return (
    <div className="island-counter" data-label={props.label}>
      <span className="island-counter-label">{props.label}</span>
      <span className="island-counter-value">{count()}</span>
      <button className="btn island-counter-increment" onClick={() => setCount(n => n + 1)}>+1</button>
    </div>
  )
}
