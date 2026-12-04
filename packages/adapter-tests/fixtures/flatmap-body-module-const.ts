import { createFixture } from '../src/types'

/**
 * A statement-carrying `.flatMap()` body whose early return reads a module
 * const: the client template evaluates the body at module scope, so it has
 * to see the const's value.
 */
export const fixture = createFixture({
  id: 'flatmap-body-module-const',
  description: 'A flatMap body reading a module const renders every leaf in the client template',
  source: `
'use client'
const MAX = 2
export function FlatmapBodyModuleConst({ groups }: { groups: { id: string; tags: string[] }[] }) {
  return <ul>{groups.flatMap((g) => {
    if (g.tags.length > MAX) return []
    return g.tags.map((t) => <li key={t}>{t}</li>)
  })}</ul>
}
`,
  escapes: [{ kind: 'client-directive', fixture: 'flatmap-body-module-const-client' }],
  props: { groups: [{ id: 'a', tags: ['x', 'y'] }, { id: 'b', tags: ['p', 'q', 'r'] }, { id: 'c', tags: ['z'] }] },
  expectedHtml: `
    <ul bf-s="test" bf="s0">
      <li data-key="x">x</li>
      <li data-key="y">y</li>
      <li data-key="z">z</li>
    </ul>
  `,
})
