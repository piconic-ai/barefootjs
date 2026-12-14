import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-provider-empty-filter',
  description: 'An empty filter seed is read in a provider field and in text',
  source: `
'use client'
import { createContext, createMemo, createSignal } from '@barefootjs/client'
const Ctx = createContext({})
export function Example() {
  const [entries] = createSignal<string[]>([])
  const [search] = createSignal('')
  const matches = (entry: string, s: string) => entry.includes(s)
  const visibleItems = createMemo(() => {
    const s = search()
    return entries().filter(entry => matches(entry, s))
  })
  return (
    <div>
      <Ctx.Provider value={{ items: visibleItems(), onChange: () => {} }}>
        <p>{visibleItems().length}</p>
      </Ctx.Provider>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test"><p bf="s1"><!--bf:s0-->0<!--/--></p></div>
  `,
})
