import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-field-seed',
  description: 'A descendant reads a prop-derived memo value from a provider field',
  source: `
'use client'
import { createContext, createMemo, useContext } from '@barefootjs/client'

const Ctx = createContext({ count: 0, onChange: () => {} })

function Reader() {
  const ctx = useContext(Ctx)
  return <p>{ctx.count}</p>
}

export function Example(props: { n: number }) {
  const count = createMemo(() => props.n + 1)
  return (
    <div>
      <Ctx.Provider value={{ count: count(), onChange: () => {} }}>
        <Reader />
      </Ctx.Provider>
    </div>
  )
}
`,
  props: { n: 4 },
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0">5</p></div>
  `,
})
