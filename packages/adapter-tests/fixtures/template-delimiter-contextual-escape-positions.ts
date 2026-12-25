import { createFixture } from '../src/types'

/**
 * `template-delimiter-contextual-escape` over the other positions of the
 * brace in the literal text (start, middle, end, doubled, around two
 * expressions, in a loop row) and the other attributes a template engine may
 * escape by context: a URL (`href`, `src`, `action`, `formaction`, `srcset`),
 * a `style` and an event handler. `title` is the plain attribute.
 */
export const fixture = createFixture({
  id: 'template-delimiter-contextual-escape-positions',
  description: 'A tag-opening brace anywhere in a template-literal URL, style or handler attribute prints as written',
  source: `
'use client'
export function TemplateDelimiterContextualEscapePositions({ a, b, items }: { a: 'x' | 'z'; b: 'y' | 'w'; items: string[] }) {
  return (
    <div>
      <a href={\`{\${a}}\`}>start</a>
      <a href={\`{{\${a}}}\`}>start doubled</a>
      <a href={\`/p{{q}}\${a}{{r}}\`}>middle</a>
      <a href={\`/p\${a}{\`}>end</a>
      <a href={\`/p{\${a}}/{\${b}}\`}>two</a>
      <a href={\`/p?q={\${a}}#{\${b}}\`}>query</a>
      <img src={\`/p{\${a}}\`} srcSet={\`/p{\${a}} 2x\`} />
      <form action={\`/p{\${a}}\`}><button formAction={\`/p{\${a}}\`}>send</button></form>
      <p style={\`--v:{\${a}};--w:{{\${b}}}\`}>style</p>
      <p style={\`background:url('/p{\${a}}')\`}>style url</p>
      <button onclick={\`f('{\${a}}', '{{\${b}}}')\`}>handler</button>
      <p title={\`{\${a}} {{\${b}}}\`}>plain</p>
      <ul>{items.map(item => <li key={item}><a href={\`/p{\${item}}\`}>row</a></li>)}</ul>
    </div>
  )
}
`,
  props: { a: 'x', b: 'y', items: ['r1', 'r2'] },
  expectedHtml: `
    <div bf-s="test">
      <a bf="s0" href="{x}">start</a>
      <a bf="s1" href="{{x}}">start doubled</a>
      <a bf="s2" href="/p{{q}}x{{r}}">middle</a>
      <a bf="s3" href="/px{">end</a>
      <a bf="s4" href="/p{x}/{y}">two</a>
      <a bf="s5" href="/p?q={x}#{y}">query</a>
      <img bf="s6" src="/p{x}" srcset="/p{x} 2x">
      <form action="/p{x}" bf="s8"><button bf="s7" formaction="/p{x}">send</button></form>
      <p bf="s9" style="--v:{x};--w:{{y}}">style</p>
      <p bf="s10" style="background:url(&#39;/p{x}&#39;)">style url</p>
      <button bf="s11" onclick="f(&#39;{x}&#39;, &#39;{{y}}&#39;)">handler</button>
      <p bf="s12" title="{x} {{y}}">plain</p>
      <ul bf="s14">
        <li data-key="r1"><a bf="s13" href="/p{r1}">row</a></li>
        <li data-key="r2"><a bf="s13" href="/p{r2}">row</a></li>
      </ul>
    </div>
  `,
})
