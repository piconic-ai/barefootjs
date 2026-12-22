import { createFixture } from '../src/types'

/**
 * Values the server only hands on: a const of functions passed to a child
 * that never reads it, and rows holding handlers provided as context. No
 * template can compute them, and none has to.
 */
export const fixture = createFixture({
  id: 'component-const-handlers-handed-on',
  description: 'A component const holding handlers is handed to a child and a provider without a refusal (#4159)',
  source: `
'use client'
import { createContext } from '@barefootjs/client'
const Actions = createContext<unknown>(null)
function Kid(props: { items?: unknown }) {
  return <i>kid</i>
}

export function ComponentConstHandlersHandedOn(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const handlers = b.map(r => () => { console.log(r); console.log(1) })
  const rows = b.map(r => ({ r, go: () => console.log(r) }))
  return (
    <Actions.Provider value={{ rows }}>
      <div><Kid items={handlers} /></div>
    </Actions.Provider>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0">kid</i></div>
  `,
})
