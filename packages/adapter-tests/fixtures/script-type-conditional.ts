import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-conditional',
  description: 'Script types support conditional values',
  source: `
'use client'
export function ScriptTypeConditional({ on, off, kind }: { on: boolean; off: boolean; kind?: string }) {
  return (
    <div>
      <script type={on ? 'module' : undefined}></script>
      <script type={off ? 'module' : undefined}></script>
      <script type={on ? kind : 'module'}></script>
    </div>
  )
}
`,
  props: { on: true, off: false },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="module"></script>
      <script bf="s1"></script>
      <script bf="s2"></script>
    </div>
  `,
})
