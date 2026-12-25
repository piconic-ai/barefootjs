/**
 * The literal text of an event-handler attribute, as the adapter emits it and
 * as the real Go html/template renders it (`renderGoTemplateComponent`).
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { keepHandlerBraces } from '../adapter/lib/handler-attr-text'

const DOLLAR = '{{bf_raw_text_literal "js" "$"}}'

const source = (elements: readonly string[]) => `
const SIGN: Record<'dollar' | 'none', string> = { dollar: '$', none: '' }
export function T({ a, e, on, kind }: { a: string; e: string; on: boolean; kind: 'dollar' | 'none' }) {
  return <div>${elements.join('')}</div>
}
`.trimStart()

const handler = (value: string, name = 'onclick') => `<button ${name}={\`${value}\`} />`

/** Each entry: the handler, its emitted value, its rendered value for `a = 'marker'`, `e = ''`, `on`, `kind = 'dollar'`. */
const TEMPLATE_LITERALS: Record<string, [jsx: string, emitted: string, rendered: string]> = {
  'an expression': [
    'f(\\`$${e}{ ${a}}\\`)',
    `f(\`${DOLLAR}{{.E}}{ {{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a typed expression': [
    'f(\\`$${e as string}{ ${a}}\\`)',
    `f(\`${DOLLAR}{{.E}}{ {{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a nested literal': [
    'f(\\`${`$${e}`}{ ${a}}\\`)',
    `f(\`${DOLLAR}{{.E}}{ {{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a ternary': [
    "f(\\`${on ? '$' : 'x'}{ ${a}}\\`)",
    `f(\`{{if .On}}${DOLLAR}{{else}}x{{end}}{ {{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a ternary with the brace': [
    "f(\\`$${on ? '{ ' : ''}${a}}\\`)",
    `f(\`${DOLLAR}{{if .On}}{ {{else}}{{end}}{{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a lookup': [
    'f(\\`${SIGN[kind]}{ ${a}}\\`)',
    `f(\`{{if eq .Kind "dollar"}}${DOLLAR}{{else if eq .Kind "none"}}{{end}}{ {{.A}}}\`)`,
    'f(`\\u0024{ marker}`)',
  ],
  'a brace on both sides': [
    'f(\\`x{$${e}{ ${a}}\\`)',
    'f(`x{ {{- bf_raw_text_literal "js" "$"}}{{.E}}{ {{.A}}}`)',
    'f(`x{\\u0024{ marker}`)',
  ],
}

/** Handlers whose text is emitted as written. */
const AS_WRITTEN: Record<string, [jsx: string, emitted: string, rendered: string]> = {
  'a substitution of the handler itself': [
    'f(\\`$\\{ g(${a}) }\\`)',
    'f(`${ g({{.A}}) }`)',
    'f(`${ g(&#34;marker&#34;) }`)',
  ],
  'a price': ['f(\\`$${a}\\`)', 'f(`${{.A}}`)', 'f(`$marker`)'],
  'a price before a block': [
    "f(String.raw\\`$${a}\\`); ${on ? '{ ' : ''}g(${a})",
    'f(String.raw`${{.A}}`); {{if .On}}{ {{else}}{{end}}g({{.A}})',
    'f(String.raw`$marker`); { g(&#34;marker&#34;)',
  ],
  'a regular expression with an alternative in each branch': [
    "return /^ok$${on ? '|a' : '|b'}{2}$/.test(this.value)",
    'return /^ok${{if .On}}|a{{else}}|b{{end}}{2}$/.test(this.value)',
    'return /^ok$|a{2}$/.test(this.value)',
  ],
  'a block': ["${on ? '{ ' : ''}g(${a})", '{{if .On}}{ {{else}}{{end}}g({{.A}})', '{ g(&#34;marker&#34;)'],
  'a brace next to the expression': [
    'f(\\`$${e}{${a}}\\`)',
    'f(`${{.E}}{{"{"}}{{.A}}}`)',
    'f(`$\\u007bmarker}`)',
  ],
}

function emittedHandlers(elements: readonly string[]): string[] {
  const { files, errors } = compileJSX(source(elements), 'T.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
  expect(errors).toEqual([])
  const template = files.find(f => f.type === 'markedTemplate')!.content
  return template.split('<button onclick="').slice(1).map(rest => rest.slice(0, rest.indexOf('" bf="')))
}

async function renderedHandlers(elements: readonly string[]): Promise<string[]> {
  const html = await renderGoTemplateComponent({
    source: source(elements),
    adapter: new GoTemplateAdapter(),
    props: { a: 'marker', e: '', on: true, kind: 'dollar' },
  })
  return [...html.matchAll(/ onclick="([^"]*)"/g)].map(m => m[1])
}

for (const [title, cases] of Object.entries({
  'a brace in a template literal of a handler': TEMPLATE_LITERALS,
  'handler text emitted as written': AS_WRITTEN,
})) {
  describe(`GoTemplateAdapter - ${title}`, () => {
    const names = Object.keys(cases)
    const elements = names.map(name => handler(cases[name][0]))
    const byName = (values: readonly string[]) => Object.fromEntries(names.map((name, i) => [name, values[i]]))

    test('emits', () => {
      expect(byName(emittedHandlers(elements))).toEqual(byName(names.map(name => cases[name][1])))
    })

    test('renders', async () => {
      expect(byName(await renderedHandlers(elements))).toEqual(byName(names.map(name => cases[name][2])))
    }, 30_000)
  })
}

describe('keepHandlerBraces', () => {
  const value = 'f(`${{.E}}{ {{.A}}}`)'
  const whole = `f(\`${DOLLAR}{{.E}}{ {{.A}}}\`)`

  test('reads a handler name in any case, and no other name', () => {
    expect(keepHandlerBraces('onclick', value)).toBe(whole)
    expect(keepHandlerBraces('ONCLICK', value)).toBe(whole)
    expect(keepHandlerBraces('title', value)).toBe(value)
    expect(keepHandlerBraces('data-onset', value)).toBe(value)
  })

  test('an escaped dollar stays as written, a dollar after an escaped backslash does not', () => {
    expect(keepHandlerBraces('onclick', 'f(`\\${{.E}}{ `)')).toBe('f(`\\${{.E}}{ `)')
    expect(keepHandlerBraces('onclick', 'f(`\\\\${{.E}}{ `)')).toBe(`f(\`\\\\${DOLLAR}{{.E}}{ \`)`)
  })

  test('reads the text that may render together', () => {
    const cases: [value: string, dollarPrints: boolean][] = [
      ['`{{if .On}}${{else}}{ {{end}}x`', false],
      ['`{{if .On}}${{else}}{ {{end}}{ `', true],
      ['`{{if .On}}x{{if .On}}${{end}}{{else}}y{{end}}{ `', true],
      ['`{{if .On}}x{{if .On}}${{end}}z{{else}}y{{end}}{ `', false],
      ['`${{if .On}}x{{else if .E}}{ {{end}}`', true],
      ['`${{if .On}}x{{end}}{ `', true],
      ['`${{if .On}}x{{else}}y{{end}}{ `', false],
      ['`${{if .On}}x{{else}}{{.E}}{{end}}{ `', true],
      ['`${{if .On}}x{{else if .E}}y{{end}}{ `', true],
      ['`${{if .On}}{{if .E}}x{{else}}y{{end}}{{else}}z{{end}}{ `', false],
      ['`${{if .On}}{{if .E}}x{{end}}{{else}}z{{end}}{ `', true],
      ['`${{if .On}}x{{.E}}{ {{end}}`', false],
      ['`${{if .On}}x{{end}}y{{if .On}}{ {{end}}`', false],
      ['`{{range .Xs}}{ {{.}}${{end}}`', true],
      ['`${{range .Xs}}{ {{.}}{{end}}`', true],
    ]
    for (const [text, dollarPrints] of cases) {
      expect(keepHandlerBraces('onclick', text), text).toBe(dollarPrints ? text.replace('$', () => DOLLAR) : text)
    }
  })

  test('reads a quoted string in an action as part of the action', () => {
    const quoted = 'f(`${{bf_get .Obj "}} \\" { "}}{ {{.A}}}`)'
    expect(keepHandlerBraces('onclick', quoted)).toBe(quoted.replace('$', () => DOLLAR))
    expect(keepHandlerBraces('onclick', 'f(`${{bf_get .Obj "}}{ "}}x`)')).toBe('f(`${{bf_get .Obj "}}{ "}}x`)')
  })
})
