import { createFixture } from '../src/types'

/**
 * A style object whose value holds markup characters. The signal is seeded
 * `props.v ?? f()`, `f` returning a markup-looking string; a literal value
 * reads the same way.
 */
export const fixture = createFixture({
  id: 'style-object-markup-seed-value',
  description: 'A style object value holding markup characters is escaped once',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
function f() { return '<a/>' }
export function Note(props: { v?: string }) {
  const [a] = createSignal(props.v ?? f())
  return <p style={{ color: a() }}>t</p>
}
`,
  props: {},
  expectedHtml: `
    <p bf-s="test" bf="s0" style="color:&lt;a/&gt;">t</p>
  `,
})
