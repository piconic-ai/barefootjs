import { createFixture } from '../src/types'

/**
 * The full repro of #4031, a server component (no `'use client'`):
 * `const label = props.children ?? fallback()` with a module function
 * `fallback`, read in text with the children absent. The tracker repro
 * leaves `Note` unexported; the fixture exports it so it can be rendered.
 *
 * The cause is not the `??` or the children prop: the returned string looks
 * like markup, and the function must still be read as a plain function, not
 * as a JSX helper (see `module-call-markup-string-positions`).
 */
export const fixture = createFixture({
  id: 'component-const-children-fallback-module-call-server',
  description: 'A server component const whose fallback calls a module function renders the fallback when children are absent (#4031)',
  source: `
function fallback() { return '<s>missing</s>' }
export function Note(props: { children?: unknown }) {
  const label = props.children ?? fallback()
  return <b>{label}</b>
}
`,
  props: {},
  expectedHtml: `
    <b bf-s="test">&lt;s&gt;missing&lt;/s&gt;</b>
  `,
})
