/**
 * Plain-element rows over `Object.entries/keys/values(o)` range over a Go map,
 * which orders keys as strings. Rows must come as JS orders them: array-index
 * keys first, by number.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

async function rows(body: string, o: Record<string, unknown>, type = 'Record<string, string>'): Promise<string[]> {
  const source = `export function Rows({ o }: { o: ${type} }) {
  return <ul>{${body}}</ul>
}`
  const html = await renderGoTemplateComponent({ adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props: { o } })
  return [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(m => m[1].replace(/<!--.*?-->/g, ''))
}

describe('element rows over an object, in JS key order', () => {
  test.each([
    ['entries', 'Object.entries(o).map(([k, v]) => <li key={k}>{k}={v}</li>)', ['2=y', '10=x', '-1=', 'a=z']],
    ['an entries pair', 'Object.entries(o).map(pair => <li key={pair[0]}>{pair[0]}={pair[1]}</li>)', ['2=y', '10=x', '-1=', 'a=z']],
    ['keys', 'Object.keys(o).map(k => <li key={k}>{k}</li>)', ['2', '10', '-1', 'a']],
    ['values', 'Object.values(o).map(v => <li key={v}>{v}</li>)', ['y', 'x', '', 'z']],
    ['keys with an unread second param', 'Object.keys(o).map((k, _i) => <li key={k}>{k}</li>)', ['2', '10', '-1', 'a']],
    ['keys with a position local nothing renders', 'Object.keys(o).map((k, i) => { const pos = i; return <li key={k}>{k}</li> })', ['2', '10', '-1', 'a']],
  ])('%s', async (_name, body, want) => {
    // The non-index keys are given in the order both sides read them.
    expect(await rows(body, { '10': 'x', '2': 'y', '-1': '', a: 'z' })).toEqual(want)
  })

  test('number values', async () => {
    const body = 'Object.entries(o).map(([k, v]) => <li key={k}>{k}={v}</li>)'
    expect(await rows(body, { '10': 0, '2': 1 }, 'Record<string, number>')).toEqual(['2=1', '10=0'])
  })

  test('a computed source is passed as one argument', async () => {
    const source = `export function Rows({ o, name }: { o: Record<string, Record<string, string>>; name: string }) {
  return <ul>{Object.entries(o[name]).map(([k, v]) => <li key={k}>{k}={v}</li>)}</ul>
}`
    const props = { o: { g: { '10': 'x', '2': 'y' } }, name: 'g' }
    const html = await renderGoTemplateComponent({ adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props })
    expect([...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(m => m[1].replace(/<!--.*?-->/g, ''))).toEqual(['2=y', '10=x'])
  })

  test('a rendered position read through a local is refused', () => {
    const body = 'Object.keys(o).map((k, i) => { const pos = i; return <li key={k}>{pos}</li> })'
    const source = `export function Rows({ o }: { o: Record<string, string> }) { return <ul>{${body}}</ul> }`
    const { errors } = compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() })
    expect(errors.map(e => e.code)).toContain('BF101')
    expect(errors.find(e => e.code === 'BF101')?.suggestion?.message).toContain('@client')
  })

  test('an empty object renders no rows', async () => {
    expect(await rows('Object.keys(o).map(k => <li key={k}>{k}</li>)', {})).toEqual([])
  })
})

// A fixed-shape object is a generated struct. The wanted rows are what the
// Hono reference renders for the same source and props.
describe('element rows over a fixed-shape object', () => {
  const o = { b: 'x', '10': 't', a: '', '2': 'y' }
  const shape = '{ b: string; "10": string; a: string; "2": string }'
  test.each([
    ['entries', 'Object.entries(o).map(([k, v]) => <li key={k}>{k}={v}</li>)', ['2=y', '10=t', 'b=x', 'a=']],
    ['an entries pair', 'Object.entries(o).map(pair => <li key={pair[0]}>{pair[1]}</li>)', ['y', 't', 'x', '']],
    ['keys', 'Object.keys(o).map(k => <li key={k}>{k}</li>)', ['2', '10', 'b', 'a']],
    ['values', 'Object.values(o).map(v => <li key={v}>{v}</li>)', ['y', 't', 'x', '']],
    ['keys with an unread second param', 'Object.keys(o).map((k, _i) => <li key={k}>{k}</li>)', ['2', '10', 'b', 'a']],
  ])('%s', async (_name, body, want) => {
    expect(await rows(body, o, shape)).toEqual(want)
  })

  const entries = 'Object.entries(o).map(([k, v]) => <li key={k}>{k}={v}</li>)'

  test.each([
    ['omitted optional fields', '{ a?: string; b?: number; c?: boolean; d: string }', { b: 0, d: 'd' }, ['b=0', 'd=d']],
    ['nullable fields', '{ a: string | null; b: number | null }', { a: null, b: 2 }, ['a=', 'b=2']],
    ['number and boolean fields', '{ n: number; z: number; t: boolean }', { n: 1.5, z: 0, t: true }, ['n=1.5', 'z=0', 't=']],
    ['an omitted nested object', '{ a?: { x: string }; b: string }', { b: 'b' }, ['b=b']],
  ])('%s', async (_name, type, props, want) => {
    expect(await rows(entries, props, type)).toEqual(want)
  })

  test('a nested object, by interface name', async () => {
    const source = `interface O { a: string }
export function Rows({ p }: { p: { o?: O } }) {
  return <ul>{Object.entries(p.o).map(([k, v]) => <li key={k}>{k}={v}</li>)}</ul>
}`
    const html = await renderGoTemplateComponent({ adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props: { p: { o: { a: '1' } } } })
    expect([...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(m => m[1].replace(/<!--.*?-->/g, ''))).toEqual(['a=1'])
  })
})

// A struct that cannot write the authored keys must not render others.
describe('element rows over a struct whose JSON keys differ from the authored ones', () => {
  const body = 'Object.keys(o).map(k => <li key={k}>{k}</li>)'
  const range = (source: string) =>
    compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() }).files.find(f => f.type === 'markedTemplate')!.content
  const source = (type: string, decl = '') => `${decl}export function Rows({ o }: { o: ${type} }) {
  return <ul>{${body}}</ul>
}`

  test.each([
    ['a capitalised key', '{ Upper: string }', { Upper: '1' }],
    ['the key "-"', '{ "-": string }', { '-': '1' }],
    ['a key with a comma', '{ "a,b": string }', { 'a,b': '1' }],
    ['an optional member without omitempty', '{ a?: Date; b: string }', { b: '1' }],
  ])('%s fails at render, with no diagnostic', async (_name, type, o) => {
    expect(range(source(type))).toContain('(bf_js_order .O)')
    await expect(rows(body, o, type)).rejects.toThrow("range can't iterate over")
  })

  test('a nested struct is checked by its own keys', () => {
    const decl = 'interface O { A: string }\n'
    const template = range(`${decl}export function Rows({ p }: { p: { o: O } }) {
  return <ul>{Object.keys(p.o).map(k => <li key={k}>{k}</li>)}</ul>
}`)
    expect(template).toContain('(bf_js_order .P.O)')
  })

  // A second param binds the key, not the position: a struct must not render
  // where the row reads it.
  test.each([
    'Object.keys(o).map((k, i) => { const pos = i; return <li key={k}>{k}</li> })',
    'Object.values(o).map((v, i) => { const pos = i; return <li key={v}>{v}</li> })',
  ])('a row that reads the position still fails at render: %s', async body => {
    await expect(rows(body, { a: 'one' }, '{ a: string }')).rejects.toThrow("range can't iterate over")
  })

  test('a signal-held struct with capitalised keys fails at render', async () => {
    const signal = `"use client"
import { createSignal } from '@barefootjs/client'
type O = { Upper: string }
export function Rows({ init }: { init: O }) {
  const [o] = createSignal<O>(init)
  return <ul>{Object.keys(o()).map(k => <li key={k}>{k}</li>)}</ul>
}`
    expect(range(signal)).toContain('(bf_js_order .O)')
    const run = renderGoTemplateComponent({ adapter: new GoTemplateAdapter(), source: signal, componentName: 'Rows', props: { init: { Upper: '1' } } })
    await expect(run).rejects.toThrow("range can't iterate over")
  })

  test.each([
    ['a struct that writes its keys', '{ a?: string; b: { C: string } }', 'bf_struct_order'],
    ['a Record', 'Record<string, string>', 'bf_js_order'],
  ])('%s is ordered by %s', (_name, type, helper) => {
    expect(range(source(type))).toContain(`(${helper} .O)`)
  })
})
