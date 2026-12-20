import { expect, test } from 'bun:test'
import { planComponentProps, resolveComponentPropKeys } from '../adapters/component-props'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { walkTemplatePositions } from '../template-position-walk'
import type { ComponentIR, IRComponent } from '../types'

function planInput(declarations: string, children: string, body = '<Child value={token} />') {
  const { files } = compileJSX(`
    'use client'
    import { createMemo, createSignal } from '@barefootjs/client'
    class Token { n = 1 }
    ${children}
    export function Parent(props: { n: number; rows: number[] }) {
      ${declarations}
      return <section>${body}</section>
    }
  `, 'Parent.tsx', { adapter: new TestAdapter(), outputIR: true })
  const ir = files
    .filter(file => file.type === 'ir')
    .map(file => JSON.parse(file.content) as ComponentIR)
    .find(component => component.metadata.componentName === 'Parent')!
  const calls = new Set<IRComponent>()
  walkTemplatePositions(ir.root, ({ childCall }) => {
    if (childCall) calls.add(childCall)
  })
  expect(calls.size).toBe(1)
  const [call] = calls
  const keys = resolveComponentPropKeys(planComponentProps(call!, {
    propsObjectName: 'props',
    propsParams: [],
  }))
  return keys?.map(key => key.key)
}

const handler = `function Child({ value }: { value: unknown }) {
  return <button onClick={() => console.log(value)}>check</button>
}`

test.each([
  'const token = new Map()',
  'const token = new Token()',
  'const token = () => props.n',
  'const made = new Map(); const token = made',
  'const [n] = createSignal(1); const get = n; const token = { n: get() }',
  'const [n] = createSignal(1); const token = [n()]',
])('omits an input read only by a handler (%s)', declaration => {
  expect(planInput(declaration, handler)).not.toContain('value')
})

test.each([
  ['text', '<p>{value.n}</p>'],
  ['attribute', '<p title={String(value.n)} />'],
  ['condition', '<p>{value.n ? "yes" : "no"}</p>'],
  ['loop row', '<ul>{[0].map(i => <li key={i}>{value.n}</li>)}</ul>'],
])('keeps a non-literal const read in %s', (_position, jsx) => {
  expect(planInput('const token = new Token()', `
    function Child({ value }: { value: Token }) { return ${jsx} }
  `)).toContain('value')
})

test('follows same-file forwarding to the actual reader', () => {
  const forward = 'function Forward(p: { value: unknown }) { return <i><Child value={p.value} /></i> }'
  const call = '<Forward value={token} />'
  const declaration = 'const token = new Map()'
  expect(planInput(declaration, forward + handler, call)).not.toContain('value')
  expect(planInput(declaration, forward + `
    function Child({ value }: { value: unknown }) { return <p>{String(value)}</p> }
  `, call)).toContain('value')
})

test('keeps inputs to imported children in a single-component file and through a same-file forwarder', () => {
  const declaration = 'const token = new Map()'
  const imported = "import { Child } from './Child'"
  expect(planInput(declaration, imported)).toContain('value')
  expect(planInput(declaration, imported + `
    function Forward(p: { value: unknown }) { return <i><Child value={p.value} /></i> }
  `, '<Forward value={token} />')).toContain('value')
})

test('keeps inputs that a read default can use', () => {
  expect(planInput('const token = new Token()', `
    function Child({ value, label = value.n }: { value: Token; label?: number }) {
      return <p>{label}</p>
    }
  `)).toContain('value')
})

test('keeps inputs serialized for independent roots, including through a forwarder', () => {
  const declaration = 'const token = props.n + 1'
  const independent = `function Child({ value }: { value: number }) {
    return <button data-bf-permanent="kid" onClick={() => console.log(value)}>check</button>
  }`
  expect(planInput(declaration, independent)).toContain('value')
  expect(planInput(declaration, independent + `
    function Forward(p: { value: number }) { return <i><Child value={p.value} /></i> }
  `, '<Forward value={token} />')).toContain('value')
})

test('keeps a loop binding that shadows the outer const', () => {
  expect(planInput('const token = new Map()', handler,
    '{props.rows.map(token => <div key={token}><Child value={token} /></div>)}')).toContain('value')
})

test.each(["'x'", '1', 'false', "''", '0', '{ n: 1 }', '[1, 2]'])(
  'preserves the existing plan for a literal initializer (%s)', initializer => {
    expect(planInput(`const token = ${initializer}`, handler)).toContain('value')
  },
)

test.each(['memo()', 'nested()'])('preserves server-read memo inputs (%s)', value => {
  expect(planInput('const memo = createMemo(() => props.n); const nested = createMemo(() => memo())',
    'function Child({ value }: { value: number }) { return <p>{value}</p> }',
    `<Child value={${value}} />`)).toContain('value')
})
