import { serverValueFixtures } from '../fixtures/server-value'
import type { JSXDataPoint } from './types'

type PositionId = 'signal-seed' | 'memo-body' | 'component-const' | 'module-const' | 'child-prop'
type ReadBinding = (binding: string) => string
const identity: ReadBinding = binding => binding

interface Position {
  id: PositionId
  importLine?: string
  moduleConst?: (expression: string) => string
  localConst?: (expression: string) => string
  clientMarkup?: string | ((expression: string) => string)
  markup: (expression: string, read?: ReadBinding) => string
}

export const POSITIONS: readonly Position[] = [
  {
    id: 'signal-seed',
    importLine: "import { createSignal } from '@barefootjs/client'",
    localConst: e => `const [v] = createSignal(${e})`,
    markup: (_, read = identity) => `<p>{${read('v()')}}</p>`,
    clientMarkup: '<p>{/* @client */ v()}</p>',
  },
  {
    id: 'memo-body',
    importLine: "import { createMemo } from '@barefootjs/client'",
    localConst: e => `const v = createMemo(() => ${e})`,
    markup: (_, read = identity) => `<p>{${read('v()')}}</p>`,
    clientMarkup: '<p>{/* @client */ v()}</p>',
  },
  { id: 'component-const', localConst: e => `const v = ${e}`, markup: (_, read = identity) => `<p>{${read('v')}}</p>`, clientMarkup: '<p>{/* @client */ v}</p>' },
  { id: 'module-const', moduleConst: e => `const V = ${e}`, markup: () => '<p>{V}</p>' },
  {
    id: 'child-prop', importLine: "import { Child } from './child'", markup: e => `<Child v={${e}} />`,
    clientMarkup: e => `<div>{/* @client */ props.x ? <Child v={${e}} /> : null}</div>`,
  },
]

interface Shape {
  id: string
  expression: string
  propType?: string
  props: Record<string, unknown>
  clientEscape?: true | readonly PositionId[]
  positions?: readonly PositionId[]
  setup?: string
  read?: ReadBinding
  components?: Record<string, string>
  preamble?: string
  componentConst?: { setup?: string; dataPoints: readonly JSXDataPoint[] }
}

const optionalX = { propType: '{ x?: string }', props: { x: 'v' } }
const requiredX = { propType: '{ x: string }', props: { x: 'abc' } }

const valuePositions: readonly PositionId[] = ['signal-seed', 'memo-body', 'component-const']
const memoOnly: readonly PositionId[] = ['memo-body']
const rows = 'const ROWS = [{ id: 1 }, { id: 2 }]'
const importedHelper = {
  clientEscape: true,
  props: {},
  preamble: "import { initialValue } from './values'",
  components: { './values.tsx': 'export const initialValue = () => 9\nexport function Value() { return <p>{initialValue()}</p> }' },
} as const

export const SHAPES: readonly Shape[] = [
  {
    id: 'statement-loop', clientEscape: ['memo-body'], positions: memoOnly, props: {},
    preamble: "const LIST = ['red', 'blue']",
    expression: `{
    const parts: string[] = []
    for (const s of LIST) parts.push(s)
    return parts.join(',')
  }`,
  },
  {
    id: 'statement-reassignment', clientEscape: ['memo-body'], positions: memoOnly, ...requiredX,
    expression: `{
    let c = 'a'
    if (props.x) c += props.x
    return c
  }`,
  },
  {
    id: 'local-array-relational', clientEscape: ['memo-body'], positions: memoOnly, ...requiredX,
    expression: `{
    const parts: string[] = []
    if (props.x) parts.push(props.x)
    return parts.length > 0 ? parts.join(' ') : 'none'
  }`,
  },
  {
    id: 'module-record-prop', positions: valuePositions, propType: "{ k?: 'a' | 'b' }", props: { k: 'b' },
    preamble: "const CLS = { a: 'x', b: 'y' }", expression: "CLS[props.k ?? 'a']",
  },
  {
    id: 'module-map-false', positions: valuePositions, preamble: rows, props: {},
    expression: 'ROWS.map(() => false)',
    // Go treats a non-scalar component const as a field read. Its literal control needs a scalar projection.
    read: binding => binding === 'v' ? 'v.length' : `${binding}[0] === false ? 'false' : 'other'`,
  },
  {
    id: 'module-filter-signal', positions: memoOnly, propType: '{ id: number }', props: { id: 2 },
    preamble: "import { createSignal } from '@barefootjs/client'\n" + rows,
    setup: 'const [id] = createSignal(props.id)', expression: 'ROWS.filter(row => row.id === id())',
    read: binding => `${binding}.length > 0 ? ${binding}[0].id : 'none'`,
  },
  {
    id: 'module-math-round', positions: valuePositions, props: {},
    preamble: 'const A = 0.56', expression: 'Math.round(10 * A)',
  },
  {
    id: 'module-helper-argument', clientEscape: ['memo-body', 'signal-seed', 'component-const'], positions: valuePositions, propType: '{ n: number }', props: { n: 6 },
    preamble: 'const f = (n: number) => n + 1', expression: 'f(props.n)',
  },
  {
    ...importedHelper, id: 'imported-helper', positions: valuePositions, expression: 'initialValue()',
  },
  {
    ...importedHelper, id: 'imported-helper-fallback', positions: ['component-const'],
    expression: 'initialValue() ?? 3',
  },
  { id: 'date-month', clientEscape: ['memo-body', 'signal-seed'], positions: valuePositions, expression: 'new Date(2020, 1, 15).getMonth()', props: {} },
  { id: 'date-day', clientEscape: ['memo-body', 'signal-seed'], positions: valuePositions, expression: 'new Date(2020, 1, 15).getDate()', props: {} },
  {
    id: 'dynamic-date-field', clientEscape: true, positions: ['component-const'],
    expression: 'new Date(2020, 1, props.day).getDate()', propType: '{ day: number }', props: { day: 15 },
  },
  {
    id: 'object-values-reduce', clientEscape: ['memo-body', 'signal-seed'], positions: valuePositions, props: {},
    preamble: 'const COUNTS = { a: 2, b: 5 }', expression: 'Object.values(COUNTS).reduce((s, n) => s + n, 0)',
  },
  { id: 'void-nullish', positions: ['signal-seed', 'component-const'], expression: "(void 0) ?? 'a'", props: {} },
  { id: 'nullish', expression: "props.x ?? 'd'", ...optionalX },
  { id: 'ternary', expression: "props.x ? 'A' : 'B'", ...optionalX },
  { id: 'length', expression: 'props.x.length', ...requiredX },
  {
    id: 'upper', expression: 'props.x.toUpperCase()', ...requiredX,
    componentConst: { dataPoints: [
      { name: 'empty', props: { x: '' } },
      { name: 'non-ascii', props: { x: 'é' } },
    ] },
  },
  {
    id: 'math-max', expression: 'Math.max(props.a, props.b)', propType: '{ a: number; b: number }', props: { a: 1, b: 3 },
    componentConst: { dataPoints: [
      { name: 'zero', props: { a: 0, b: -3 } },
      { name: 'negative', props: { a: -5, b: -3 } },
    ] },
  },
  { id: 'template', expression: '`v:${props.x}`', ...optionalX },
  {
    id: 'filter-length', expression: 'props.xs.filter(r => r.on).length',
    propType: '{ xs: { on: boolean }[] }', props: { xs: [{ on: true }, { on: false }] },
    componentConst: {
      setup: 'const r = { on: false }',
      dataPoints: [
        { name: 'no-matches', props: { xs: [{ on: false }] } },
        { name: 'several-matches', props: { xs: [{ on: true }, { on: false }, { on: true }] } },
      ],
    },
  },
  { id: 'module-member', expression: 'CFG.n', preamble: 'const CFG = { n: 3 }', props: {} },
  { id: 'module-element', expression: 'LIST[0]', preamble: "const LIST = ['a', 'b']", props: {} },
  { id: 'array-literal-length', expression: "[props.x, 'z'].length", ...optionalX },
  { id: 'module-helper', expression: 'mk().k', preamble: "const mk = () => ({ k: 'v' })", props: {} },
  { id: 'at-or', expression: "S.at(1) || 'none'", preamble: "const S = 'abc'", props: {} },
  { id: 'method-out-of-vocabulary', expression: "props.x.localeCompare('m')", propType: requiredX.propType, props: { x: 'v' } },
  { id: 'typeof-out-of-vocabulary', expression: 'typeof props.x', clientEscape: true, ...optionalX },
]

const mixedMethodReason = 'loud on some adapters and silent on others; the registry cannot give one fixture both owners, so it returns when every adapter refuses'

export const WITHHELD = [
  { position: 'child-prop', shape: 'method-out-of-vocabulary', reason: mixedMethodReason },
  { position: 'memo-body', shape: 'method-out-of-vocabulary', reason: mixedMethodReason },
  { position: 'signal-seed', shape: 'method-out-of-vocabulary', reason: mixedMethodReason },
] as const

export const serverValueWitnesses: ReadonlySet<string> = new Set([
  ...serverValueFixtures.map(fixture => fixture.id),
  'server-value-filter-predicate-memo',
  'server-value-filter-predicate-memo-client',
  'module-const-array-spread-unresolved',
  'module-const-array-spread-unresolved-client',
  'memo-typeof-block-statements',
  'memo-typeof-block-statements-client',
  'server-value-extra-earlier-memo-signal',
  'server-value-extra-module-object-identity',
  'server-value-extra-module-object-identity-client',
  'server-value-extra-module-object-getter-alias',
  'server-value-extra-module-object-getter-alias-client',
  'server-value-extra-module-loose-array-equality',
  'server-value-extra-module-loose-array-equality-client',
  'server-value-extra-module-record-index-compare',
  'server-value-extra-module-record-truthiness',
  'server-value-extra-provider-context',
  'server-value-extra-provider-context-client',
  'server-value-extra-provider-empty-filter',
  'server-value-extra-provider-field-refusal',
  'server-value-extra-provider-field-seed',
  'server-value-extra-provider-getter-refusal',
  'server-value-extra-provider-getter-seed',
  'server-value-extra-static-number-memo',
  'server-value-extra-static-number-signal',
  'combobox-form-demo',
  'select-form-demo',
  'data-table-filtering-demo',
  'data-table-selection-demo',
  'toggle:outline-lg',
  // Declared divergences of the old-symptom repros: they run, and fail once the render matches the reference.
  'memo-object-literal-spread-call',
  'literal-const-method-shorthand-child-prop',
  'component-const-callback-child-prop',
  'component-const-callback-provider-value',
  'component-const-callback-find-read',
  'memo-array-literal-length-arithmetic',
  'memo-object-literal-member-read-of-seed',
  'memo-props-object-member-read',
  'memo-props-object-member-read-client',
  'memo-props-object-child-input-read',
  'memo-props-object-mixed-member-read',
  'memo-ternary-over-array-literal-of-seed',
  'style-object-markup-seed-value',
])
