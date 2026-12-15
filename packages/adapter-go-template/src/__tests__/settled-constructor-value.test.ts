import { expect, test } from 'bun:test'
import { normalizeHTML } from '@barefootjs/adapter-tests'
import type { SsrSeedStep } from '@barefootjs/jsx'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter.ts'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render.tsx'
import type { GoEmitContext } from '../adapter/emit-context.ts'
import { GoTemplateAdapter } from '../adapter/go-template-adapter.ts'
import { CompileState } from '../adapter/lib/compile-state.ts'
import { renderGoTemplateComponent } from '../test-render.ts'
import {
  settledConstructorValue,
  type ConstructorDestination,
} from '../adapter/value/static-constructor-value.ts'

type StaticStep = Extract<SsrSeedStep, { kind: 'static' }>
const state = new CompileState()
const ctx = { state } as GoEmitContext
const destination = {
  boxed: { kind: 'field', goType: 'interface{}' },
  spread: { kind: 'spread-map' },
  child: { kind: 'child-input', goType: 'ChildValue', aliases: new Map<string, string>(), structs: new Map([
    ['ChildValue', [{ tsName: 'title', goName: 'Title', goType: 'string' }]],
  ]) },
  arithmetic: { kind: 'arithmetic' },
} satisfies Record<string, ConstructorDestination>

const cases: Array<{
  label: string
  value: StaticStep['value']
  encoding?: StaticStep['encoding']
  expected: Record<keyof typeof destination, string | null>
}> = [
  { label: 'number', value: 2, expected: { boxed: '2', spread: null, child: null, arithmetic: 'bf.Number("2")' } },
  { label: 'last safe integer', value: 9007199254740991, expected: {
    boxed: '9007199254740991', spread: null, child: null, arithmetic: 'bf.Number("9007199254740991")',
  } },
  { label: 'first unsafe integer', value: 9007199254740992, expected: {
    boxed: 'bf.Number("9007199254740992")', spread: null, child: null, arithmetic: 'bf.Number("9007199254740992")',
  } },
  { label: 'negative zero', value: -0, expected: {
    boxed: 'bf.Number("-0")', spread: null, child: null, arithmetic: 'bf.Number("-0")',
  } },
  { label: 'string', value: 'x', expected: { boxed: '"x"', spread: null, child: null, arithmetic: null } },
  { label: 'boolean', value: true, expected: { boxed: 'true', spread: null, child: null, arithmetic: null } },
  { label: 'null', value: null, expected: { boxed: 'nil', spread: null, child: null, arithmetic: null } },
  { label: 'undefined', value: { $undef: true }, encoding: 'undefined-members', expected: {
    boxed: 'bf.Undefined', spread: null, child: null, arithmetic: null,
  } },
  { label: 'array', value: [2, 'x'], expected: {
    boxed: '[]interface{}{2, "x"}', spread: null, child: null, arithmetic: null,
  } },
  { label: 'object', value: { title: 'x' }, expected: {
    boxed: 'map[string]interface{}{"title": "x"}', spread: 'map[string]interface{}{"title": "x"}',
    child: 'ChildValue{Title: "x"}', arithmetic: null,
  } },
  { label: 'nested object', value: { row: { title: 'x' } }, expected: {
    boxed: 'map[string]interface{}{"row": map[string]interface{}{"title": "x"}}',
    spread: null, child: null, arithmetic: null,
  } },
  { label: 'nested array', value: { 'data-values': [1, 2] }, expected: {
    boxed: 'map[string]interface{}{"data-values": []interface{}{1, 2}}',
    spread: null, child: null, arithmetic: null,
  } },
  { label: 'array of objects', value: [{ title: 'x' }], expected: {
    boxed: '[]interface{}{map[string]interface{}{"title": "x"}}', spread: null, child: null, arithmetic: null,
  } },
]

for (const { label, value, encoding, expected } of cases) {
  for (const kind of Object.keys(destination) as (keyof typeof destination)[]) {
    test(`${label} into ${kind}`, () => {
      const step: StaticStep = { kind: 'static', origin: 'signal', name: 'v', value, encoding, serverRead: true }
      expect(settledConstructorValue(ctx, step, destination[kind])).toBe(expected[kind])
    })
  }
}

test.each([
  ['bf.Opt[string]', null, 'bf.Null[string]()'],
  ['bf.Opt[string]', 'x', 'bf.Some[string]("x")'],
  ['[]string', ['x'], '[]string{"x"}'],
  ['[]interface{}', [{ title: 'x' }], null],
  ['int', 9007199254740992, null],
  ['int', -0, null],
  ['string', null, null],
  ['bool', true, 'true'],
] as const)('renders field %s with value %j', (goType, value, expected) => {
  const step: StaticStep = { kind: 'static', origin: 'signal', name: 'v', value, serverRead: true }
  expect(settledConstructorValue(ctx, step, { kind: 'field', goType })).toBe(expected)
})

test('preserves a present undefined member in a boxed map and refuses it in a spread map', () => {
  const step: StaticStep = {
    kind: 'static', origin: 'signal', name: 'v', serverRead: true,
    value: { 'data-value': { $undef: true } }, encoding: 'undefined-members',
  }
  expect(settledConstructorValue(ctx, step, destination.boxed))
    .toBe('map[string]interface{}{"data-value": bf.Undefined}')
  expect(settledConstructorValue(ctx, step, destination.spread)).toBeNull()
  expect(settledConstructorValue(ctx, { ...step, value: { $undef: true } }, { kind: 'field', goType: 'bf.Opt[string]' }))
    .toBe('bf.Undef[string]()')
})

test.each([
  ['scalar attributes', `{ id: 'a"&', title: '', 'data-fraction': 1.25, 'data-zero': 0, 'data-null': null }`],
  ['HTML boolean attributes', '{ hidden: true, disabled: false }'],
  ['class, label and SVG aliases', `{ className: 'active', htmlFor: 'field', httpEquiv: 'refresh', viewBox: '0 0 1 1' }`],
  ['class and spread key', `{ class: 'active', key: 'row' }`],
  ['omitted special keys', `{ id: 'ok', children: [null, false, {}], ref: false, onClick: null, on_custom: null, 'invalid key': [1, 2] }`],
  ['style string', `{ style: 'color:red' }`],
  ['style number', '{ style: 0 }'],
  ['style object', `{ style: { backgroundColor: 'red', color: '', opacity: 0.5, padding: null } }`],
])('renders a settled bag with %s like Hono', async (_label, bag) => {
  const source = `
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { attrs: ${bag} }
export function C() {
  const [attrs] = createSignal(CFG.attrs)
  return <p {...attrs()} />
}
`
  const hono = await renderHonoComponent({ source, adapter: new HonoAdapter() })
  const go = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter() })
  expect(normalizeHTML(go)).toBe(normalizeHTML(hono))
})

const refusedSpreadBags: Array<[string, StaticStep['value']]> = [
  ['boolean data attribute', { 'data-active': true }],
  ['boolean ARIA attribute', { 'aria-hidden': false }],
  ['class array', { className: ['active', 'primary'] }],
  ['camel-case data attribute', { dataCount: 1 }],
  ['non-null ref', { ref: 'ref' }],
  ['event with a scalar value', { onClick: 'handler' }],
  ['renderable children', { children: ['text'] }],
  ['inner HTML', { dangerouslySetInnerHTML: { __html: '<b>x</b>' } }],
  ['invalid name which Go keeps', { 'a`': 'value' }],
  ['boolean style', { style: false }],
  ['empty style string', { style: '' }],
  ['empty style object', { style: { color: null } }],
  ['style with a numeric length', { style: { width: 2 } }],
  ['style with a boolean declaration', { style: { color: true } }],
  ['style with an array declaration', { style: { color: ['red', 'blue'] } }],
  ['style with an object declaration', { style: { color: { value: 'red' } } }],
  ['style with an unsafe declaration', { style: { color: 'red;display:none' } }],
  ['style with another declaration order', { style: { marginTop: '1px', margin: '2px' } }],
]

test.each(refusedSpreadBags)('refuses a settled spread bag with %s', (_label, value) => {
  const step: StaticStep = { kind: 'static', origin: 'signal', name: 'v', value, serverRead: true }
  expect(settledConstructorValue(ctx, step, destination.spread)).toBeNull()
})

test('uses child struct types recursively through a slice and an optional member', () => {
  const step: StaticStep = {
    kind: 'static', origin: 'signal', name: 'v', serverRead: true,
    value: { rows: [{ title: 'x' }, { title: null }] },
  }
  const target: ConstructorDestination = {
    kind: 'child-input',
    goType: 'ChildValue',
    aliases: new Map(),
    structs: new Map([
      ['ChildValue', [{ tsName: 'rows', goName: 'Rows', goType: '[]ChildRow' }]],
      ['ChildRow', [{ tsName: 'title', goName: 'Title', goType: 'bf.Opt[string]' }]],
    ]),
  }
  expect(settledConstructorValue(ctx, step, target))
    .toBe('ChildValue{Rows: []ChildRow{ChildRow{Title: bf.Some[string]("x")}, ChildRow{Title: bf.Null[string]()}}}')
})
