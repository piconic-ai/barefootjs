import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-event-named-getter-function',
  description: 'A signal getter can supply a function as a child event callback',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
function Child({ onOpenChange }: { onOpenChange: () => void }) {
  return <button onClick={onOpenChange}>Pick</button>
}

export function Parent(props: { word: string; onOpenChange?: () => void }) {
  const [handler] = createSignal(() => console.log("pick"))
  return <div><Child onOpenChange={handler()} /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s0">Pick</button></div>
  `,
})
