import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-props',
  description: 'Script types support nullable signals, mixed-case names and SVG script elements',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'

export function ScriptTypeProps(props: { type?: string; missing?: string }) {
  const [kind] = createSignal<string | undefined>(props.missing)
  return (
    <div>
      <script type={kind()}></script>
      <script TYPE={props.type}></script>
      <svg><script type={props.type}></script></svg>
    </div>
  )
}
`,
  props: { type: 'module' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0"></script>
      <script TYPE="module" bf="s1"></script>
      <svg><script bf="s2" type="module"></script></svg>
    </div>
  `,
})
