/**
 * `Object.keys(o).map((k, i) => …)` binds `k` as the key and no position: a
 * row that renders the position fails, and one that does not still renders.
 */
import { describe, expect, test } from 'bun:test'
import { MojoAdapter } from '../adapter/mojo-adapter'
import { renderMojoComponent } from '../test-render'

async function rows(row: string, type = 'any', params = '{ o }', props: Record<string, unknown> = {}): Promise<string[]> {
  const source = `'use client'
export function Rows(${params}: { o: ${type}; i?: string }) {
  return <ul>{Object.keys(o).map(${row})}</ul>
}`
  const html = await renderMojoComponent({ adapter: new MojoAdapter(), source, props: { o: { a: 'x', b: 'y' }, ...props } })
  return [...html.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map(m => m[1].replace(/<!--.*?-->/g, ''))
}

describe('a second param of an Object.keys row', () => {
  test.each([
    ['unread', '(k, _i) => <li key={k}>{k}</li>'],
    ['named _', '(k, _) => <li key={k}>{k}</li>'],
    ['read by a handler', '(k, i) => <li key={k} onClick={() => console.log(i)}>{k}</li>'],
    ['read by a handler through a local', '(k, i) => { const pos = i; return <li key={k} onClick={() => console.log(pos)}>{k}</li> }'],
    ['read by an inner loop that declares its own', "(k, i) => <li key={k}>{k}{['z'].map((z, i) => <b key={z}>{i}</b>)}</li>"],
  ])('%s renders the key', async (_name, row) => {
    const out = await rows(row)
    expect(out.map(r => r.replace(/<b.*<\/b>/s, '').trim())).toEqual(['a', 'b'])
  })

  test('a @client read renders the key', async () => {
    expect(await rows('(k, i) => <li key={k}>{k}{/* @client */ i}</li>')).toEqual(['a', 'b'])
  })

  test.each([
    ['rendered', '(k, i) => <li key={k}>{i}</li>'],
    ['rendered through a local', '(k, i) => { const pos = i; return <li key={k}>{pos}</li> }'],
  ])('%s fails the render', async (_name, row) => {
    await expect(rows(row)).rejects.toThrow('position')
  })

  test('an outer variable of the same name is not read instead', async () => {
    await expect(rows('(k, i) => <li key={k}>{i}</li>', 'any', '{ o, i }', { i: 'outer' })).rejects.toThrow('position')
  })
})
