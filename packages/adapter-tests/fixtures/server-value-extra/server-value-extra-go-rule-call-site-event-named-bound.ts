import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-event-named-bound',
  description: 'A bound function is a child event callback',
  source: `
'use client'
function Child({ onOpenChange }: { onOpenChange: () => void }) {
  return <button onClick={onOpenChange}>Pick</button>
}

export function Parent(props: { word: string; onOpenChange?: () => void }) {
  const handle = () => console.log("pick")
  return <div><Child onOpenChange={handle.bind(null)} /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s0">Pick</button></div>
  `,
})
