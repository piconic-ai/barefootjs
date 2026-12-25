/**
 * #4008: a value in the template literal of a string event handler, rendered
 * by the real Go html/template (`renderGoTemplateComponent`). A number or a
 * boolean is written as such in the handler's code and as text elsewhere.
 */
import { describe, test, expect } from 'bun:test'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const PROPS = {
  n: 42, big: 1234567890, neg: -5, flag: true, on: true, s: `1); g("'`, opt: 3,
  rows: [{ id: 'r', n: 1500000 }],
}

/** The `onclick` values rendered by `body`, a component's JSX. */
async function render(body: string): Promise<string[]> {
  const html = await renderGoTemplateComponent({
    source: `
export function T({ n, big, neg, flag, on, s, rows, opt, absent }: { n: number; big: number; neg: number; flag: boolean; on: boolean; s: string; rows: { id: string; n: number }[]; opt?: number; absent?: number }) {
  const items = [{ label: 'a', n: 1234567890, ok: false }]
  const handler = \`f(\${n})\`
  return ${body}
}
`,
    adapter: new GoTemplateAdapter(),
    props: { ...PROPS },
  })
  return [...html.matchAll(/ onclick="([^"]*)"/g)]
    .map(m => m[1].replaceAll('&#34;', '"').replaceAll('&#39;', "'").replaceAll('&#43;', '+').replaceAll('&amp;', '&'))
}

/** Each handler, and what it renders as. html/template puts the spaces around a value in code. */
const TYPED: Record<string, string> = {
  'f(${n}, ${flag})': 'f( 42 ,  true )',
  'f(${big})': 'f( 1234567890 )',
  'f(${n + 1}, ${n > 3})': 'f( 43 ,  true )',
  'f(${opt})': 'f( 3 )',
  'a+${neg} - ${neg}-1': 'a+ -5  -  -5 -1',
  'x=a/${n}/2': 'x=a/ 42 /2',
  '${flag} && f({a:${n}})': ' true  && f({a: 42 })',
  // Code, a string, a regular expression and a template literal in one handler.
  "f('a-${big}', /b${big}/, ${big})": "f('a-1234567890', /b1234567890/,  1234567890 )",
  "f('it\\\\'s ${big}', ${n})": "f('it\\'s 1234567890',  42 )",
  'f(\\`${big} \\${ g(${big}) }\\`)': 'f(`1234567890 ${ g( 1234567890 ) }`)',
}

/** Handlers whose values are JavaScript strings. */
const AS_STRING: Record<string, string> = {
  // The spaces would split a name, a number, or `--`.
  'select${n}()': 'select"42"()',
  '$${n}': '$"42"',
  '1.${n}': '1."42"',
  '${n}px': '"42"px',
  '${n}.toFixed()': '"42".toFixed()',
  'a-${neg}': 'a-"-5"',
  '${n}${flag}': '"42""true"',
  "'a'${n}": `'a'"42"`,
  // No number and no boolean.
  'f(${s})': `f("1); g(\\"'")`,
  'f(${absent})': 'f("undefined")',
}

describe('GoTemplateAdapter - a value in the template literal of an event handler (#4008)', () => {
  for (const [title, cases] of Object.entries({ 'a number or a boolean': TYPED, 'a string': AS_STRING })) {
    test(`written as ${title}, in a whole value and in a ternary that omits the attribute`, async () => {
      const elements = Object.keys(cases).flatMap(h => [`<i onclick={\`${h}\`} />`, `<i onclick={on ? \`${h}\` : undefined} />`])
      expect(await render(`<div>${elements.join('')}</div>`)).toEqual(Object.values(cases).flatMap(v => [v, v]))
    }, 30_000)
  }

  test('in a loop row, an unrolled loop row and a const', async () => {
    expect(await render(`<div>
      <p>{rows.map(row => <i key={row.id} onclick={\`f(\${row.n})\`} />)}</p>
      <p>{items.map(item => <i key={item.label} onclick={\`f(\${item.n}, \${item.ok}, '\${item.n}')\`} />)}</p>
      <i onclick={handler} />
    </div>`)).toEqual(['f( 1500000 )', "f( 1234567890 ,  false , '1234567890')", 'f( 42 )'])
  }, 30_000)
})
