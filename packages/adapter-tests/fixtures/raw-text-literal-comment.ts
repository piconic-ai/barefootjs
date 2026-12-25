import { createFixture } from '../src/types'

/**
 * Literal `<script>` / `<style>` text that a template engine reading the body
 * as JavaScript, CSS or HTML would edit, or could not finish: comments, a
 * `//` inside a CSS value, a string left open, a stray `<` in a data block.
 */
export const fixture = createFixture({
  id: 'raw-text-literal-comment',
  description: 'Comments and other tokens in the literal text of a script or style element render as written',
  source: `
export function RawTextLiteralComment() {
  return (
    <div>
      <script id="line">f(1) // done</script>
      <script id="block">f(1) /* one */ + 2 // two</script>
      <script id="open">it's</script>
      <script id="empty" type="">f(1) // done</script>
      <script id="data" type="text/plain">1 &lt; 2 // see https://example.test/docs</script>
      <style id="url">.a &#123; --u: https://example.test &#125; .b &#123; color: red &#125;</style>
      <style id="note">.a &#123; color: red /* note */ &#125;</style>
      <script id="html" dangerouslySetInnerHTML={{ __html: 'f(1) // done' }} />
      <style id="html-css" dangerouslySetInnerHTML={{ __html: '/* a */ .a { --u: https://example.test }' }} />
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <script id="line">f(1) // done</script>
      <script id="block">f(1) /* one */ + 2 // two</script>
      <script id="open">it&#39;s</script>
      <script id="empty" type="">f(1) // done</script>
      <script id="data" type="text/plain">1 < 2 // see https://example.test/docs</script>
      <style id="url">.a { --u: https://example.test } .b { color: red }</style>
      <style id="note">.a { color: red /* note */ }</style>
      <script id="html">f(1) // done</script>
      <style id="html-css">/* a */ .a { --u: https://example.test }</style>
    </div>
  `,
})
