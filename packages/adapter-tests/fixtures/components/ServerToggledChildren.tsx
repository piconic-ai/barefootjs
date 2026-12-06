// Fixture-only root for `server-component-toggled-children-{open,closed}`:
// a component without the directive (a server component) passes JSX
// children to a `"use client"` component that shows and hides them with
// `{open() && props.children}`.
import { ToggledChildrenPanel } from './ToggledChildrenPanel'

export function ServerToggledChildren({ name, open }: { name: string; open: boolean }) {
  return (
    <section>
      <ToggledChildrenPanel defaultOpen={open}>
        <p className="note">{name}</p>
      </ToggledChildrenPanel>
    </section>
  )
}
