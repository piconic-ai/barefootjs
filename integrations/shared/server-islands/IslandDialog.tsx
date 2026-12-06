'use client'

import { createSignal, createPortal, isSSRPortal } from '@barefootjs/client'

interface IslandDialogProps {
  title: string
  children?: unknown
}

/**
 * A `"use client"` dialog whose panel is portaled to `document.body` (the
 * ref-callback pattern `PortalExample` uses). A server component renders it
 * and composes its children, so whatever the server put inside the panel
 * ends up at the portal outlet, away from the dialog's own root.
 */
export function IslandDialog(props: IslandDialogProps) {
  const [open, setOpen] = createSignal(false)

  const moveToBody = (el: HTMLElement) => {
    if (el && el.parentNode !== document.body && !isSSRPortal(el)) {
      const ownerScope = el.closest('[bf-s]') ?? undefined
      createPortal(el, document.body, { ownerScope })
    }
  }

  return (
    <div className="island-dialog">
      <button type="button" className="btn island-dialog-open" onClick={() => setOpen(true)}>
        Open {props.title}
      </button>
      <div className="island-dialog-panel" role="dialog" hidden={!open()} ref={moveToBody}>
        <h3 className="island-dialog-title">{props.title}</h3>
        {props.children}
        <button type="button" className="btn island-dialog-close" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </div>
  )
}
