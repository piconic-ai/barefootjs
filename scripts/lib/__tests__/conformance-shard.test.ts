/**
 * Pins that a sharded conformance run drops nothing: the shards partition the
 * items, and each sharded workflow runs every shard it divides by.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseConformanceShard, takeShard } from '../../../packages/adapter-tests/src/conformance-shard'

describe('conformance shard', () => {
  test('shards 1..n cover every item exactly once', () => {
    const items = Array.from({ length: 11 }, (_, i) => i)
    for (const total of [1, 2, 3, 4]) {
      const taken = Array.from({ length: total }, (_, i) => takeShard(items, { index: i + 1, total })).flat()
      expect(taken.sort((a, b) => a - b)).toEqual(items)
    }
  })

  test('unset means everything, a malformed value throws', () => {
    expect(parseConformanceShard(undefined)).toEqual({ index: 1, total: 1 })
    expect(parseConformanceShard('2/2')).toEqual({ index: 2, total: 2 })
    for (const bad of ['0/2', '3/2', '1', '1/0', '/2']) {
      expect(() => parseConformanceShard(bad)).toThrow('BF_CONFORMANCE_SHARD')
    }
  })

  for (const file of ['ci-go-template.yml', 'ci-pebble.yml']) {
    test(`${file} runs every shard`, () => {
      const workflow = Bun.YAML.parse(
        readFileSync(join(import.meta.dir, '../../../.github/workflows', file), 'utf8'),
      ) as any
      const job = workflow.jobs.test
      const total = Number(job.env.BF_CONFORMANCE_SHARD.match(/^\$\{\{ matrix\.shard \}\}\/(\d+)$/)?.[1])
      const expected = Array.from({ length: total }, (_, i) => i + 1)
      const matrix = job.strategy.matrix
      // One group per Go version (Pebble has a single group).
      const cells: { label?: string; shard: number }[] =
        matrix.include ?? matrix.shard.map((shard: number) => ({ shard }))
      for (const label of new Set(cells.map(c => c.label))) {
        expect(cells.filter(c => c.label === label).map(c => c.shard)).toEqual(expected)
      }
    })
  }
})
