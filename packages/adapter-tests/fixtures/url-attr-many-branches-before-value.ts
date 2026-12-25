import { createFixture } from '../src/types'

/**
 * `url-attr-branch-before-value` with many lookups in one URL, each of which
 * may leave the value at the start, in the path or in the query.
 */
export const fixture = createFixture({
  id: 'url-attr-many-branches-before-value',
  description: 'A value after many lookups that reach different parts of a URL renders',
  escapes: [{ kind: 'client-directive', fixture: 'url-attr-many-branches-before-value-client' }],
  source: `
'use client'
const PART: Record<'none' | 'path' | 'query', string> = { none: '', path: '/x', query: '?q=' }
export function UrlAttrManyBranchesBeforeValue({ a, k }: { a: string; k: 'none' | 'path' | 'query' }) {
  return (
    <div>
      <a href={\`\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${PART[k]}\${a}\`}>link</a>
    </div>
  )
}
`,
  props: { a: 'x', k: 'none' },
  expectedHtml: `
    <div bf-s="test"><a bf="s0" href="x">link</a></div>
  `,
})
