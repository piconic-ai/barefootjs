import { createFixture } from '../src/types'

/**
 * The `@client` escape of `loop-row-preamble-module-const`: the loop renders
 * on the client only, so the server leaves the list empty.
 *
 * The list is a signal starting empty instead of the base's prop: the CSR
 * conformance run renders the client template with the fixture's props,
 * where a client-only loop over a prop renders its rows while the server
 * leaves them out (the `map-array-builder-body-client` precedent).
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-module-const-client',
  description: 'The /* @client */ escape of a loop row preamble reading a module const',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const o = { k: 1 }
export function LoopRowPreambleModuleConstClient() {
  const [rows] = createSignal<string[]>([])
  return <ul>{/* @client */ rows().map((r) => { const x = { k: o.k, id: r }; return <li key={r}>{x.k}:{x.id}</li> })}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s2"></ul>
  `,
})
