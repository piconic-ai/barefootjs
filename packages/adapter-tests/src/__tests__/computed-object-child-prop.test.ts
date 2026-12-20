import { expect, test } from 'bun:test'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { compileJSX } from '@barefootjs/jsx'
import { harnessProgramFor } from '../harness-program'

function compile(initializer: string, markup = '<Show live={live} />', statements = '', declarations = '') {
  const source = `
    'use client'
    import { createMemo, createSignal } from '@barefootjs/client'
    function Show(props: { live: { n: number } }) {
      return <output title={props.live.n}>{props.live.n}</output>
    }
    function Forward(props: { live: { n: number } }) {
      return <Show live={props.live} />
    }
    export function Host() {
      const [count] = createSignal(2)
      const doubled = createMemo(() => count() * 2)
      const next = createMemo(() => doubled() + 1)
      ${declarations}
      const live = ${initializer}
      ${statements}
      return <div>${markup}</div>
    }
  `
  const filename = 'component.tsx'
  return compileJSX(source, filename, { adapter: new JinjaAdapter(), program: harnessProgramFor(source, filename) })
}

test.each([
  ['{ n: count() }', "{'n': count}"],
  ['{ n: next() }', "{'n': next}"],
  ['{ n: count(), nested: { n: count() } }', "{'n': count, 'nested': {'n': count}}"],
  ['{ n: count(), rows: [{ n: count() }] }', "{'n': count, 'rows': [{'n': count}]}"],
  ["{ n: count(), s: 'hi', empty: '', zero: 0, b: false }", "{'n': count, 's': 'hi', 'empty': '', 'zero': 0, 'b': false}"],
])('passes the value of %s to the child', (initializer, expected) => {
  const result = compile(initializer)
  expect(result.errors).toEqual([])
  expect(result.files.find(f => f.type === 'markedTemplate' && f.componentName === 'Host')?.content).toContain(`'live': ${expected}`)
})

test('keeps a row binding that shadows the object const', () => {
  const result = compile('{ n: count() }', '<Show live={live} />{rows.map(live => <Show key={live.n} live={live} />)}',
    'const rows = [{ n: 7 }]')
  expect(result.errors).toEqual([])
  const template = result.files.find(f => f.type === 'markedTemplate' && f.componentName === 'Host')?.content
  expect(template).toContain("'live': {'n': count}")
  expect(template).toContain("'live': live")
})

test.each([
  ['{ n: count(), inner }', 'const inner = { n: next() }', "'live': {'n': count, 'inner': {'n': next}}"],
  ['{ inner }', 'const inner = { n: count() }', "'live': {'inner': {'n': count}}"],
  ['[inner]', 'const inner = { n: count() }', "'live': [{'n': count}]"],
  ['{ n: get() }', 'const get = count', "'live': {'n': count}"],
  ['{ ...defaults, n: count() }', 'const defaults = { n: 7, zero: 0 }', "'zero': 0"],
  ['{ ...{ n: 7, zero: 0 }, n: count() }', '', "'zero': 0"],
])('materializes aggregate dependencies in %s', (initializer, declarations, expected) => {
  const result = compile(initializer, '<Show live={live} />', '', declarations)
  expect(result.errors).toEqual([])
  expect(result.files.find(f => f.type === 'markedTemplate' && f.componentName === 'Host')?.content).toContain(expected)
})

test.each([
  '{rows.map(count => <Show key={count} live={live} />)}',
  '{rows.map(count => <Forward key={count} live={live} />)}',
  '{rows.map(count => <output key={count} title={live.n} />)}',
  '{rows.map(count => live.n ? <output key={count} /> : null)}',
])('refuses to capture a shadowed aggregate dependency in %s', markup => {
  const result = compile('{ n: count() }', markup, 'const rows = [7]')
  expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
})

test('projects a spread member before lowering a rendered attribute', () => {
  const result = compile('{ ...defaults, n: count() }', '<output title={live.zero}>{live.n}</output>', '',
    'const defaults = { n: 7, zero: 0 }')
  expect(result.errors).toEqual([])
  const template = result.files.find(f => f.type === 'markedTemplate' && f.componentName === 'Host')?.content
  expect(template).toContain('title=')
})

test('projects an independent member when another member reads a shadowed getter', () => {
  const result = compile('{ n: count(), zero: 0 }', '{rows.map(count => <output key={count}>{live.zero}</output>)}',
    'const rows = [7]')
  expect(result.errors).toEqual([])
})

test('passes the object through a child to a grandchild that reads a member twice', () => {
  const result = compile('{ n: doubled() }', '<Forward live={live} />')
  expect(result.errors).toEqual([])
  const templates = result.files.filter(f => f.type === 'markedTemplate').map(f => f.content).join('\n')
  expect(templates).toContain("bf.render_child('forward', {'live': {'n': doubled}")
  expect(templates).toContain("bf.render_child('show', {'live': live")
  expect(templates.match(/live\['n'\]/g)?.length).toBeGreaterThanOrEqual(2)
})

test('keeps the shared refusal when a member calls an opaque local function', () => {
  const result = compile('{ n: read(), other: count() }', '<Show live={live} />',
    'function read() { const value = count(); return value }')
  expect(result.errors).toContainEqual(expect.objectContaining({
    code: 'BF101', message: expect.stringContaining("'read()', a call of a function a template cannot compute"),
  }))
})

test('reports BF101 when a reactive object contains an unsupported member', () => {
  const result = compile('{ n: count(), extra: new Date() }')
  expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
})

test('passes an object array to a child that reads its first member', () => {
  const source = `
    'use client'
    import { createSignal } from '@barefootjs/client'
    type Rows = { n: number }[]
    function Show(props: { rows: Rows }) {
      return <output>{props.rows[0].n}</output>
    }
    export function Host() {
      const [count] = createSignal(2)
      const rows = [{ n: count() }]
      return <div><Show rows={rows} /></div>
    }
  `
  const filename = 'component.tsx'
  const program = harnessProgramFor(source, filename)
  const jinja = compileJSX(source, filename, { adapter: new JinjaAdapter(), program })
  expect(jinja.errors).toEqual([])
  expect(jinja.files.find(f => f.type === 'markedTemplate' && f.componentName === 'Host')?.content)
    .toContain("'rows': [{'n': count}]")
  const go = compileJSX(source, filename, { adapter: new GoTemplateAdapter(), program })
  expect(go.errors).toEqual([])
  expect(go.files.some(f => f.content.includes('Rows: bf.EvalExpr('))).toBe(true)
})

test('refuses a child read of an object mutated by a body statement', () => {
  const result = compile('{ n: count() }', '<Show live={live} />', 'live.n = 7')
  expect(result.errors).toContainEqual(expect.objectContaining({
    code: 'BF101', message: expect.stringContaining("'live' is written by a statement"),
  }))
})
