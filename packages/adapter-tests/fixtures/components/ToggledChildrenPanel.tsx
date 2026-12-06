'use client'

// Child for the `server-component-toggled-children-{open,closed}`
// fixtures: shows and hides the children it was given with a conditional.
import { createSignal } from '@barefootjs/client'

export function ToggledChildrenPanel(props: { defaultOpen?: boolean; children?: any }) {
  const [open, setOpen] = createSignal(props.defaultOpen ?? false)
  return (
    <div className="panel">
      <button onClick={() => setOpen(v => !v)}>toggle</button>
      {open() && props.children}
    </div>
  )
}
