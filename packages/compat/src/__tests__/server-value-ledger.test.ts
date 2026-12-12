import { expect, test } from 'bun:test'
import { runServerValueLedger } from '../server-value-ledger'

test('every server-read step settles or has a declared hole', async () => {
  const { results } = await runServerValueLedger(process.env.SERVER_VALUE_PREFIX, process.env.SERVER_VALUE_ADAPTER)
  const differences = results.flatMap(({ adapter, holes, includes }) => {
    const listed = adapter.serverValueHoles.filter(includes)
    const declared = new Set(listed)
    expect(listed).toEqual([...declared].sort())
    return [
      ...[...holes.keys()].filter(key => !declared.has(key)).map(key => `${adapter.id}: new hole ${key}`),
      ...[...declared].filter(key => !holes.has(key)).map(key => `${adapter.id}: stale hole ${key}`),
    ]
  })
  expect(differences.sort()).toEqual([])
}, 600_000)
