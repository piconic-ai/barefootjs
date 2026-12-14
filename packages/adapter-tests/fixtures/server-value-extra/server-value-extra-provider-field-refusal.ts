import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-field-refusal',
  description: 'A provider field reads a memo that calls a local function with an argument',
  source: `
'use client'
import { createContext, createMemo } from '@barefootjs/client'
const Ctx = createContext({})
export function Example(props: { x: string }) {
  const compare = (x: string) => x.localeCompare('m')
  const count = createMemo(() => compare(props.x))
  return (
    <div>
      <Ctx.Provider value={{ count: count(), onChange: () => {} }}>
        <p>Child</p>
      </Ctx.Provider>
    </div>
  )
}
`,
  props: { x: 'z' },
  expectedHtml: `
    <div bf-s="test"><p>Child</p></div>
  `,
})
