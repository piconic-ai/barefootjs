import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'module-const-inherited-key-child-prop-client',
  description: 'Defer the child call in module-const-inherited-key-child-prop to the client',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
function InheritedKeyChild(props: { v: string }) {
  return <b>{props.v}</b>
}
export function ModuleConstInheritedKeyChildProp() {
  const [show] = createSignal(true)
  const R = { k: 'v' }
  return (
    <p>
      {/* @client */ show() ? <InheritedKeyChild v={R.toString ? 'y' : 'n'} /> : null}
    </p>
  )
}
`,
  expectedHtml: `
    <p bf-s="test" bf="s2"><!--bf-cond-start:s0--><!--bf-cond-end:s0--></p>
  `,
})
