import { createFixture } from '../src/types'

/**
 * A number and a boolean as arguments in the template literal of a string
 * event handler, as the whole attribute value and in a ternary that omits it.
 */
export const fixture = createFixture({
  id: 'handler-literal-number-argument',
  description: 'A number in the template literal of a string event handler is written as a number',
  source: `
export function HandlerLiteralNumberArgument({ n, on }: { n: number; on: boolean }) {
  return (
    <div>
      <button onclick={\`selectRow(\${n}, \${on})\`}>whole</button>
      <button onclick={on ? \`selectRow(\${n}, \${on})\` : undefined}>omittable</button>
    </div>
  )
}
`,
  props: { n: 42, on: true },
  expectedHtml: `
    <div bf-s="test">
      <button bf="s0" onclick="selectRow(42, true)">whole</button>
      <button bf="s1" onclick="selectRow(42, true)">omittable</button>
    </div>
  `,
})
