import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-context-client',
  description: 'Defer the memo that reads the enclosing provider value',
  source: `
'use client'
import { createContext, createMemo, useContext } from '@barefootjs/client'
const LabelContext = createContext({ label: 'default' })
function Reader() {
  const ctx = useContext(LabelContext)
  const label = createMemo(() => ctx.label)
  return <p>{/* @client */ label()}</p>
}
export function C() {
  return <div><LabelContext.Provider value={{ label: 'provided' }}><Reader /></LabelContext.Provider></div>
}
`,
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0--><!--/--></p></div>
  `,
})
