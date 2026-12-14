import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-getter-seed',
  description: 'A descendant calls a provider getter that reads a prop-derived memo',
  source: `
'use client'
import { createContext, createMemo, useContext } from '@barefootjs/client'

const Ctx = createContext({ get: () => 0, onChange: () => {} })

function Reader() {
  const ctx = useContext(Ctx)
  return <p>{ctx.get()}</p>
}

export function Example(props: { n: number }) {
  const count = createMemo(() => props.n + 1)
  return (
    <div>
      <Ctx.Provider value={{ get: () => count(), onChange: () => {} }}>
        <Reader />
      </Ctx.Provider>
    </div>
  )
}
`,
  props: { n: 4 },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0"><!--bf:s0-->5<!--/--></p></div>
  `,
})
