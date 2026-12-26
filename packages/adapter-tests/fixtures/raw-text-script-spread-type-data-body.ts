import { createFixture } from '../src/types'

/**
 * `raw-text-script-runtime-type-data-body` where the type arrives through an
 * attribute spread.
 */
export const fixture = createFixture({
  id: 'raw-text-script-spread-type-data-body',
  description: 'The literal text of a <script> whose type comes from a spread prints as written',
  source: `
'use client'
export function RawTextScriptSpreadTypeDataBody({ ...rest }: { [key: string]: any }) {
  return (
    <div>
      <script {...rest}>https://example.test/docs</script>
    </div>
  )
}
`,
  props: { type: 'text/plain', id: 'spread' },
  expectedHtml: `
    <div bf-s="test"><script bf="s0" id="spread" type="text/plain">https://example.test/docs</script></div>
  `,
})
