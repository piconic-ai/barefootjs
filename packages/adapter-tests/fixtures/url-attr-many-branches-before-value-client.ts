import { createFixture } from '../src/types'

/**
 * `/* @client *​/` twin of `url-attr-many-branches-before-value`: the client
 * sets the attribute at hydration, so the server omits it.
 */
export const fixture = createFixture({
  id: 'url-attr-many-branches-before-value-client',
  description: 'A /* @client */ URL with many lookups defers the attribute to the browser',
  source: `
'use client'
const PART: Record<'none' | 'path' | 'query', string> = { none: '', path: '/x', query: '?q=' }
export function UrlAttrManyBranchesBeforeValueClient({ a, k }: { a: string; k: 'none' | 'path' | 'query' }) {
  return (
    <div>
      <a href={/* @client */ \`\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${a}\`}>link</a>
    </div>
  )
}
`,
  props: { a: 'x', k: 'none' },
  expectedHtml: `
    <div bf-s="test"><a bf="s0">link</a></div>
  `,
})
