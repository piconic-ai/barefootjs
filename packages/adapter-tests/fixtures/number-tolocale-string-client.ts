import { createFixture } from '../src/types'

/**
 * The `/* @client *\/` escape for `number-tolocale-string`: the server renders
 * nothing and the browser formats the number. A number survives the `bf-p`
 * JSON round trip, so the call is safe at hydrate.
 */
export const fixture = createFixture({
  id: 'number-tolocale-string-client',
  description: 'Client-only toLocaleString() on a number prop compiles on every adapter',
  source: `
'use client'
export function NumberToLocaleStringClient({ price }: { price: number }) {
  return <div>{/* @client */ price.toLocaleString()}</div>
}
`,
  props: { price: 1234567 },
  expectedHtml: `
    <div bf-s="test" bf="s1"></div>
  `,
})
