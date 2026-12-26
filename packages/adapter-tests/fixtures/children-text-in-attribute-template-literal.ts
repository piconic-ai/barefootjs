import { createFixture } from '../src/types'

/**
 * JSX children that are only text, read into a template-literal attribute:
 * the value is escaped once.
 */
export const fixture = createFixture({
  id: 'children-text-in-attribute-template-literal',
  description: 'Text-only JSX children are escaped once in a template-literal attribute',
  source: `
import { Note } from './note'
export function Host() {
  return <Note>a "b" c</Note>
}
`,
  components: {
    './note.tsx': `
export function Note(props: { children?: unknown }) {
  return <p title={\`[\${props.children}]\`}>t</p>
}
`,
  },
  expectedHtml: `
    <p bf-s="test_s0" title="[a &quot;b&quot; c]">t</p>
  `,
})
