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
import { escapeGoUrlText, GO_ACTION_BRACE, GO_TEXT_BRACE, isGoUrlAttrName } from '../adapter/lib/go-emit'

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
  const values = [...html.matchAll(/ (?:href|srcset|src|style|onclick|title)="([^"]*)"/g)].map(m => m[1])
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
      style: '--v:ZgotmplZZgotmplZ}',
      styleUrl: "background:url('/p%7b%7b%22&amp;%3c%27%60}')",
      plain: '/p{{&#34;&amp;&lt;&#39;`}',
    })
  })

  test('a `javascript:` value', async () => {
    expect(await render(INERT, { ...PROPS, a: 'javascript:alert(1)' })).toEqual({
      url: '/p{javascript:alert%281%29}',
      query: '/p?q={javascript%3aalert%281%29}',
      srcset: '/p{#ZgotmplZ} 2x',
      style: '--v:ZgotmplZZgotmplZ}',
      styleUrl: "background:url('/p%7bjavascript:alert%281%29}')",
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

describe('GoTemplateAdapter - a literal brace in a handler stays an output action (#4008)', () => {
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

describe('GoTemplateAdapter - what html/template prints for a value it encodes or filters', () => {
  // The pins of `dynamic-value-contextual-escape` (percent-encoding) and
  // `harmless-value-replaced-by-context-filter` only say that the output
  // differs from the reference, for the whole fixture. The output of each
  // value is held here, so a change to one of them fails on its own.
  const VALUES: [string, string, string][] = [
    ['<a href={`${a}`} />', 'tel:+15551234', '#ZgotmplZ'],
    ['<a href={`/p/${a}`} />', '<é {x}>', '/p/%3c%c3%a9%20%7bx%7d%3e'],
    ['<p style={`color:${a}`} />', 'rgb(1, 2, 3)', 'color:ZgotmplZ'],
    ['<p style={`color:${a}`} />', 'var(--brand)', 'color:ZgotmplZ'],
    ['<p style={`width:${a}`} />', 'calc(100% - 2px)', 'width:ZgotmplZ'],
    ['<p style={`aspect-ratio:${a}`} />', '1/2', 'aspect-ratio:ZgotmplZ'],
    ['<p style={`color:${a}`} />', 'red', 'color:red'],
    ['<img srcSet={`/p/${a} 1x`} />', 'my photo.png', '/p/#ZgotmplZ 1x'],
    ['<img srcSet={`/p/${a} 1x`} />', 'é.png', '/p/%c3%a9.png 1x'],
    ['<img src={`/p/${a}`} />', 'my photo.png', '/p/my%20photo.png'],
    ['<p style={{ color: a }} />', 'rgb(1, 2, 3)', 'color:rgb(1, 2, 3)'],
  ]
  for (const [element, value, printed] of VALUES) {
    test(`${element} with ${value}`, async () => {
      expect(await render({ element }, { ...PROPS, a: value })).toEqual({ element: printed })
    })
  }
})

describe('GoTemplateAdapter - literal text inside a nested template literal does not count (#4008)', () => {
  // The last value must be escaped as it is without the literal brace's help.
  const NESTED = {
    urlStart: '<a href={`${`${e}`}{${a}}`} />',
    urlTextInside: '<a href={`${`${e}/p`}{${a}}`} />',
    urlQueryInside: '<a href={`/p${`${e}?q=`}{${a}}`} />',
    styleUrl: '<p style={`x:${`${e}url(`}{${a}`} />',
    styleArm: "<p style={`x:${`${e}url(`}${on ? '{' : ''}${a}`} />",
  }

  test('a `javascript:` value', async () => {
    expect(await render(NESTED, { ...PROPS, a: 'javascript:alert(1)' })).toEqual({
      urlStart: '%7b#ZgotmplZ}',
      urlTextInside: '/p%7bjavascript:alert%281%29}',
      urlQueryInside: '/p?q={javascript%3aalert%281%29}',
      styleUrl: 'x:url(%7b#ZgotmplZ',
      styleArm: 'x:url(%7b#ZgotmplZ',
    })
  })
})

describe('escapeGoUrlText', () => {
  const [A, T] = [GO_ACTION_BRACE, GO_TEXT_BRACE]

  test('a brace is text after text that begins the URL, and an action before it', () => {
    const cases: [string, string][] = [
      ['/p{', `/p${T}`],
      ['{', A],
      [' \n{{', ` \n${A}${A}`],
      ['{{q}}/{{r', `${A}{q}}/${T}{r`],
      ['{q{', `{q${T}`],
      ['?{', `?${T}`],
    ]
    for (const [text, printed] of cases) expect(escapeGoUrlText(text, false), text).toBe(printed)
  })

  test('every brace is text once the URL has begun', () => {
    expect(escapeGoUrlText('{{q{', true)).toBe(`${T}{q${T}`)
    expect(escapeGoUrlText('', true)).toBe('')
  })

  test('only a URL attribute is asked', () => {
    for (const name of ['href', 'SRC', 'srcset', 'formaction']) expect(isGoUrlAttrName(name), name).toBe(true)
    for (const name of ['style', 'onclick', 'title', 'data-href']) expect(isGoUrlAttrName(name), name).toBe(false)
  })
})
