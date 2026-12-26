/**
 * What `splitLiteralValue` gives an adapter for one value of a
 * template-literal attribute that a ternary or a `Record` lookup splits into
 * parts: the value as a literal of its own, or, when it may be markup the
 * parent rendered, the value with only its nil converted.
 */
import { describe, test, expect } from 'bun:test'
import {
  analyzeComponent,
  buildMetadata,
  collectOperandTyping,
  parseExpression,
  stringifyParsedExpr,
  BindingScope,
  type IRTemplatePart,
} from '../index'
import { childrenPropNames, splitLiteralValue } from '../adapters/split-literal-value'

const TYPES = `{ d?: string; n: number; flag: boolean; nums: number[]; any?: any; list: any[]; row: { icon: any; name?: string }; children?: string | number }`

function lower(source: string, value: string, parts: IRTemplatePart[] = [TERNARY]): string {
  const metadata = buildMetadata(analyzeComponent(source, 'c.tsx'))
  const parsed = parseExpression(value)
  const part = { type: 'expression', expr: value, parsed } as Extract<IRTemplatePart, { type: 'expression' }>
  const out = splitLiteralValue([...parts, part], part, {
    typing: collectOperandTyping(metadata).at(BindingScope.forComponent(metadata.propsObjectName)),
    computedConsts: null,
    childrenNames: childrenPropNames(metadata),
  })
  return out === parsed ? 'unchanged' : stringifyParsedExpr(out)
}

const TERNARY: IRTemplatePart = { type: 'ternary', condition: 'on', whenTrue: 'a', whenFalse: 'b' }
const LOOKUP: IRTemplatePart = { type: 'lookup', cases: { a: 'x' }, key: 'kind' }
const DESTRUCTURED = `export function C({ d, n, flag, nums, any, list, row, children: kid }: ${TYPES}) { return <p>{n}</p> }`
const PROPS_OBJECT = `export function C(props: ${TYPES}) { const { children } = props; return <p>{props.n}</p> }`

describe('splitLiteralValue', () => {
  test('a literal without a ternary or a lookup is not split', () => {
    expect(lower(DESTRUCTURED, 'd', [{ type: 'string', value: 'a' }])).toBe('unchanged')
  })

  test('beside a ternary or a lookup, a value is a literal of its own', () => {
    expect(lower(DESTRUCTURED, 'd')).toBe('`${d}`')
    expect(lower(DESTRUCTURED, 'd', [LOOKUP])).toBe('`${d}`')
  })

  for (const value of ['n', 'flag', 'nums', 'n + 1', '`-${d}`', "d ?? 'x'", 'nums.map(x => x + 1)', "nums.join('-')", 'helper(any)']) {
    test(`\`${value}\` cannot be markup`, () => {
      expect(lower(DESTRUCTURED, value)).toBe('`${' + stringifyParsedExpr(parseExpression(value)) + '}`')
    })
  }

  // JSX the parent rendered is text already.
  for (const value of ['any', 'row.icon', 'any || d', 'list[0]', 'kid']) {
    test(`\`${value}\` may be markup, so only its nil is converted`, () => {
      const text = stringifyParsedExpr(parseExpression(value))
      const out = lower(DESTRUCTURED, value)
      expect(out).toContain('== null')
      expect(out).toContain('`${' + text + '}`')
    })
  }

  test('a value that may be markup and is never nil is left as it is', () => {
    expect(lower(DESTRUCTURED, "kid ?? 'x'")).toBe('unchanged')
    expect(lower(DESTRUCTURED, 'list')).toBe('unchanged')
  })

  test('`children` is one through the props object and a body destructure too', () => {
    expect(lower(PROPS_OBJECT, 'props.children')).toContain('== null')
    expect(lower(PROPS_OBJECT, 'children')).toContain('== null')
    expect(lower(PROPS_OBJECT, 'props.d')).toBe('`${props.d}`')
  })
})
