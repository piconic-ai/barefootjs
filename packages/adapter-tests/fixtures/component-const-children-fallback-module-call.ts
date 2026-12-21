import { createFixture } from '../src/types'

/**
 * The full repro of #4031: `const label = props.children ?? fallback()`
 * with a module function `fallback`, read in text. Template adapters
 * rendered the const empty where Hono renders the fallback's string
 * (escaped).
 */
export const fixture = createFixture({
  id: 'component-const-children-fallback-module-call',
  description: 'A component const whose fallback calls a module function renders the fallback when children are absent (#4031)',
  source: `
'use client'
function fallback() { return '<s>missing</s>' }
export function ComponentConstChildrenFallbackModuleCall(props: { children?: unknown }) {
  const label = props.children ?? fallback()
  return <b>{label}</b>
}
`,
  props: {},
  expectedHtml: `
    <b bf-s="test">&lt;s&gt;missing&lt;/s&gt;</b>
  `,
})
