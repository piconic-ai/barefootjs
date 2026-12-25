import { createFixture } from '../src/types'

/**
 * Literal `<script>` text that a template engine reading it as JavaScript
 * cannot finish: it ends in a line comment, or in a string left open.
 */
export const fixture = createFixture({
  id: 'raw-text-literal-comment',
  description: 'The literal text of a script element that ends in a comment or an open string renders as written',
  source: `
export function RawTextLiteralComment() {
  return (
    <div>
      <script id="line">f(1) // done</script>
      <script id="open">it's</script>
      <script id="html" dangerouslySetInnerHTML={{ __html: 'f(1) // done' }} />
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <script id="line">f(1) // done</script>
      <script id="open">it&#39;s</script>
      <script id="html">f(1) // done</script>
    </div>
  `,
})
