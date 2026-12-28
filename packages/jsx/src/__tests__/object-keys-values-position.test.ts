/**
 * Which `Object.keys/values(x).map((row, i) => …)` shapes keep the authored
 * call, so `i` is the row position, and which stay an object iteration.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'

function template(type: string, map: string): string {
  const result = compileJSX(`
    'use client'
    export function List({ o }: { o: ${type} }) {
      return <ul>{${map}}</ul>
    }
  `, 'List.tsx', { adapter: new HonoAdapter() })
  expect(result.errors).toEqual([])
  return result.files.find(f => f.type === 'markedTemplate')!.content
}

describe('position param over Object.keys / values', () => {
  for (const method of ['keys', 'values']) {
    test(`${method} of a record keeps i`, () => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => <li key={x}>{i}</li>)`)
      expect(out).toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['a child', '<li key={x}>{pos}</li>'],
      ['an attribute', '<li key={x} title={String(pos)}>{x}</li>'],
      ['a second local', '<li key={x}>{next}</li>'],
    ])(`${method} keeps i read through a local by %s`, (_name, row) => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const pos = i; const next = pos + 1; return ${row} })`)
      expect(out).toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['a handler', '<li key={x} onClick={() => console.log(pos)}>{x}</li>'],
      ['a @client child', '<li key={x}>{/* @client */ pos}</li>'],
      ['nothing', '<li key={x}>{x}</li>'],
      ['a shadowing parameter', '<li key={x}>{[x].map(pos => pos)}</li>'],
    ])(`${method} with a local of i read by %s is stripped as before`, (_name, row) => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const pos = i; return ${row} })`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })

    test(`${method} with a local declaring its own i is stripped as before`, () => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => { const label = [x].map(y => { const i = y; return i }); return <li key={x}>{label}</li> })`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })

    test.each([
      ['an array', 'string[]', '<li key={x}>{i}</li>'],
      ['any', 'any', '<li key={x}>{i}</li>'],
      ['a handler-only read', 'Record<string, string>', '<li key={x} onClick={() => console.log(i)}>{x}</li>'],
      ['a conditional handler', 'Record<string, string>', '<li key={x} onClick={x ? () => console.log(i) : undefined}>{x}</li>'],
      ['a call-built handler', 'Record<string, string>', '<li key={x} onClick={String(i) ? undefined : undefined}>{x}</li>'],
      ['a block-body handler const', 'Record<string, string>', '<li key={x} onClick={() => { const n = i; console.log(n) }}>{x}</li>'],
      ['a @client child', 'Record<string, string>', '<li key={x}>{/* @client */ i}</li>'],
      ['a @client attribute', 'Record<string, string>', '<li key={x} title={/* @client */ String(i)}>{x}</li>'],
      ['a component row', 'Record<string, string>', '<Row key={x}>{i}</Row>'],
      ['a component prop', 'Record<string, string>', '<li key={x}><Row at={i} /></li>'],
    ])(`${method} with %s is stripped as before`, (_name, type, row) => {
      const out = template(type, `Object.${method}(o).map((x, i) => ${row})`)
      expect(out).not.toContain(`Object.${method}(o).map((x, i)`)
    })

    // Stripped, `i` was the entry's key or unbound: a source that is not a
    // bare path, a source that is a record only past `undefined` or `?? {}`,
    // and a test of `i` that picks the row's element.
    test.each([
      ['an optional source', 'Record<string, string> | undefined', 'o'],
      ['a `?? {}` fallback', 'Record<string, string> | undefined', 'o ?? {}'],
      ['a non-null assertion', 'Record<string, string> | undefined', 'o!'],
      ['parentheses', 'Record<string, string>', '(o)'],
      ['a call', '() => Record<string, string>', 'o()'],
    ])(`${method} keeps i over %s`, (_name, type, source) => {
      const out = template(type, `Object.${method}(${source}).map((x, i) => <li key={x}>{i}</li>)`)
      expect(out).toContain('.map((x, i)')
      expect(out).toContain(`Object.${method}(`)
    })

    test.each([
      ['a ternary', 'i === 0 ? <li key={x}>first</li> : <li key={x}>{x}</li>'],
      ['`&&`', 'i > 0 && <li key={x}>{x}</li>'],
      ['an `if`', '{ if (i % 2) { return <li key={x}>odd</li> } return <li key={x}>even</li> }'],
      ['an `if` on a local', '{ const odd = i % 2; if (odd) { return <li key={x}>odd</li> } return <li key={x}>even</li> }'],
    ])(`${method} keeps i tested by %s`, (_name, body) => {
      const out = template('Record<string, string>', `Object.${method}(o).map((x, i) => ${body})`)
      expect(out).toContain(`Object.${method}(o).map((x, i)`)
    })

    // A kept call is not read by the Go adapter's component rows, which would
    // render none, so component rows stay as they were.
    test.each([
      ['a component picked by i', 'o', 'i ? <Row key={x} /> : <Row key={x} />'],
      ['a component row over a non-path source', 'o!', '<Row key={x}><b>{i}</b></Row>'],
    ])(`${method} with %s is stripped as before`, (_name, source, row) => {
      const out = template('Record<string, string>', `Object.${method}(${source}).map((x, i) => ${row})`)
      expect(out).not.toContain('.map((x, i)')
    })

    // Go renders these right while stripped, or may: an array passes for the
    // type, the read is not evaluated on every row, or a row is a component.
    test.each([
      ['an `as` cast', 'unknown', 'o as Record<string, string>', '<li key={x}>{i}</li>'],
      ['a cast under `!`', 'unknown', '(o as Record<string, string>)!', '<li key={x}>{i}</li>'],
      ['a `satisfies`', 'Record<string, string>', 'o satisfies object', '<li key={x}>{i}</li>'],
      ['a call with an argument', '(n: number) => Record<string, string>', 'o(1)', '<li key={x}>{i}</li>'],
      ['a `Record<number, _>` past `!`', 'Record<number, string> | undefined', 'o!', '<li key={x}>{i}</li>'],
      ['a `Record<`${number}`, _>` past `!`', 'Record<`${number}`, string> | undefined', 'o!', '<li key={x}>{i}</li>'],
      ['a numeric index signature with `?? {}`', '{ [k: number]: string } | undefined', 'o ?? {}', '<li key={x}>{i}</li>'],
      ['a `Record<number, _>` tested', 'Record<number, string>', 'o', 'i === 0 ? <li key={x}>a</li> : <li key={x}>b</li>'],
      ['numeric property names tested', 'Record<0 | 1, string>', 'o', 'i === 0 ? <li key={x}>a</li> : <li key={x}>b</li>'],
      ['an index of any', 'Record<string, any>', 'o!', '<li key={x}>{i}</li>'],
      ['the else of a ternary', 'Record<string, string>', 'o!', '<li key={x}>{x ? x : i}</li>'],
      ['the then of a ternary', 'Record<string, string>', 'o!', "<li key={x}>{x === 'zz' ? i : x}</li>"],
      ['the right of `&&` in a test', 'Record<string, string>', 'o!', "x === 'zz' && i > 0 ? <li key={x}>a</li> : <li key={x}>b</li>"],
      ['the right of `&&` in a test on a path', 'Record<string, string>', 'o', "x === 'zz' && i > 0 ? <li key={x}>a</li> : <li key={x}>b</li>"],
      ['a return after another', 'Record<string, string>', 'o!', '{ if (x) { return <li key={x}>a</li> } return <li key={x}>{i}</li> }'],
      ['a local read in one branch', 'Record<string, string>', 'o!', '{ const p = x ? x : i; return <li key={x}>{p}</li> }'],
      ['an optional call', 'Record<string, string>', 'o!', '<li key={x}>{x.at?.(i)}</li>'],
      ['a component row beside a tested element', 'Record<string, string>', 'o', "x === 'a' ? <Row key={x} /> : i > 99 ? <li key={x} /> : <li key={x} />"],
      ['a component row beside a test of i', 'Record<string, string>', 'o!', "i > 99 ? <Row key={x} /> : <li key={x} />"],
    ])(`${method} with %s is not newly kept`, (_name, type, source, body) => {
      const out = template(type, `Object.${method}(${source}).map((x, i) => ${body})`)
      expect(out).not.toContain('.map((x, i)')
    })
  }
})

describe('position param over Object.entries, newly covered sources', () => {
  test('a position every row renders keeps the call', () => {
    const out = template('Record<string, string>', 'Object.entries(o!).map(([k, v], i) => <li key={k}>{i}</li>)')
    expect(out).toContain('.map(([k, v], i)')
  })

  test.each([
    ['the else of a ternary', 'o!', '<li key={k}>{v ? v : i}</li>'],
    ['the then of a ternary', 'o!', "<li key={k}>{v === 'zz' ? i : v}</li>"],
    ['the right of `&&` in a test', 'o!', "k === 'zz' && i > 0 ? <li key={k}>a</li> : <li key={k}>b</li>"],
    ['an `as` cast', 'o as Record<string, string>', '<li key={k}>{i}</li>'],
    ['a component row', 'o!', "k === 'a' ? <Row key={k} /> : i > 99 ? <li key={k} /> : <li key={k} />"],
  ])('with %s is not newly kept', (_name, source, body) => {
    const out = template('Record<string, string>', `Object.entries(${source}).map(([k, v], i) => ${body})`)
    expect(out).not.toContain('.map(([k, v], i)')
  })
})
