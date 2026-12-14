import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-getter-seed',
  description: 'A provider getter reads a memo derived from a prop',
  source: `
'use client'
import { createContext, createMemo } from '@barefootjs/client'
const Ctx = createContext({})
export function Example(props: { n: number }) {
  const count = createMemo(() => props.n + 1)
  return (
    <div>
      <Ctx.Provider value={{ get: () => count(), onChange: () => {} }}>
        <p>{count()}</p>
      </Ctx.Provider>
    </div>
  )
}
`,
  props: { n: 4 },
  expectedHtml: `
    <div bf-s="test"><p bf="s1"><!--bf:s0-->5<!--/--></p></div>
  `,
})
