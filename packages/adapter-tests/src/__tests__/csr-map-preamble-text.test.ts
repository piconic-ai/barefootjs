/**
 * An array built in a `.map()` callback preamble can hold both JSX and data
 * strings. In the client render the JSX entries are markup and the strings are
 * text, as the Hono reference renders them.
 */
import { describe, expect, test } from 'bun:test'
import { renderCsrComponent } from '../csr-render'

async function renderRow(body: string): Promise<string> {
  const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function Rows() {
  const [rows] = createSignal([{ id: 1, text: '<i>q</i>' }])
  return <ul>{rows().map(row => { ${body} })}</ul>
}`
  const html = await renderCsrComponent({ source })
  const row = /<li[^>]*>(.*)<\/li>/.exec(html)?.[1] ?? html
  return row.replace(/<!--[^>]*-->/g, '')
}

const BOTH = '<b>x</b>&lt;i&gt;q&lt;/i&gt;'
const LI = 'return <li key={row.id}>{out}</li>'

describe('data strings in a preamble-built array are text', () => {
  test.each([
    ['array literal', `const out = [<b>x</b>, row.text]; ${LI}`, BOTH],
    ['conditional entries', `const out = [row.id ? <b>x</b> : row.text, row.id > 5 ? <b>y</b> : row.text]; ${LI}`, BOTH],
    ['conditional value', `const out = row.id > 5 ? <b>x</b> : row.text; ${LI}`, '&lt;i&gt;q&lt;/i&gt;'],
    ['push', `const out = [<b>x</b>]; out.push(row.text); ${LI}`, BOTH],
    ['push of a spread', `const out = [<b>x</b>]; out.push(...[row.text]); ${LI}`, BOTH],
    ['spread of a data array', `const texts = [row.text]; const out = [<b>x</b>, ...texts]; ${LI}`, BOTH],
    ['spread of a built array', `const a = [<b>x</b>]; const out = [...a, row.text]; ${LI}`, BOTH],
    ['copy filled by push', `const a = [<b>x</b>]; const out = []; out.push(...a, row.text); ${LI}`, BOTH],
    ['spread in the child', `const out = [<b>x</b>]; return <li key={row.id}>{[...out, row.text]}</li>`, BOTH],
    ['concat in the child', `const out = [<b>x</b>]; return <li key={row.id}>{out.concat(row.text)}</li>`, BOTH],
    ['array assigned after declaration', `let out = []; out = [<b>x</b>, row.text]; ${LI}`, BOTH],
    ['assigned copy of a built array', `const a = [<b>x</b>]; let out = []; out = [...a, <em>z</em>, row.text]; ${LI}`, '<b>x</b><em>z</em>&lt;i&gt;q&lt;/i&gt;'],
    ['`??=` element', `let el; el ??= <b>x</b>; return <li key={row.id}>{el}</li>`, '<b>x</b>'],
    ['`||=` element', `let el; el ||= <b>x</b>; return <li key={row.id}>{el}</li>`, '<b>x</b>'],
    ['`&&=` element', `let el = row.id > 0; el &&= <b>x</b>; return <li key={row.id}>{el}</li>`, '<b>x</b>'],
    ['`??=` keeping a data string', `let el = row.text; el ??= <b>x</b>; ${LI.replace('out', 'el')}`, '&lt;i&gt;q&lt;/i&gt;'],
    ['`||=` keeping a data string', `let el = row.text; el ||= <b>x</b>; ${LI.replace('out', 'el')}`, '&lt;i&gt;q&lt;/i&gt;'],
    ['`&&=` keeping a falsy number', `let el = row.id - 1; el &&= <b>x</b>; ${LI.replace('out', 'el')}`, '0'],
    ['`??=` copy of a built array', `const a = [<b>x</b>]; let out; out ??= a.concat(row.text); ${LI}`, BOTH],
    ['assignment inside a declaration', `let a; const out = (a = <b>x</b>); ${LI}`, '<b>x</b>'],
    ['assignment inside a push', `let a; const out = []; out.push(a = <b>x</b>); ${LI}`, '<b>x</b>'],
    ['assignment inside a nested callback', `const out = [1].map(() => { let c; c = <b>x</b>; return c }); ${LI}`, '<b>x</b>'],
    ['local named like the runtime helper', `const markupOrEmpty = row.text; const out = [<b>x</b>, markupOrEmpty]; ${LI}`, BOTH],
    ['nested array', `const out = [[<b>x</b>, row.text]]; ${LI}`, BOTH],
    ['boolean entry', `const out = [<b>x</b>, row.id > 0]; ${LI}`, '<b>x</b>'],
    // The reference renders a joined string as text.
    ['joined string', `const out = [<b>x</b>, row.text].join(''); ${LI}`, '&lt;b&gt;x&lt;/b&gt;&lt;i&gt;q&lt;/i&gt;'],
  ])('%s', async (_name, body, expected) => {
    expect(await renderRow(body)).toBe(expected)
  })
})
