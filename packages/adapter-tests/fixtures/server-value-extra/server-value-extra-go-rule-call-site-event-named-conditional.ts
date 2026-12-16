import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-event-named-conditional',
  description: 'Both branches of a conditional child input supply event callbacks',
  source: `
'use client'
function Child({ onOpenChange }: { onOpenChange: () => void }) {
  return <button onClick={onOpenChange}>Pick</button>
}

export function Parent(props: { word: string; onOpenChange?: () => void }) {
  const open = () => console.log("open")
  const close = () => console.log("close")
  return <div><Child onOpenChange={props.word ? open : close} /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s0">Pick</button></div>
  `,
})
