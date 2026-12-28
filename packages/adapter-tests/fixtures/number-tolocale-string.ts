import { createFixture } from '../src/types'

/**
 * Zero-argument `toLocaleString()` on a number formats with the engine's locale
 * data, which a template backend does not have. It used to lower as a field
 * read on the number (`.Price.ToLocaleString` on Go), which built and then
 * failed or rendered empty. Template adapters refuse it; the reference
 * evaluates it as JavaScript.
 *
 * `escapes` twin: `number-tolocale-string-client`.
 */
export const fixture = createFixture({
  id: 'number-tolocale-string',
  description: 'Zero-argument toLocaleString() on a number prop, refused by template adapters',
  source: `
'use client'
export function NumberToLocaleString({ price }: { price: number }) {
  return <div>{price.toLocaleString()}</div>
}
`,
  props: { price: 1234567 },
  escapes: [{ kind: 'client-directive', fixture: 'number-tolocale-string-client' }],
  expectedHtml: `
    <div bf-s="test" bf="s1"><!--bf:s0-->1,234,567<!--/--></div>
  `,
})
