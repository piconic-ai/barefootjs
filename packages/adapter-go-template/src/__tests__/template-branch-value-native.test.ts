/**
 * #4008: a ternary between string literals or a `Record` lookup splits a
 * template-literal attribute into parts. Each other value in it prints as it
 * does in the same literal without the branch. Each case renders both
 * through the real Go html/template (`renderGoTemplateComponent`).
 */
import { describe, test, expect } from 'bun:test'
import { renderGoTemplateComponent } from '@barefootjs/go-template/test-render'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

const PROPS = {
  int: 1234567890,
  float: 1234567.5,
  neg: -1234567890,
  flag: true,
  on: true,
  kind: 'docs',
  rows: [{ id: 'r', n: 1234567890 }],
}

/** The `name` attribute values rendered by `body`, a component's JSX. */
async function render(name: string, body: string): Promise<string[]> {
  const html = await renderGoTemplateComponent({
    source: `
const BASE: Record<'docs' | 'blog', string> = { docs: '/x/', blog: '/y/' }
export function T({ int, float, neg, flag, on, kind, rows, str, num }: { int: number; float: number; neg: number; flag: boolean; on: boolean; kind: 'docs' | 'blog'; rows: { id: string; n: number; d?: string }[]; str?: string; num?: number }) {
  const double = (x: number) => x * 2
  const suffix = \`\${2}x\`
  const prefix = \`x\${2}\`
  const items = [{ label: 'a' }]
  return ${body}
}
`,
    adapter: new GoTemplateAdapter(),
    props: { ...PROPS },
  })
  return [...html.matchAll(new RegExp(` ${name}="([^"]*)"`, 'g'))].map(m => m[1])
}

/** Each expression, and the text JavaScript converts it to. */
const VALUES: Record<string, string> = {
  int: '1234567890',
  float: '1234567.5',
  neg: '-1234567890',
  'int + 1': '1234567891',
  flag: 'true',
  str: 'undefined',
  num: 'undefined',
}

/** A branch before or after the value, and the literal text it renders as. */
const FORMS: { branch: [string, string]; plain: [string, string] }[] = [
  { branch: ["${on ? '/x/' : '/y/'}", ''], plain: ['/x/', ''] },
  { branch: ['${BASE[kind]}', ''], plain: ['/x/', ''] },
  { branch: ['/x/', "${on ? '/t' : ''}"], plain: ['/x/', '/t'] },
]

describe('GoTemplateAdapter - a value beside a branch in a template-literal attribute (#4008)', () => {
  for (const [element, attr] of [['a', 'href'], ['p', 'title'], ['p', 'style']]) {
    test(`\`${attr}\` prints each value as the literal without the branch does`, async () => {
      const literals = FORMS.flatMap(({ branch, plain }) =>
        Object.entries(VALUES).flatMap(([expr, text]) =>
          [branch, plain].map(([before, after]) => ({
            jsx: `<${element} ${attr}={\`${before}\${${expr}}${after}\`} />`,
            expected: `${plain[0]}${text}${plain[1]}`,
          }))))
      expect(await render(attr, `<div>${literals.map(l => l.jsx).join('')}</div>`)).toEqual(literals.map(l => l.expected))
    })
  }

  // Only the literal with a branch inlines a local helper: without one the
  // call is refused.
  test('a local helper call beside a branch', async () => {
    expect(await render('title', `<p title={\`\${on ? 'a' : 'b'}\${double(int)}\`} />`))
      .toEqual(['a2469135780'])
  })

  test('a value of a nested template literal', async () => {
    expect(await render('title', `<p title={\`\${on ? 'a' : 'b'}\${\`-\${int}-\${str}\`}\`} />`))
      .toEqual(['a-1234567890-undefined'])
  })

  test('a value of a loop row', async () => {
    expect(await render('title', `<ul>{rows.map(row => <li key={row.id} title={\`\${on ? 'a' : 'b'}\${row.n}-\${row.d}\`} />)}</ul>`))
      .toEqual(['a1234567890-undefined'])
  })

  // An unrolled loop row folds the const to a Go value, which has to stay
  // inside an action. Outside one, the const's literal is template text.
  for (const [element, attr] of [['a', 'href'], ['p', 'title']]) {
    test(`a const holding a template literal, in an unrolled loop row and outside one (\`${attr}\`)`, async () => {
      const value = "\`\${on ? 'a' : 'b'}-\${suffix}-\${prefix}\`"
      const row = `<li key={item.label}><${element} ${attr}={${value}} /></li>`
      expect(await render(attr, `<div><ul>{items.map(item => ${row})}</ul><${element} ${attr}={${value}} /></div>`))
        .toEqual(['a-2x-x2', 'a-2x-x2'])
    })
  }

  // The literal is an expression there, and its ternary a value of it.
  test('a branch in a ternary that omits the attribute', async () => {
    expect(await render('title', `<p title={flag ? \`\${on ? 'a' : 'b'}\${int}-\${str}\` : undefined} />`))
      .toEqual(['a1234567890-undefined'])
  })

  // html/template writes a Go value as the JavaScript value of its type, and
  // a converted one as a quoted string (`handler-literal-value-as-string`).
  test('a handler keeps the JavaScript type of a value beside a branch', async () => {
    expect(await render('onclick', `<p onclick={\`\${on ? 'f' : 'g'}(\${int}, \${flag})\`} />`))
      .toEqual(['f( 1234567890 ,  true )'])
  })
})
