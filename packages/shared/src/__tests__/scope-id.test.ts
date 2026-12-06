import { describe, test, expect } from 'bun:test'
import { fnv1a32, mintScopeId, rowKeyText, rowPath, scopeId, scopeIdInput } from '../scope-id.ts'

describe('fnv1a32', () => {
  // Published FNV-1a 32-bit test values (http://www.isthe.com/chongo/tech/comp/fnv/).
  test.each([
    ['', 0x811c9dc5],
    ['a', 0xe40c292c],
    ['foobar', 0xbf9cf968],
  ])('%p', (text, expected) => {
    expect(fnv1a32(text)).toBe(expected)
  })

  test('hashes UTF-8 bytes, not UTF-16 code units', () => {
    // 'é' is C3 A9 in UTF-8.
    let h = 0x811c9dc5
    for (const b of [0xc3, 0xa9]) h = Math.imul(h ^ b, 0x01000193)
    expect(fnv1a32('é')).toBe(h >>> 0)
  })
})

describe('scopeId', () => {
  const pos = { kind: 'child', parent: 'Page_k3x9qa_s2', row: '' } as const

  test('is Name_ plus 6 base36 chars', () => {
    expect(scopeId('Toggle', pos)).toMatch(/^Toggle_[a-z0-9]{6}$/)
    expect(scopeId('Counter', { kind: 'root', namespace: '' })).toMatch(/^Counter_[a-z0-9]{6}$/)
  })

  test('is a function of position only', () => {
    expect(scopeId('Toggle', pos)).toBe(scopeId('Toggle', { ...pos, row: rowPath('') }))
    expect(scopeId('Toggle', { ...pos, row: rowPath('', 1) })).not.toBe(scopeId('Toggle', { ...pos, row: rowPath('', 2) }))
    expect(scopeId('Toggle', pos, 0)).not.toBe(scopeId('Toggle', pos, 1))
  })

  test('a root and a child never share an input', () => {
    expect(scopeIdInput('X', { kind: 'root', namespace: 'a' }, 0))
      .not.toBe(scopeIdInput('X', { kind: 'child', parent: 'a', row: '' }, 0))
  })

  test('row keys are length-prefixed, so their text cannot run together', () => {
    expect(rowPath('', 'ab', 'c')).not.toBe(rowPath('', 'a', 'bc'))
    expect(rowPath('', '1:a')).not.toBe(rowPath('', 1, 'a'))
    expect(rowPath('', '10')).toBe(rowPath('', 10))
    expect(rowPath('', 'é')).toBe('2:é')
  })

  test('appending to a received path equals encoding the whole list', () => {
    expect(rowPath(rowPath('', 'a'), 3)).toBe(rowPath('', 'a', 3))
  })

  test('refuses a non-finite row key', () => {
    expect(() => rowKeyText(Number.NaN)).toThrow(/finite/)
    expect(() => rowKeyText(Number.POSITIVE_INFINITY)).toThrow(/finite/)
  })
})

describe('mintScopeId', () => {
  test('the first instance at a position gets k = 0', () => {
    const pos = { kind: 'root', namespace: '' } as const
    expect(mintScopeId(new Set(), 'Counter', pos)).toBe(scopeId('Counter', pos, 0))
  })

  test('k advances only while the id is taken', () => {
    const pos = { kind: 'root', namespace: '' } as const
    const used = new Set<string>()
    expect([mintScopeId(used, 'Counter', pos), mintScopeId(used, 'Counter', pos)])
      .toEqual([scopeId('Counter', pos, 0), scopeId('Counter', pos, 1)])
    expect(used.size).toBe(2)
  })

  test('an id taken by another position is skipped', () => {
    const pos = { kind: 'root', namespace: '' } as const
    const used = new Set([scopeId('Counter', pos, 0)])
    expect(mintScopeId(used, 'Counter', pos)).toBe(scopeId('Counter', pos, 1))
  })
})
