import { createFixture } from '../src/types'

export const fixture = createFixture({
  id: 'script-type-spread',
  description: 'A literal script type survives an open spread without a type key',
  source: `
'use client'
export function ScriptTypeSpread({ ...rest }: { [key: string]: any }) {
  return <div><script type="module" {...rest}></script></div>
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test"><script bf="s0" type="module"></script></div>
  `,
})
