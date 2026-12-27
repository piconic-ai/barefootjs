/**
 * Plain-element rows over `Object.entries/keys/values(o)` range over a Go map,
 * which orders keys as strings. Rows must come as JS orders them: array-index
 * keys first, by number.
 */
import { describe, expect, test } from 'bun:test'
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

  test('an empty object renders no rows', async () => {
    expect(await rows('Object.keys(o).map(k => <li key={k}>{k}</li>)', {})).toEqual([])
  })
})
