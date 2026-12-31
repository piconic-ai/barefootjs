/**
 * A prop with no declared type (`function C(props)`) may be a boolean or a
 * number: `+` and template literals stringify it as JS does, not as the host
 * language does.
 */
import { test, expect } from 'bun:test'
import { ErbAdapter } from '../adapter'
import { renderErbComponent, ErbNotAvailableError } from '../test-render'

const SOURCE = `
'use client'
import { createSignal } from '@barefootjs/client'
export function C(props) {
  const [n] = createSignal(1)
  return <div title={\`t \${props.ok}\`}>
    <p>{'n: ' + n() + ' ' + props.ok}</p>
    <p>{\`l \${props.ok}\`}</p>
    <p>{'d ' + (props.ok ?? 'z')}</p>
  </div>
}
`

for (const [label, ok, text] of [
  ['true', true, 'true'],
  ['false', false, 'false'],
  ['number', 2, '2'],
  ['string', 'a', 'a'],
  ['omitted', undefined, 'undefined'],
] as const) {
  test(`an untyped ${label} prop concatenates as JS does (erb)`, async () => {
    let html: string
    try {
      html = await renderErbComponent({ source: SOURCE, adapter: new ErbAdapter(), props: ok === undefined ? {} : { ok } })
    } catch (err) {
      if (err instanceof ErbNotAvailableError) {
        console.log(`Skipping: ${err.message}`)
        return
      }
      throw err
    }
    expect(html).toContain(`title="t ${text}"`)
    expect(html).toContain(`n: 1 ${text}<`)
    expect(html).toContain(`l ${text}<`)
    expect(html).toContain(`d ${ok === undefined ? 'z' : text}<`)
  })
}
