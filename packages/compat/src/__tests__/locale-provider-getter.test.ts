/**
 * A zero-arg getter in a context provider's object value is lowered as its
 * body, but the server never calls it. The `toLocale*` refusal stays off there
 * (`lowerProviderMember`): these components rendered correctly before the
 * refusal existed, and their output is pinned to what it was then.
 */
import { describe, test, expect } from 'bun:test'
import type { TemplateAdapter } from '@barefootjs/jsx'
import { BladeAdapter } from '@barefootjs/blade'
import { ErbAdapter } from '@barefootjs/erb'
import { GoTemplateAdapter } from '@barefootjs/go-template'
import { JinjaAdapter } from '@barefootjs/jinja'
import { MojoAdapter } from '@barefootjs/mojolicious'
import { PebbleAdapter } from '@barefootjs/pebble'
import { MinijinjaAdapter } from '@barefootjs/rust'
import { TwigAdapter } from '@barefootjs/twig'
import { XslateAdapter } from '@barefootjs/xslate'
import { compileForCompat } from '../engine'
import { compileJSX } from '@barefootjs/jsx'
import { harnessProgramFor } from '../../../adapter-tests/src/harness-program'

const sourceFor = (getter: string) => `
'use client'
import { createSignal, createContext } from '@barefootjs/client'
const Ctx = createContext<any>(null)
export function C({ price }: { price: number }) {
  const [count] = createSignal(1)
  return <Ctx.Provider value={{ f: () => ${getter} }}><i>x</i></Ctx.Provider>
}
`

const SHAPES = { prop: 'price', signal: 'count' } as const
const getterOf = { prop: 'price.toLocaleString()', signal: 'count().toLocaleString()' } as const

// The provider call each adapter emitted for the getter, `v` being the receiver.
const ADAPTERS: Array<[string, new () => TemplateAdapter, ((v: string) => string) | null]> = [
  // Go hands the value to the child through its props, not the template.
  ['go-template', GoTemplateAdapter, null],
  ['erb', ErbAdapter, v => `bf.provide_context('Ctx', { f: bf.get(v[:${v}], :toLocaleString) })`],
  ['jinja', JinjaAdapter, v => `bf.provide_context('Ctx', {'f': ${v}['toLocaleString']})`],
  ['mojolicious', MojoAdapter, v => `bf->provide_context('Ctx', { 'f' => bf->get($${v}, 'toLocaleString') });`],
  ['pebble', PebbleAdapter, v => `bf.provide_context('Ctx', {'f': bf.get(${v}, 'toLocaleString')})`],
  ['rust', MinijinjaAdapter, v => `bf.provide_context('Ctx', {'f': ${v}.toLocaleString})`],
  ['twig', TwigAdapter, v => `bf.provide_context('Ctx', {'f': bf.index(${v}, 'toLocaleString')})`],
  ['xslate', XslateAdapter, v => `$bf.provide_context('Ctx', { 'f' => $bf.get($${v}, 'toLocaleString') })`],
  ['blade', BladeAdapter, v => `$bf->provide_context('Ctx', ['f' => $bf->index($${v}, 'toLocaleString')])`],
]

describe('a toLocaleString() call in a context provider getter', () => {
  for (const shape of ['prop', 'signal'] as const) {
    for (const [name, Adapter, providerCall] of ADAPTERS) {
      test(`${shape}: ${name} reports nothing and emits the same template`, () => {
        const source = sourceFor(getterOf[shape])
        const errors = compileForCompat(source, 'C.tsx', new Adapter(), 'build', undefined, harnessProgramFor)
        expect(errors.filter(e => e.severity === 'error')).toEqual([])
        if (!providerCall) return
        const result = compileJSX(source, 'C.tsx', { adapter: new Adapter() })
        const template = result.files.find(f => f.type === 'markedTemplate')?.content
        expect(template).toContain(providerCall(SHAPES[shape]))
      })
    }
  }

  test('the refusal is back on after the getter', () => {
    const source = sourceFor('price.toLocaleString()').replace('<i>x</i>', '<i>{price.toLocaleString()}</i>')
    const errors = compileForCompat(source, 'C.tsx', new ErbAdapter(), 'build', undefined, harnessProgramFor)
    expect(errors.filter(e => e.severity === 'error').map(e => e.code)).toEqual(['BF101'])
  })
})
