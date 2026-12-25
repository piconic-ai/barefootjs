import { createFixture } from '../src/types'

/**
 * `raw-text-script-computed-type-data-body` where nothing of the type is
 * readable in the template: an optional prop, set and unset, a bare
 * expression, a ternary that omits the attribute, and a literal `__html`
 * body. The text would leave a JavaScript parser inside a line comment or a
 * string, or holds a comment it could drop. It prints as written whatever
 * the type.
 */
export const fixture = createFixture({
  id: 'raw-text-script-runtime-type-data-body',
  description: 'The literal text of a <script> whose type is only known at render time prints as written',
  source: `
export function RawTextScriptRuntimeTypeDataBody({ maybe, unset, kind, on }: { maybe?: string; unset?: string; kind: string; on: boolean }) {
  return (
    <div>
      <script type={maybe}>https://example.test/docs</script>
      <script type={unset}>f(1) // done</script>
      <script type={kind}>https://example.test/docs</script>
      <script type={kind}>it's a / b</script>
      <script type={on ? 'text/plain' : undefined}>/* kept */ it's</script>
      <script type={maybe} dangerouslySetInnerHTML={{ __html: "https://example.test/docs" }} />
      <svg><script type={maybe}>https://example.test/docs</script></svg>
    </div>
  )
}
`,
  props: { maybe: 'text/plain', kind: 'text/x-template', on: true },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="text/plain">https://example.test/docs</script>
      <script bf="s1">f(1) // done</script>
      <script bf="s2" type="text/x-template">https://example.test/docs</script>
      <script bf="s3" type="text/x-template">it&#39;s a / b</script>
      <script bf="s4" type="text/plain">/* kept */ it&#39;s</script>
      <script bf="s5" type="text/plain">https://example.test/docs</script>
      <svg><script bf="s6" type="text/plain">https://example.test/docs</script></svg>
    </div>
  `,
})
