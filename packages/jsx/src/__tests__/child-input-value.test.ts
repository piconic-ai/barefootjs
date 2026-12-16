import { expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { classifyEventNamedChildInput } from '../child-input-value'
import { buildMetadata } from '../compiler'
import { parseExpression } from '../expression-parser'
import { BindingScope } from '../scope/binding-scope'

const declarations = `
interface Item { label: string; getLabel(): string }
interface Callable { (): void; label: string }
interface InheritedCallable extends Callable { other: number }
type Mode = 'a' | 'b'
`
const props = `{
  word: string; count: number; flag: boolean; mode: 'a' | 'b'; aliasMode: Mode;
  items: string[]; item: Item; rows: Item[]; untypedRows: any[];
  onPick: () => void; optionalPick?: () => void; pick: string | (() => void);
  unchecked: any; opaque: unknown; unresolved: Unresolved; generic: T;
  callable: Callable; inheritedCallable: InheritedCallable; inlineCallable: { (): void };
  fn: Function; optionalWord?: string | null;
}`

function classify(expression: string, signature = `props: ${props}`, rowSource?: string, seed = "'seed'") {
  const analyzer = analyzeComponent(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    ${declarations}
    export function Parent<T>(${signature}) {
      ${expression === 'word()' ? `const [word] = createSignal(${seed})` : ''}
      return <Child onSelect={${expression}} />
    }
  `, 'Parent.tsx', 'Parent')
  const metadata = buildMetadata(analyzer)
  const outer = BindingScope.forComponent(metadata.propsObjectName ?? null)
  const scope = rowSource ? outer.enterLoopRow({ param: 'item', arrayParsed: parseExpression(rowSource) }) : outer
  return classifyEventNamedChildInput('onSelect', parseExpression(expression), metadata, scope)
}

test.each([
  ['props.word', 'data'],
  ['props.count', 'data'],
  ['props.flag', 'data'],
  ['props.mode', 'data'],
  ['props.aliasMode', 'data'],
  ['props.items', 'data'],
  ['props.item', 'data'],
  ['props.item.label', 'data'],
  ['props.onPick', 'handler'],
  ['props.optionalPick', 'handler'],
  ['props.pick', 'handler'],
  ['props.unchecked', 'handler'],
  ['props.opaque', 'handler'],
  ['props.unresolved', 'handler'],
  ['props.generic', 'handler'],
  ['props.callable', 'handler'],
  ['props.inheritedCallable', 'handler'],
  ['props.inlineCallable', 'handler'],
  ['props.fn', 'handler'],
  ['null', 'handler'],
  ["props.word.split('-')[0]", 'data'],
  ['props.word.trim()', 'data'],
  ['props.count.toFixed(2)', 'data'],
  ['props.flag.valueOf()', 'data'],
  ['props.items.find(() => true)', 'handler'],
  ['props.items.slice(0)', 'handler'],
  ["props.word + 'x'", 'data'],
  ['`word: ${props.word}`', 'data'],
  ['props.onPick ?? props.word', 'handler'],
  ["props.word ?? 'x'", 'data'],
  ["props.optionalWord ?? 'x'", 'data'],
  ["((props.word as string)!) || 'x'", 'data'],
  ["props.flag && (props.word as string)", 'data'],
  ["props.flag && props.opaque", 'handler'],
  ['props.flag ? props.word : props.count', 'data'],
  ['props.flag ? props.word : props.onPick', 'handler'],
  ['(props.onPick as unknown as string)!', 'handler'],
  ['((props.word as string)!).trim()', 'data'],
  ['props.onPick ?? (() => {})', 'handler'],
  ['word()', 'data'],
] as const)('classifies %s as %s', (expression, expected) => {
  expect(classify(expression, expression === 'word()' ? '' : undefined)).toBe(expected)
})

test('uses the annotation of a destructured prop', () => {
  expect(classify('word', '{ word }: { word: string }')).toBe('data')
  expect(classify('word', '{ word }')).toBe('handler')
  expect(classify('word')).toBe('handler')
})

test.each([
  ['props.rows', 'data'],
  ['props.untypedRows', 'handler'],
  ["[{ label: 'inferred' }]", 'handler'],
] as const)('classifies a row field from %s as %s', (source, expected) => {
  expect(classify('item.label', undefined, source)).toBe(expected)
})

test('keeps data proofs from a null or declared array seed', () => {
  expect(classify('word()', '', undefined, 'null')).toBe('data')
  expect(classify('word()', 'props: { items: string[] }', undefined, 'props.items.slice(0)')).toBe('data')
})
