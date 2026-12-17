import { createFixture } from '../src/types'

/**
 * `/* @client *​/` twin of `dangerous-inner-html-script-type-non-ascii`: the
 * value is set by the client at hydration, so the server renders each
 * `<script>` empty.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-script-type-non-ascii-client',
  description: 'A /* @client */ dangerouslySetInnerHTML on a <script> whose type holds a BOM or a NEL defers to the browser',
  source: `
'use client'
export function DangerousInnerHtmlScriptTypeNonAsciiClient({ json }: { json: string }) {
  return (
    <div>
      <script type="application/ld+json&#xFEFF;" dangerouslySetInnerHTML={/* @client */ { __html: json }} />
      <script type="application/ld+json&#x85;" dangerouslySetInnerHTML={/* @client */ { __html: json }} />
    </div>
  )
}
`,
  props: { json: '{"name":"A & B","note":"<i>x</i>"}' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="application/ld+json "></script>
      <script bf="s1" type="application/ld+json"></script>
    </div>
  `,
})
