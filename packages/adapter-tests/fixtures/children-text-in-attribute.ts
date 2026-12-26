import { createFixture } from '../src/types'

/**
 * JSX children that are only text, bound into an attribute: the value is
 * escaped once.
 */
export const fixture = createFixture({
  id: 'children-text-in-attribute',
  description: 'Text-only JSX children are escaped once in an attribute',
  source: `
import { Note } from './note'
export function Host() {
  return <Note>a "b" c</Note>
}
`,
  components: {
    './note.tsx': `
export function Note(props: { children?: unknown }) {
  return <p title={props.children}>{props.children}</p>
}
`,
  },
  expectedHtml: `
    <p bf-s="test_s0" title="a &quot;b&quot; c">a &quot;b&quot; c</p>
  `,
})
