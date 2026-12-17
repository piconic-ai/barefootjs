import { createFixture } from '../src/types'

/**
 * A dynamic `dangerouslySetInnerHTML` on a `<script>` whose literal type
 * holds a character outside ASCII around a JavaScript type: a BOM and U+0085
 * (`raw-text-brace-delimiter-script-type-non-ascii` is the literal-text
 * twin). The value prints as written whatever the type. A template engine
 * that trims and lower-cases the type by its own Unicode rules to decide how
 * to escape the body reads these two the opposite ways.
 */
export const fixture = createFixture({
  id: 'dangerous-inner-html-script-type-non-ascii',
  description: 'A dynamic dangerouslySetInnerHTML on a <script> whose type holds a BOM or a NEL prints the value as written',
  escapes: [{ kind: 'client-directive', fixture: 'dangerous-inner-html-script-type-non-ascii-client' }],
  source: `
'use client'
export function DangerousInnerHtmlScriptTypeNonAscii({ json }: { json: string }) {
  return (
    <div>
      <script type="application/ld+json&#xFEFF;" dangerouslySetInnerHTML={{ __html: json }} />
      <script type="application/ld+json&#x85;" dangerouslySetInnerHTML={{ __html: json }} />
    </div>
  )
}
`,
  props: { json: '{"name":"A & B","note":"<i>x</i>"}' },
  expectedHtml: `
    <div bf-s="test">
      <script bf="s0" type="application/ld+json ">{"name":"A & B","note":"<i>x</i>"}</script>
      <script bf="s1" type="application/ld+json">{"name":"A & B","note":"<i>x</i>"}</script>
    </div>
  `,
})
