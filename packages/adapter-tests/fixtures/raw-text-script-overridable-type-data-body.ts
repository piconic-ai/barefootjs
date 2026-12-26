import { createFixture } from '../src/types'

/**
 * `raw-text-script-runtime-type-data-body` where the literal type stands
 * before a spread that may replace it, with a type in the spread and without
 * one. The third text also holds a tag-opening brace, and the last body is a
 * dynamic `__html`.
 */
export const fixture = createFixture({
  id: 'raw-text-script-overridable-type-data-body',
  description: 'The body of a <script> whose literal type a spread may replace prints as written',
  source: `
'use client'
export function RawTextScriptOverridableTypeDataBody({ json, ...rest }: { json: string; [key: string]: any }) {
  return (
    <div>
      <script type="application/ld+json" {...rest}>https://example.test/docs</script>
      <script type="module" {...rest}>it's a / b</script>
      <script type="text/x-template" {...rest}>&#123;&#123; name &#125;&#125; // &#123;</script>
      <script type="application/ld+json" {...rest} dangerouslySetInnerHTML={{ __html: json }} />
    </div>
  )
}
`,
  props: { json: '{"a":"it\'s // b"}', id: 'spread' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" id="spread" type="application/ld+json">https://example.test/docs</script>
      <script bf="s1" id="spread" type="module">it&#39;s a / b</script>
      <script bf="s2" id="spread" type="text/x-template">{{ name }} // {</script>
      <script bf="s3" id="spread" type="application/ld+json">{"a":"it&#39;s // b"}</script>
    </div>
  `,
  dataPoints: [{ name: 'type-in-spread', props: { json: '{"a":"it\'s // b"}', type: 'text/plain' } }],
})
