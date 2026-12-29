import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'

function errorCodes(loop: string) {
  const source = `
'use client'
const LIST = ['c', 'a', 'b']
export function Example(props: { n: number }) {
  return <ul>${loop}</ul>
}
`
  return compileJSX(source, 'Example.tsx', { adapter: new GoTemplateAdapter() }).errors.map(e => e.code)
}

describe('loop over a method call on an array const', () => {
  test('refuses a call that cannot be folded at compile time', () => {
    expect(errorCodes('{LIST.slice(0, props.n).map(v => <li key={v}>{v}</li>)}')).toEqual(['BF101'])
    expect(errorCodes('{LIST.map(v => v).map(v => <li key={v}>{v}</li>)}')).toEqual(['BF101'])
  })

  test('accepts it in a client-only position', () => {
    expect(errorCodes('{/* @client */ LIST.slice(0, props.n).map(v => <li key={v}>{v}</li>)}')).toEqual([])
  })
})
