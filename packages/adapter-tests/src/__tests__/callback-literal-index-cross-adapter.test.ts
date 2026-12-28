/**
 * A literal index (`w[0]`) in a callback reaches the runtime evaluators as an
 * index read. As a property read, a string or an array has only `length`, so
 * the server render was empty or failed on every runtime but go-template.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX, type TemplateAdapter } from '@barefootjs/jsx'
import { BladeAdapter } from '@barefootjs/blade/adapter'
import { ErbAdapter } from '@barefootjs/erb/adapter'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { MojoAdapter } from '@barefootjs/mojolicious/adapter'
import { PebbleAdapter } from '@barefootjs/pebble/adapter'
import { MinijinjaAdapter } from '@barefootjs/rust/adapter'
import { TwigAdapter } from '@barefootjs/twig/adapter'
import { XslateAdapter } from '@barefootjs/xslate/adapter'

const ADAPTERS: (() => TemplateAdapter)[] = [
  () => new BladeAdapter(), () => new ErbAdapter(), () => new GoTemplateAdapter(), () => new JinjaAdapter(),
  () => new MojoAdapter(), () => new PebbleAdapter(), () => new MinijinjaAdapter(), () => new TwigAdapter(),
  () => new XslateAdapter(),
]

const template = (expression: string, adapter: TemplateAdapter): string => {
  const source = `export function T(props: { name: string }) { return <p>{${expression}}</p> }`
  const { files, errors } = compileJSX(source, 'T.tsx', { adapter })
  expect(errors.filter(error => error.severity === 'error')).toEqual([])
  return files.find(file => file.type === 'markedTemplate')?.content ?? ''
}

describe('a literal index in a callback body', () => {
  for (const make of ADAPTERS) {
    test(`${make().name}: is serialized as an index read`, () => {
      for (const read of ['w[0]', "w['0']"]) {
        const out = template(`props.name.split(' ').map(w => ${read}).join('')`, make())
        expect(out).toContain('index-access')
      }
    })

    test(`${make().name}: a named key stays a property read`, () => {
      for (const read of ['w.length', "w['length']", "w['01']"]) {
        const out = template(`props.name.split(' ').map(w => ${read}).join('')`, make())
        expect(out).not.toContain('index-access')
      }
    })
  }
})
