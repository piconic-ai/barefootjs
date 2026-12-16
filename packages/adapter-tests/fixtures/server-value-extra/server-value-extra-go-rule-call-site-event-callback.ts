import { createFixture } from '../../src/types'

export const fixture = createFixture({
  id: 'server-value-extra-go-rule-call-site-event-callback',
  description: 'An event-named callback is delivered at hydration',
  source: `
'use client'
function Child({ value, label = value, onPick }: { value: string; label?: string; onPick: () => void }) { return <button onClick={onPick}>{label}</button> }

export function Parent(props: { word: string }) {
  return <div><Child value={"Pick"} onPick={() => console.log("pick")} /></div>
}
`,
  props: { word: 'first-second' },
  expectedHtml: `
    <div bf-s="test"><button bf-s="test_s0" bf="s1"><!--bf:s0-->Pick<!--/--></button></div>
  `,
})
