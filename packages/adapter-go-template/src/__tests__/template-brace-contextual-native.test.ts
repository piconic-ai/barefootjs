/**
 * #4008: a literal `{` that would open a Go action, right before an
 * expression in a template-literal attribute, is template text, so
 * html/template prints it as written. The expression keeps the escaping of
 * the context it stands in. Each case renders through the real Go
 * html/template (`renderGoTemplateComponent`).
 */
import { describe, test, expect } from 'bun:test'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const ELEMENTS: Record<string, string> = {
  url: '<a href={`/p{${a}}`} />',
  query: '<a href={`/p?q={${a}}`} />',
  srcset: '<img srcSet={`/p{${a}} 2x`} />',
  style: '<p style={`--v:{${a}}`} />',
  styleUrl: "<p style={`background:url('/p{${a}}')`} />",
  handlerString: "<button onclick={`f('{${a}}')`} />",
  handlerValue: '<button onclick={`g({${a}})`} />',
  // `${` in a JS template literal: the expression is JavaScript there.
  handlerTemplate: '<button onclick={`f(\\`$\\{${a}}\\`)`} />',
  handlerTernary: "<button onclick={`f(\\`$${on ? '{' : ''}${a}}\\`)`} />",
  plain: '<p title={`/p{${a}}`} />',
}

/** The attribute values of the rendered elements, by the name in `ELEMENTS`. */
async function render(a: string, on: boolean): Promise<Record<string, string>> {
  const html = await renderGoTemplateComponent({
    source: `
export function T({ a, on }: { a: string; on: boolean }) {
  return <div>${Object.values(ELEMENTS).join('')}</div>
}
`,
    adapter: new GoTemplateAdapter(),
    props: { a, on },
  })
  const values = [...html.matchAll(/ (?:href|srcset|style|onclick|title)="([^"]*)"/g)].map(m => m[1])
  return Object.fromEntries(Object.keys(ELEMENTS).map((name, i) => [name, values[i]]))
}

describe('GoTemplateAdapter - a value after a literal brace keeps its contextual escaping (#4008)', () => {
  test('a value holding a brace, quotes, `&` and `<`', async () => {
    expect(await render('{"&<\'`', true)).toEqual({
      url: '/p{%7b%22&amp;%3c%27%60}',
      query: '/p?q={%7b%22%26%3c%27%60}',
      srcset: '/p{%7b%22&amp;%3c%27%60} 2x',
      style: '--v:{ZgotmplZ}',
      styleUrl: "background:url('/p{%7b%22&amp;%3c%27%60}')",
      handlerString: "f('{{\\u0022\\u0026\\u003c\\u0027\\u0060}')",
      handlerValue: 'g({&#34;{\\&#34;\\u0026\\u003c&#39;`&#34;})',
      handlerTemplate: 'f(`${&#34;{\\&#34;\\u0026\\u003c&#39;`&#34;}`)',
      handlerTernary: 'f(`${&#34;{\\&#34;\\u0026\\u003c&#39;`&#34;}`)',
      plain: '/p{{&#34;&amp;&lt;&#39;`}',
    })
  })

  test('a `javascript:` value is no scheme after a path, and no code in a handler', async () => {
    expect(await render('javascript:alert(1)', false)).toEqual({
      url: '/p{javascript:alert%281%29}',
      query: '/p?q={javascript%3aalert%281%29}',
      srcset: '/p{#ZgotmplZ} 2x',
      style: '--v:{ZgotmplZ}',
      styleUrl: "background:url('/p{javascript:alert%281%29}')",
      handlerString: "f('{javascript:alert(1)}')",
      handlerValue: 'g({&#34;javascript:alert(1)&#34;})',
      handlerTemplate: 'f(`${&#34;javascript:alert(1)&#34;}`)',
      handlerTernary: 'f(`$javascript:alert(1)}`)',
      plain: '/p{javascript:alert(1)}',
    })
  })

  test('a value that starts the URL in the arm without a brace is still filtered', async () => {
    const source = `
export function T({ a, on }: { a: string; on: boolean }) {
  return <div><a href={\`\${on ? '{' : ''}\${a}\`} /></div>
}
`
    const href = async (on: boolean) => {
      const html = await renderGoTemplateComponent({
        source,
        adapter: new GoTemplateAdapter(),
        props: { a: 'javascript:alert(1)', on },
      })
      return / href="([^"]*)"/.exec(html)?.[1]
    }
    expect(await href(false)).toBe('#ZgotmplZ')
    // A URL that starts with `{` is relative: a scheme starts with a letter.
    expect(await href(true)).toBe('{javascript:alert%281%29')
  })

  test('a brace arm in a <script> type leaves the type html/template reads', async () => {
    const html = await renderGoTemplateComponent({
      source: `
export function T({ on }: { on: boolean }) {
  return <div><script type={\`\${on ? '{' : 'module'}\`}>f(1)</script></div>
}
`,
      adapter: new GoTemplateAdapter(),
      props: { on: false },
    })
    expect(html).toMatch(/<script type="module"[^>]*>f\(1\)<\/script>/)
  })
})
