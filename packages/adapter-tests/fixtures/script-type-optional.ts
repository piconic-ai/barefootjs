import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-optional',
  description: 'Optional script types render a supplied value and omit a missing one',
  source: `
'use client'
export function ScriptTypeOptional({ kind, missing }: { kind?: string; missing?: string }) {
  return <div><script type={kind}></script><script type={missing}></script></div>
}
`,
  props: { kind: 'module' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="module"></script>
      <script bf="s1"></script>
    </div>
  `,
})
