/**
 * `child_text`: the text of a JSX child whose value is or may be an array
 * (spec/js-primitive-semantics.md, "ToString and boolean values"). JSX prints
 * an array's items one after another, nested arrays flattened, and prints
 * nothing for `null`, `undefined`, a boolean or an object among them; any
 * other value prints as a child on its own. The reference is the JSX runtime
 * the Hono adapter renders with. It escapes, and a template's own sink
 * escapes after the helper, so no case holds a character HTML escapes.
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { type PrimitiveCase, type PrimitiveOp, unaryDomain } from './types'

const hono = createRequire(fileURLToPath(import.meta.resolve('@barefootjs/hono/adapter')))('hono/jsx') as {
  Fragment(props: { children: unknown }): { toString(): string }
}

const c = (v: unknown, note: string): PrimitiveCase => ({ fn: 'child_text', args: [v], domain: unaryDomain(v), note })

export const child_text: PrimitiveOp = {
  fn: 'child_text',
  step: 5,
  reference: (v: unknown) => hono.Fragment({ children: v }).toString(),
  cases: [
    c(['a', 'b'], 'items print with no separator'),
    c([], 'an empty array prints nothing'),
    c(['', ''], 'empty strings print nothing'),
    c(['a,b', 'c'], 'a comma inside an item stays'),
    c(['a', null, 'b', undefined, 'c'], 'null and undefined items print nothing'),
    c([true, 'a', false], 'boolean items print nothing'),
    c([0, 1.5, -0, 1e21, 1e-7, Number.NaN], 'number items print with Number::toString'),
    c(['a', ['b', ['c', []]], 'd'], 'nested arrays flatten'),
    c([['a', [null, true]]], 'nested nil and boolean items print nothing'),
    c([{ a: 1 }, 'b'], 'an object item prints nothing'),
    c('a,b', 'a string is itself'),
    c('', 'the empty string is itself'),
    c(42, 'an integer'),
    c(1e21, 'a number prints with Number::toString'),
    c(true, 'true prints nothing'),
    c(false, 'false prints nothing'),
    c(null, 'null prints nothing'),
    c(undefined, 'undefined prints nothing'),
  ],
}
