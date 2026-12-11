import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-rest',
  description: 'A script type can read a key from a closed rest bag',
  source: `
'use client'
export function ScriptTypeRest({ label, ...rest }: { label: string; type?: string }) {
  return <div title={label}><script type={rest.type}></script></div>
}
`,
  props: { label: 'scripts', type: 'module' },
  expectedHtml: `
    <div bf-s="test" bf="s0" title="scripts"><script type="module"></script></div>
  `,
})
