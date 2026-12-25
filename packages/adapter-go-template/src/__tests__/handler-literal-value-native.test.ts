/**
 * #4008: a value in the template literal of a string event handler, rendered
 * by the real Go html/template (`renderGoTemplateComponent`). When every value
 * of the literal is a number or a boolean, each is written as such in the
 * handler's code and as text elsewhere. Otherwise all of them are strings.
 */
import { describe, test, expect } from 'bun:test'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const PROPS = {
  n: 42, big: 1234567890, neg: -5, flag: true, on: true, s: `1); g("'`, digits: '42', opt: 3,
  rows: [{ id: '7', n: 1500000 }],
}

/** The `onclick` values rendered by `body`, a component's JSX. */
async function render(body: string): Promise<string[]> {
  const html = await renderGoTemplateComponent({
    source: `
export function T({ n, big, neg, flag, on, s, digits, rows, opt, absent }: { n: number; big: number; neg: number; flag: boolean; on: boolean; s: string; digits: string; rows: { id: string; n: number }[]; opt?: number; absent?: number }) {
  const handler = \`f(\${n})\`
  const label = \`\${n}\`
  return ${body}
}
`,
    adapter: new GoTemplateAdapter(),
    props: { ...PROPS },
  })
  return [...html.matchAll(/ onclick="([^"]*)"/g)]
    .map(m => m[1].replaceAll('&#34;', '"').replaceAll('&#39;', "'").replaceAll('&#43;', '+').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
}

/** Each handler, and what it renders as. html/template puts the spaces around a value in code. */
const TYPED: Record<string, string> = {
  'f(${n}, ${flag})': 'f( 42 ,  true )',
  'f(${big})': 'f( 1234567890 )',
  'f(${n + 1}, ${n > 3})': 'f( 43 ,  true )',
  'f(${opt ?? 7})': 'f( 3 )',
  'a+${neg} - ${neg}-1': 'a+ -5  -  -5 -1',
  'x=a/${n}/2': 'x=a/ 42 /2',
  '${flag} && f({a:${n}})': ' true  && f({a: 42 })',
  'f(${n}===${neg})': 'f( 42 === -5 )',
  // Code, a string, a regular expression and a template literal in one handler.
  "f('${big}', /(${big})/, ${big})": "f('1234567890', /(1234567890)/,  1234567890 )",
  "f('it\\\\'s ${big}', ${n})": "f('it\\'s 1234567890',  42 )",
  'f(\\`${big} \\${ g(${big}) }\\`)': 'f(`1234567890 ${ g( 1234567890 ) }`)',
}

/** Handlers with a value that keeps every value a string. */
const AS_STRING: Record<string, string> = {
  // The spaces would split a name, a number, or `--`.
  'select${n}(${n})': 'select"42"("42")',
  '$${n}': '$"42"',
  '1.${n}': '1."42"',
  '${n}px': '"42"px',
  '${flag}.valueOf()===${flag}': '"true".valueOf()==="true"',
  'a-${neg}': 'a-"-5"',
  '${n}${flag}': '"42""true"',
  // A value not known to be a number or a boolean: the two stay comparable.
  'f(${s}, ${n})': `f("1); g(\\"'", "42")`,
  'f(${n}===${digits})': 'f("42"==="42")',
  'f([${n}].includes(${digits}))': 'f(["42"].includes("42"))',
  'f(${n}===${String(n)})': 'f("42"==="42")',
  'f(${n}===${label})': 'f("42"==="42")',
  'f(${n}, ${absent})': 'f("42", "undefined")',
  // The brace is printed through an action.
  'f({${neg}:1}, ${n})': 'f("{""-5":1}, "42")',
}

describe('GoTemplateAdapter - a value in the template literal of an event handler (#4008)', () => {
  for (const [title, cases] of Object.entries({ 'numbers and booleans': TYPED, 'strings': AS_STRING })) {
    test(`written as ${title}, in a whole value and in a ternary that omits the attribute`, async () => {
      const elements = Object.keys(cases).flatMap(h => [`<i onclick={\`${h}\`} />`, `<i onclick={on ? \`${h}\` : undefined} />`])
      expect(await render(`<div>${elements.join('')}</div>`)).toEqual(Object.values(cases).flatMap(v => [v, v]))
    }, 30_000)
  }

  test('in a loop row and a const', async () => {
    expect(await render(`<div>
      {rows.map(row => <p key={row.id}><i onclick={\`f(\${row.n})\`} /><i onclick={\`f(\${rows.length + 6}===\${row.id})\`} /></p>)}
      <i onclick={handler} />
    </div>`)).toEqual(['f( 1500000 )', 'f("7"==="7")', 'f( 42 )'])
  }, 30_000)
})
