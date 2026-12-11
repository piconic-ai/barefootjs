interface Position {
  id: string
  importLine?: string
  moduleConst?: (expression: string) => string
  localConst?: (expression: string) => string
  clientMarkup?: string
  markup: (expression: string) => string
}

export const POSITIONS: readonly Position[] = [
  {
    id: 'signal-seed',
    importLine: "import { createSignal } from '@barefootjs/client'",
    localConst: e => `const [v] = createSignal(${e})`,
    markup: () => '<p>{v()}</p>',
    clientMarkup: '<p>{/* @client */ v()}</p>',
  },
  {
    id: 'memo-body',
    importLine: "import { createMemo } from '@barefootjs/client'",
    localConst: e => `const v = createMemo(() => ${e})`,
    markup: () => '<p>{v()}</p>',
    clientMarkup: '<p>{/* @client */ v()}</p>',
  },
  { id: 'component-const', localConst: e => `const v = ${e}`, markup: () => '<p>{v}</p>', clientMarkup: '<p>{/* @client */ v}</p>' },
  { id: 'module-const', moduleConst: e => `const V = ${e}`, markup: () => '<p>{V}</p>' },
  { id: 'child-prop', importLine: "import { Child } from './child'", markup: e => `<Child v={${e}} />` },
]

interface Shape {
  id: string
  expression: string
  propType?: string
  props: Record<string, unknown>
  clientEscape?: true
  preamble?: string
}

const optionalX = { propType: '{ x?: string }', props: { x: 'v' } }
const requiredX = { propType: '{ x: string }', props: { x: 'abc' } }

export const SHAPES: readonly Shape[] = [
  { id: 'nullish', expression: "props.x ?? 'd'", ...optionalX },
  { id: 'ternary', expression: "props.x ? 'A' : 'B'", ...optionalX },
  { id: 'length', expression: 'props.x.length', ...requiredX },
  { id: 'upper', expression: 'props.x.toUpperCase()', ...requiredX },
  { id: 'math-max', expression: 'Math.max(props.a, props.b)', propType: '{ a: number; b: number }', props: { a: 1, b: 3 } },
  { id: 'template', expression: '`v:${props.x}`', ...optionalX },
  { id: 'filter-length', expression: 'props.xs.filter(r => r.on).length', propType: '{ xs: { on: boolean }[] }', props: { xs: [{ on: true }, { on: false }] } },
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
