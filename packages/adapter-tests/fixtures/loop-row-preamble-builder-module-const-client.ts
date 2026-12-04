import { createFixture } from '../src/types'

/**
 * The `@client` escape of `loop-row-preamble-builder-module-const`: the loop
 * renders on the client only, so the server leaves the body empty.
 *
 * The list is a signal starting empty instead of the base's prop: the CSR
 * conformance run renders the client template with the fixture's props,
 * where a client-only loop over a prop renders its rows while the server
 * leaves them out (the `map-array-builder-body-client` precedent).
 */
export const fixture = createFixture({
  id: 'loop-row-preamble-builder-module-const-client',
  description: 'The /* @client */ escape of a loop row preamble building cells bounded by a module const',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const COLS = { n: 2 }
export function LoopRowPreambleBuilderModuleConstClient() {
  const [rows] = createSignal<string[]>([])
  return (
    <table>
      <tbody>
        {/* @client */ rows().map((r) => {
          const cells = []
          for (let i = 0; i < COLS.n; i++) cells.push(<td>c</td>)
          return <tr key={r}>{cells}</tr>
        })}
      </tbody>
    </table>
  )
}
`,
  expectedHtml: `
    <table bf-s="test"><tbody bf="s1"></tbody></table>
  `,
})
