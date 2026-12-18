import { createFixture } from '../src/types'

/**
 * The literal text of a `<script>` whose type is a template literal ending in
 * a non-JavaScript type, holding what JavaScript would read as a line
 * comment, a string and a regular expression (`//`, an unpaired quote, a
 * `/`). The text prints as written. A template engine that parses the body
 * as JavaScript whatever the type fails on such text.
 */
export const fixture = createFixture({
  id: 'raw-text-script-computed-type-data-body',
  description: 'The literal text of a <script> with a computed non-JavaScript type prints as written',
  source: `
export function RawTextScriptComputedTypeDataBody({ prefix }: { prefix: string }) {
  return (
    <div>
      <script type={\`\${prefix}text/plain\`}>https://example.test/docs</script>
      <script type={\`\${prefix}text/plain\`}>it's a / b</script>
    </div>
  )
}
`,
  props: { prefix: '' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="text/plain">https://example.test/docs</script>
      <script bf="s1" type="text/plain">it&#39;s a / b</script>
    </div>
  `,
})
