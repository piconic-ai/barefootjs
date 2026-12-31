/**
 * The compiler never ships client JS that isn't plain JavaScript without
 * saying so (BF021): a warning when only a JSX transform can compile it, an
 * error when nothing can.
 */

import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

function diagnostics(body: string, adapter = new TestAdapter(), prelude = `'use client'`) {
  const source = `
    ${prelude}
    function Box({ children }: { children: (v: number) => unknown }) {
      return <div>{children(1)}</div>
    }
    export function Demo({ items, x }: { items: string[]; x?: string }) {
      return ${body}
    }
  `
  return compileJSX(source, 'Demo.tsx', { adapter }).errors.map(e => `${e.severity} ${e.code}`)
}

describe('client JS that keeps JSX is reported', () => {
  test.each([
    ['.map().length as a ternary test', `<div>{items.map(i => <li key={i}>{i}</li>).length ? 'y' : 'n'}</div>`],
    ['.map().length as an && test', `<div>{items.map(i => <li key={i}>{i}</li>).length && 'y'}</div>`],
    ['Array.from with a JSX mapper', `<ul>{Array.from(items, i => <li key={i}>{i}</li>)}</ul>`],
    ['JSX on the left of ??', `<div>{<li/> ?? x}</div>`],
    ['render-prop child of a component', `<Box>{(v) => <span>{v}</span>}</Box>`],
  ])('%s', (_name, body) => {
    expect(diagnostics(body)).toEqual(['warning BF021'])
  })

  test('a component without "use client" under an adapter that renders on the client', () => {
    const adapter = Object.assign(new TestAdapter(), { emitsTemplates: false })
    const body = `<div>{items.map(i => <li key={i}>{i}</li>).length ? 'y' : 'n'}</div>`
    expect(diagnostics(body, adapter, '')).toEqual(['warning BF021'])
  })

  test('a chained .map().map() ?? [] in such a component', () => {
    const adapter = Object.assign(new TestAdapter(), { emitsTemplates: false })
    const body = `<ul>{items.map(i => <li key={i}>{i}</li>).map(e => e) ?? []}</ul>`
    expect(diagnostics(body, adapter, '')).toEqual(['warning BF021'])
  })

  test('a sibling component in a multi-component file', () => {
    const body = `<div>{<li/> ?? x}</div>`
    const prelude = `'use client'
    export function Ok() { return <p>ok</p> }`
    expect(diagnostics(body, new TestAdapter(), prelude)).toEqual(['warning BF021'])
  })

  test('the message names the component and shows the offending line', () => {
    const result = compileJSX(
      `'use client'\nexport function Demo() { return <div>{<li/> ?? null}</div> }`,
      'Demo.tsx',
      { adapter: new TestAdapter() },
    )
    const error = result.errors.find(e => e.code === 'BF021')!
    expect(error.message).toContain('Demo')
    expect(error.message).toContain('<li/>')
    expect(error.message).toContain('only a JSX transform can compile')
    expect(error.suggestion?.message).toBeDefined()
  })

  test('client JS that does not parse even as JSX is an error', () => {
    // The branch-local `value` is also substituted inside 'string-value'.
    const result = compileJSX(
      `
      'use client'

      interface Props { mode: 'a' | 'b' | 'c' }

      export function MixedKinds(props: Props) {
        if (props.mode === 'a') {
          const value = 'string-value'
          function attachA(el: HTMLElement) {
            el.dataset.value = String(value)
          }
          return <div ref={attachA} data-value="string-value">A</div>
        }
        if (props.mode === 'b') {
          const value = 42
          function attachB(el: HTMLElement) {
            el.dataset.value = String(value)
          }
          return <div ref={attachB} data-value="42">B</div>
        }
        const value = true
        function attachC(el: HTMLElement) {
          el.dataset.value = String(value)
        }
        return <div ref={attachC} data-value="true">C</div>
      }
    `,
      'Demo.tsx',
      { adapter: new TestAdapter() },
    )
    expect(result.errors.map(e => `${e.severity} ${e.code}`)).toEqual(['error BF021'])
    expect(result.errors[0]!.message).toContain('is not valid JavaScript')
  })

  test.each([
    ['a plain loop', `<ul>{items.map(i => <li key={i}>{i}</li>)}</ul>`],
    ['comparisons and markup inside strings', `<div>{x && x.length < 2 ? '<b>' : \`</\${x}>\`}</div>`],
  ])('valid output stays clean: %s', (_name, body) => {
    expect(diagnostics(body)).toEqual([])
  })
})
