import { createFixture } from '../src/types'

/**
 * A const no template can compute, provided whole to a consumer that reads it
 * during the server render. The compiler cannot tell what a provider's
 * consumers read, so it does not refuse.
 */
export const fixture = createFixture({
  id: 'component-const-unreadable-provided-whole',
  description: 'An unreadable component const provided as context renders in the consumer (#4159)',
  source: `
'use client'
import { createContext, useContext } from '@barefootjs/client'
const Joined = createContext('')
function Reader() {
  const value = useContext(Joined)
  return <i>{value}</i>
}

export function ComponentConstUnreadableProvidedWhole(props: { b?: string[] }) {
  const { b = ['yz'] } = props
  const joined = b.map(([first]) => first).join('')
  return (
    <Joined.Provider value={joined}>
      <div><Reader /></div>
    </Joined.Provider>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0">y</i></div>
  `,
})
