import { createFixture } from '../src/types'

/**
 * The `@client` escape of `flatmap-body-module-const`: the loop renders on
 * the client only, so the server leaves the list empty.
 *
 * The list is a signal starting empty instead of the base's prop: the CSR
 * conformance run renders the client template with the fixture's props,
 * where a client-only loop over a prop renders its rows while the server
 * leaves them out (the `map-array-builder-body-client` precedent).
 */
export const fixture = createFixture({
  id: 'flatmap-body-module-const-client',
  description: 'The /* @client */ escape of a flatMap body reading a module const',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
const MAX = 2
export function FlatmapBodyModuleConstClient() {
  const [groups] = createSignal<{ id: string; tags: string[] }[]>([])
  return <ul>{/* @client */ groups().flatMap((g) => {
    if (g.tags.length > MAX) return []
    return g.tags.map((t) => <li key={t}>{t}</li>)
  })}</ul>
}
`,
  expectedHtml: `
    <ul bf-s="test" bf="s0"></ul>
  `,
})
