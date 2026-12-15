import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-event-like-key',
  description: 'Event-like keys carry context data alongside a callback',
  source: `
'use client'
import { createContext, useContext } from '@barefootjs/client'

type Status = { onDuty: string; onStandby: string; onSelect: number; onEnabled: boolean; onMeta: { label: string }; onItems: string[]; onChange: (n: number) => void }
const StatusContext = createContext<Status>({ onDuty: 'off', onStandby: 'off', onSelect: 0, onEnabled: false, onMeta: { label: 'idle' }, onItems: ['none'], onChange: n => {} })

function Reader() {
  const status = useContext(StatusContext)
  return <p>{status.onDuty}|{status.onStandby}|{status.onSelect}|{status.onEnabled ? 'enabled' : 'disabled'}|{status.onMeta.label}|{status.onItems[0]}</p>
}

export function Parent() {
  return (
    <div>
      <StatusContext.Provider value={{ onDuty: 'on', onStandby: 'off', onSelect: 2, onEnabled: true, onMeta: { label: 'live' }, onItems: ['first'], onChange: n => {} }}>
        <Reader />
      </StatusContext.Provider>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test"><p bf-s="test_s0">on|off|2|enabled|live|first</p></div>
  `,
})
