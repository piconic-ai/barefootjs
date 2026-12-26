import { createFixture } from '../src/types'

/**
 * A tag-opening brace in attributes a template engine may take for a URL by a
 * part of their name: a namespaced `href`, and names holding `src` or `url`.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-url-names',
  description: 'A tag-opening brace in an attribute whose name only looks like a URL prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapeUrlNames({ a }: { a: 'x' | 'z' }) {
  return (
    <div>
      <svg><use xlink:href={\`/s{\${a}}\`} /></svg>
      <my-img image-url={\`/s{\${a}}\`}>url</my-img>
      <my-img src-large={\`/s{\${a}}\`}>src</my-img>
    </div>
  )
}
`,
  props: { a: 'x' },
  expectedHtml: `
    <div bf-s="test">
      <svg><use bf="s0" xlink:href="/s{x}"></use></svg>
      <my-img bf="s1" image-url="/s{x}">url</my-img>
      <my-img bf="s2" src-large="/s{x}">src</my-img>
    </div>
  `,
})
