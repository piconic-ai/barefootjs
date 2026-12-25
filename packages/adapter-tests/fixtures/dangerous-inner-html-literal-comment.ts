import { createFixture } from '../src/types'

/** A literal `__html` on an ordinary element, holding a comment. */
export const fixture = createFixture({
  id: 'dangerous-inner-html-literal-comment',
  description: 'A literal dangerouslySetInnerHTML with an HTML comment renders as written',
  source: `
export function DangerousInnerHtmlLiteralComment() {
  return <div dangerouslySetInnerHTML={{ __html: '<b>x</b><!-- note -->y' }} />
}
`,
  expectedHtml: `
    <div bf-s="test"><b>x</b><!-- note -->y</div>
  `,
})
