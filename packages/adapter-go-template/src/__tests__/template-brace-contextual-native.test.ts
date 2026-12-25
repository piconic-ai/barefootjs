/**
 * #4008: a literal `{` that would open a Go action, before an expression in a
 * template-literal attribute. It is template text, which html/template
 * prints as written, only where that cannot change how the expression after
 * it is escaped; elsewhere it stays an output action. Each case renders
 * through the real Go html/template (`renderGoTemplateComponent`).
 */
import { describe, test, expect } from 'bun:test'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { braceIsInertText, goBraceContext } from '../adapter/lib/go-emit'

interface Props {
  a: string
  /** An expression that may print nothing. */
  e: string
  on: boolean
  kind: 'dollar' | 'none'
}

/** The attribute values of `elements` rendered in one component, by name. */
async function render<K extends string>(elements: Record<K, string>, props: Props): Promise<Record<string, string>> {
  const html = await renderGoTemplateComponent({
    source: `
const SIGN: Record<'dollar' | 'none', string> = { dollar: '$', none: '' }
export function T({ a, e, on, kind }: { a: string; e: string; on: boolean; kind: 'dollar' | 'none' }) {
  return <div>${Object.values(elements).join('')}</div>
}
`,
    adapter: new GoTemplateAdapter(),
    props: { ...props },
  })
  const values = [...html.matchAll(/ (?:href|srcset|style|onclick|title)="([^"]*)"/g)].map(m => m[1])
  expect(values).toHaveLength(Object.keys(elements).length)
  return Object.fromEntries(Object.keys(elements).map((name, i) => [name, values[i]]))
}

const PROPS: Props = { a: 'x', e: '', on: true, kind: 'dollar' }

describe('GoTemplateAdapter - a value after a literal brace keeps its contextual escaping (#4008)', () => {
  const INERT = {
    url: '<a href={`/p{${a}}`} />',
    query: '<a href={`/p?q={${a}}`} />',
    srcset: '<img srcSet={`/p{${a}} 2x`} />',
    style: '<p style={`--v:{${a}}`} />',
    styleUrl: "<p style={`background:url('/p{${a}}')`} />",
    plain: '<p title={`/p{${a}}`} />',
  }

  test('a value holding a brace, quotes, `&` and `<`', async () => {
    expect(await render(INERT, { ...PROPS, a: '{"&<\'`' })).toEqual({
      url: '/p{%7b%22&amp;%3c%27%60}',
      query: '/p?q={%7b%22%26%3c%27%60}',
      srcset: '/p{%7b%22&amp;%3c%27%60} 2x',
      style: '--v:{ZgotmplZ}',
      styleUrl: "background:url('/p{%7b%22&amp;%3c%27%60}')",
      plain: '/p{{&#34;&amp;&lt;&#39;`}',
    })
  })

  test('a `javascript:` value', async () => {
    expect(await render(INERT, { ...PROPS, a: 'javascript:alert(1)' })).toEqual({
      url: '/p{javascript:alert%281%29}',
      query: '/p?q={javascript%3aalert%281%29}',
      srcset: '/p{#ZgotmplZ} 2x',
      style: '--v:{ZgotmplZ}',
      styleUrl: "background:url('/p{javascript:alert%281%29}')",
      plain: '/p{javascript:alert(1)}',
    })
  })

  test('a value after a brace that starts the URL is still filtered', async () => {
    const START = {
      text: '<a href={`{${a}}`} />',
      doubled: '<a href={`{{${a}}}`} />',
      afterSpace: '<a href={` {${a}}`} />',
      afterEmpty: '<a href={`${e}{${a}}`} />',
      arm: "<a href={`${on ? '{' : ''}${a}`} />",
      styleUrl: "<p style={`background:url('{${a}}')`} />",
      styleEscapedSpace: "<p style={`background:url('\\\\20 {${a}}')`} />",
    }
    expect(await render(START, { ...PROPS, a: 'javascript:alert(1)' })).toEqual({
      text: '%7b#ZgotmplZ}',
      doubled: '%7b%7b#ZgotmplZ}}',
      afterSpace: ' %7b#ZgotmplZ}',
      afterEmpty: '%7b#ZgotmplZ}',
      arm: '%7b#ZgotmplZ',
      styleUrl: "background:url('%7b#ZgotmplZ}')",
      styleEscapedSpace: "background:url('\\20 %7bjavascript:alert%281%29}')",
    })
  })
})

describe('GoTemplateAdapter - a literal brace in a handler never completes a `${` around a value (#4008)', () => {
  // html/template reads `${` in a JS template literal only when both
  // characters stand in one run of template text. Here an expression or a
  // chain stands between them and may print nothing, so the browser would
  // run the value as code while html/template escapes it as literal text.
  const HANDLERS = {
    emptyValue: '<button onclick={`f(\\`$${e}{${a}}\\`)`} />',
    ternary: "<button onclick={`f(\\`${on ? '$' : ''}{${a}}\\`)`} />",
    ternaryBrace: "<button onclick={`f(\\`${on ? '$' : ''}${on ? '{' : ''}${a}}\\`)`} />",
    lookup: '<button onclick={`f(\\`${SIGN[kind]}{${a}}\\`)`} />',
    oneText: '<button onclick={`f(\\`$\\{${a}}\\`)`} />',
  }

  test('a hostile value stays inert', async () => {
    const values = await render(HANDLERS, { ...PROPS, a: 'alert(document.cookie)' })
    for (const [name, value] of Object.entries(values)) {
      expect(value, name).toBe('f(`$\\u007balert(document.cookie)}`)')
      expect(value, name).not.toContain('${')
    }
  })
})

describe('braceIsInertText', () => {
  test('a URL: after earlier text that is not blank', () => {
    expect(goBraceContext('HREF')).toBe('url')
    for (const before of ['/p', '?', ' /', '{q']) expect(braceIsInertText('url', before), before).toBe(true)
    for (const before of ['', ' \n', '{', ' {']) expect(braceIsInertText('url', before), before).toBe(false)
  })

  test('a style: outside a string or url, or after text inside it', () => {
    expect(goBraceContext('style')).toBe('style')
    for (const before of ['', '--v:', "url('/p", "content:'a' "]) {
      expect(braceIsInertText('style', before), before).toBe(before !== "content:'a' ")
    }
    for (const before of ["url('", 'url(', 'url( ', '"', "'{", "'\\20 ", '/* a', 'a // b']) {
      expect(braceIsInertText('style', before), before).toBe(false)
    }
  })

  test('a handler, a plain attribute and unknown earlier text: never', () => {
    for (const name of ['onclick', 'title', 'data-href']) expect(goBraceContext(name), name).toBeNull()
    expect(braceIsInertText(null, 'f(1)')).toBe(false)
    expect(braceIsInertText('url', null)).toBe(false)
  })
})
