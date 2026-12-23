import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'component-const-callback-provider-value',
  description: 'A callback-computed component const handed to a context provider renders in a consumer',
  source: `
'use client'
import { createContext, useContext } from '@barefootjs/client'

const Label = createContext('')

function Kid() {
  const label = useContext(Label)
  return <i>{label}</i>
}

export function ComponentConstCallbackProviderValue(props: { b?: string[] }) {
  const { b = ['y'] } = props
  const joined = b.map(s => s).join('')
  return (
    <Label.Provider value={joined}>
      <div><Kid /></div>
    </Label.Provider>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><i bf-s="test_s0">y</i></div>
  `,
})
