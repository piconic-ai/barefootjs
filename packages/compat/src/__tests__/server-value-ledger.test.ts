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

async function bladeHoles(text: string) {
  const filename = 'example.tsx'
  const { results } = await runServerValueLedger('', 'blade', [{ text, filename, path: filename }])
  return [...results[0]!.holes.keys()]
}

test('a dropped upstream prop default is a hole through one or two defaults', async () => {
  for (const [tail, rendered] of [['', 'b'], [', c = b + 1', 'c']]) {
    expect(await bladeHoles(`export function C({ n, a = n.localeCompare('x'), b = a + 1${tail} }) {
      return <p>{${rendered}}</p>
    }`)).toEqual(['example.tsx#C.prop:a'])
  }
})

test('a module helper reading a module const leaves a same-named component memo unread', async () => {
  expect(await bladeHoles(`'use client'
    import { createMemo } from '@barefootjs/client'
    const n = 1
    function value() { return n }
    export function C({ text }: { text: string }) {
      const n = createMemo(() => text.localeCompare('x'))
      return <p>{value()}</p>
    }`)).toEqual([])
})

test('closed module record seeds and earlier memo dependencies settle on the template adapters', async () => {
  const filename = 'module-seeds.tsx'
  const text = `'use client'
    import { createMemo, createSignal } from '@barefootjs/client'
    const labels = { a: 'first', b: 'second' }
    export function C(props: { key: 'a' | 'b' }) {
      const label = createMemo(() => labels[props.key])
      const [copy] = createSignal(label())
      return <p>{copy()}</p>
    }`
  const { results } = await runServerValueLedger('', undefined, [{ filename, text, path: filename }])
  for (const { adapter, holes } of results) {
    expect([adapter.id, [...holes.keys()].sort()]).toEqual([adapter.id, adapter.id === 'go-template'
      ? [filename + '#C.memo:label', filename + '#C.signal:copy'] : []])
  }
})

test('a newly considered nested filter keeps its stash hole on Xslate', async () => {
  const filename = 'nested-filter.tsx'
  const text = `'use client'
    import { createMemo } from '@barefootjs/client'
    const choices = ['a', 'b']
    export function C(props: { taken: { id: string }[] }) {
      const available = createMemo(() => choices.filter(id => !props.taken.some(row => row.id === id)))
      return <p>{available().length}</p>
    }`
  const { results } = await runServerValueLedger('', 'xslate', [{ filename, text, path: filename }])
  expect([...results[0]!.holes]).toEqual([[filename + '#C.memo:available', 'derived']])
})
