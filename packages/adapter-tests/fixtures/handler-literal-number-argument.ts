import { createFixture } from '../src/types'

/** A number and a boolean as arguments in the template literal of a string event handler. */
export const fixture = createFixture({
  id: 'handler-literal-number-argument',
  description: 'A number in the template literal of a string event handler is written as a number',
  source: `
export function HandlerLiteralNumberArgument({ n, on }: { n: number; on: boolean }) {
  return <button onclick={\`selectRow(\${n}, \${on})\`}>go</button>
}
`,
  props: { n: 42, on: true },
  expectedHtml: `
    <button bf-s="test" bf="s0" onclick="selectRow(42, true)">go</button>
  `,
})
