'use client'

// Test fixture: where the children of a component that is itself the loop row
// render in a row added on the client. `Nested` places them inside a `<span>`,
// `Fallback` reads them with a fallback. A row present at the first render and
// a row `add` appends have to look the same.

import { createSignal } from '@barefootjs/client'

function Nested(props: { children?: any }) {
  return <li><span className="target">{props.children}</span></li>
}

function Fallback(props: { children?: any }) {
  return <li>{props.children || 'empty'}</li>
}

export function LoopRowAddedChildren() {
  const [rows, setRows] = createSignal<string[]>(['a'])
  return (
    <div>
      <button type="button" className="add" onClick={() => setRows([...rows(), 'b'])}>add</button>
      <ul className="nested">{rows().map((row) => <Nested key={row} children={row} />)}</ul>
      <ul className="fallback">{rows().map((row) => <Fallback key={row} children={row} />)}</ul>
    </div>
  )
}
