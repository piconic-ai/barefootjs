import { createFixture } from '../src/types'

/**
 * The `@client` escape of `loop-row-preamble-init-only-local`: the loop
 * renders on the client only, so the server leaves the list empty.
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-init-only-local-client',
  description: 'The /* @client */ escape of a loop row preamble reading an init-only const',
  source: `
'use client'
export function LoopRowPreambleInitOnlyLocalClient({ rows }: { rows: string[] }) {
  function suffix() {
    const s = '!'
    return s
  }
  const mark = suffix()
  return <ul>{/* @client */ rows.map((r) => { const label = r + mark; return <li key={r}>{label}</li> })}</ul>
}
`,
  props: { rows: ['a', 'b'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1"></ul>
  `,
})
