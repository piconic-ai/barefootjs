import { expect, test } from 'bun:test'
import { harnessProgramFor } from '../../../adapter-tests/src/harness-program'
import { serverValueCorpus } from '../../../adapter-tests/src/server-value-corpus'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { evaluateSeeds, holdsUnresolved } from '../ssr-defaults'
import type { ComponentIR } from '../types'

test('every complete strict signal or memo equals its lenient corpus seed', async () => {
  let checked = 0
  for await (const source of serverValueCorpus()) {
    const program = harnessProgramFor(source.text, source.filename)
    const result = compileJSX(source.text, source.filename, { adapter: new TestAdapter(), program, outputIR: true })
    for (const file of result.files.filter(f => f.type === 'ir')) {
      const { metadata }: ComponentIR = JSON.parse(file.content)
      const strict = evaluateSeeds(metadata, { strict: true })
      const lenient = evaluateSeeds(metadata)
      for (const group of ['signals', 'memos'] as const) {
        for (const [name, value] of strict[group]) {
          if (holdsUnresolved(value)) continue
          expect(lenient[group].get(name), source.path + '#' + metadata.componentName + '.' + name).toEqual(value)
          checked++
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(0)
}, 600_000)
