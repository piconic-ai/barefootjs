// An arrow function or function expression the template cannot lower parses as `unsupported`; `callable` says it is
// still a function, so a consumer need not read the refusal reason or the prop name to know.

import { describe, test, expect } from 'bun:test'
import { parseExpression } from '../expression-parser'

describe('unsupported nodes of a function the template cannot lower', () => {
  const FUNCTIONS = [
    ['an array-destructuring parameter', '([x]: [string]) => x'],
    ['a block body with a statement the template cannot lower', '() => { for (const i of [1]) { console.log(i) } }'],
    ['a block-bodied arrow that writes', '() => { setN(1) }'],
    ['a function expression with an unlowerable body', 'function () { setN(1) }'],
    ['an async arrow', 'async () => { await load() }'],
    ['a destructured parameter with a default that reads another binding', '({ a, b = a }) => a'],
  ] as const
  for (const [title, source] of FUNCTIONS) {
    test(`${title} is unsupported and callable`, () => {
      const parsed = parseExpression(`(${source})`)
      expect(parsed.kind).toBe('unsupported')
      expect(parsed.kind === 'unsupported' && parsed.callable).toBe(true)
    })
  }

  for (const source of ['void 0', 'typeof x', 'x!', 'await load()', '`a${b}`.at(-1)()']) {
    test(`${source} is not callable`, () => {
      const parsed = parseExpression(source)
      if (parsed.kind === 'unsupported') expect('callable' in parsed).toBe(false)
    })
  }

  test('a supported shape gets no new key', () => {
    expect(Object.keys(parseExpression('(x) => x'))).not.toContain('callable')
    expect(Object.keys(parseExpression('a ? b : c'))).not.toContain('callable')
  })
})
