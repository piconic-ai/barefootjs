import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../compiler.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'
import { ErrorCodes } from '../errors.ts'

function codes(source: string): string[] {
  return compileJSX(source, 'c.tsx', { adapter: new TestAdapter() }).errors.map(e => e.code)
}

const refused: Record<string, string> = {
  'lone if': `export function C(p: { a: boolean }) { if (p.a) return <p/> }`,
  'nested if only': `export function C(p: { a: boolean }) { if (p.a) { if (p.a) return <p/> } }`,
  'switch': `export function C(p: { a: string }) { switch (p.a) { case 'x': return <p/>; default: return <i/> } }`,
  'arrow switch': `export const C = (p: { a: string }) => { switch (p.a) { default: return <p/> } }`,
  'try': `export function C() { try { return <p/> } catch { return null } }`,
  'block': `export function C() { { return <p/> } }`,
  'loop': `export function C(p: { a: string[] }) { for (const x of p.a) return <p/>; return null }`,
  'ternary after if': `export function C(p: { a: boolean }) { if (p.a) return p.a ? <p/> : <i/>; return null }`,
  'logical after if': `export function C(p: { a: boolean }) { if (p.a) return p.a && <p/>; return 'x' }`,
  'array': `export function C() { return [<p/>] }`,
  'comma': `export function C() { return (0, <p/>) }`,
  'export list': `function C(p: { a: boolean }) { if (p.a) return <p/> }\nexport { C }`,
  'export default': `function C(p: { a: boolean }) { if (p.a) return <p/> }\nexport default C`,
  'sibling': `export function C(p: { a: boolean }) { if (p.a) return <p/> }\nexport function D() { return <p/> }`,
}

const silent: Record<string, string> = {
  'if then return null': `export function C(p: { a: boolean }) { if (p.a) return <p/>; return null }`,
  'ternary': `export function C(p: { a: boolean }) { return p.a ? <p/> : <i/> }`,
  'not exported': `function C(p: { a: boolean }) { if (p.a) return <p/> }`,
  'hook': `export function useC(p: { a: boolean }) { if (p.a) return <p/> }`,
  'no JSX': `export function C() { return 'x' }`,
  'JSX in an object': `export function Icons() { return { a: <i/> } }`,
  'JSX in a call argument': `export function Show() { return toast(<p/>) }`,
  'JSX only in a nested function': `export function Make() { return () => <p/> }`,
  'positional parameter': `export function Cell(n: number) { if (n) return <p/> }`,
  'helper the file calls': `export function F(p: { a: boolean }) { if (p.a) return <p/> }\nexport function A() { return <div>{F({ a: true })}</div> }`,
  'empty file': ``,
}

describe('exported component that yields no template', () => {
  for (const [name, source] of Object.entries(refused)) {
    test(`${name} is reported in a 'use client' file`, () => {
      expect(codes(`'use client'\n${source}`)).toEqual([ErrorCodes.UNSUPPORTED_JSX_PATTERN])
    })
    test(`${name} is not reported without the directive`, () => {
      expect(codes(source)).toEqual([])
    })
  }
  for (const [name, source] of Object.entries(silent)) {
    test(`${name} is not reported`, () => {
      expect(codes(`'use client'\n${source}`)).toEqual([])
    })
  }

  test('a hand-written server component is not reported', () => {
    expect(codes(`
      import { useRequestContext } from 'hono/jsx-renderer'
      export function Scripts() {
        try {
          const c = useRequestContext()
          return <>{c.get('scripts')}</>
        } catch {
          return null
        }
      }
    `)).toEqual([])
  })
})
