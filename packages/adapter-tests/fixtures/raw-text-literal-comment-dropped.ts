import { createFixture } from '../src/types'

/**
 * Literal `<script>` / `<style>` text that a template engine reading it as
 * JavaScript, CSS or HTML edits: comments, a `//` inside a CSS value, a stray
 * `<` in a data block.
 */
export const fixture = createFixture({
  id: 'raw-text-literal-comment-dropped',
  description: 'Comments and a stray `<` in the literal text of a script or style element render as written',
  source: `
export function RawTextLiteralCommentDropped() {
  return (
    <div>
      <script id="block">f(1) /* one */ + 2</script>
      <script id="data" type="text/plain">1 &lt; 2</script>
      <style id="url">.a &#123; --u: https://example.test &#125; .b &#123; color: red &#125;</style>
      <style id="note">.a &#123; color: red /* note */ &#125;</style>
      <style id="html" dangerouslySetInnerHTML={{ __html: '/* a */ .a { color: red }' }} />
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test">
      <script id="block">f(1) /* one */ + 2</script>
      <script id="data" type="text/plain">1 < 2</script>
      <style id="url">.a { --u: https://example.test } .b { color: red }</style>
      <style id="note">.a { color: red /* note */ }</style>
      <style id="html">/* a */ .a { color: red }</style>
    </div>
  `,
})
