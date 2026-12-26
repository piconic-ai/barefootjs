import { createFixture } from '../src/types'

/**
 * A number that ends a function name in the template literal of a string event
 * handler, as the whole attribute value and in a ternary that omits it.
 */
export const fixture = createFixture({
  id: 'handler-literal-number-in-name',
  description: 'A number in the template literal of a string event handler continues the name before it',
  source: `
export function HandlerLiteralNumberInName({ n, on }: { n: number; on: boolean }) {
  return (
    <div>
      <button onclick={\`select\${n}()\`}>whole</button>
      <button onclick={on ? \`select\${n}()\` : undefined}>omittable</button>
    </div>
  )
}
`,
  props: { n: 42, on: true },
  expectedHtml: `
    <div bf-s="test">
      <button bf="s0" onclick="select42()">whole</button>
      <button bf="s1" onclick="select42()">omittable</button>
    </div>
  `,
})
