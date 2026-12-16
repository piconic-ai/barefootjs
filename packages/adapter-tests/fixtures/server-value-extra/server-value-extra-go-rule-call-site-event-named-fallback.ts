import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-event-named-fallback',
  description: 'The command dialog falls back to an inline event handler',
  source: `
'use client'
function Dialog({ onOpenChange }: { onOpenChange: () => void }) {
  return <button onClick={onOpenChange}>Pick</button>
}

export function CommandDialog(props: { word: string; onOpenChange?: () => void }) {
  return <div><Dialog onOpenChange={props.onOpenChange ?? (() => {})} /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s0">Pick</button></div>
  `,
})
