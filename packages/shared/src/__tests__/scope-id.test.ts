import { describe, test, expect } from 'bun:test'
import {
  DOCUMENT_UNIT,
  asyncTag,
  browserScopeId,
  escapeUnitName,
  fnv1a32,
  mintScopeId,
  rowKeyText,
  rowPath,
  scopeId,
  scopeIdInput,
  unitTag,
} from '../scope-id.ts'
import type { ScopePosition, ScopeUnit } from '../scope-id.ts'
import { isSlotDerivedScopeId } from '../markers.ts'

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

const main: ScopeUnit = { kind: 'region', id: 'main' }
const child = (unit: ScopeUnit, row = ''): ScopePosition => ({ kind: 'child', unit, parent: 'Page_k3x9qa_s2', row })
const root = (unit: ScopeUnit, path = ''): ScopePosition => ({ kind: 'root', unit, path })

describe('unit tags', () => {
  test('the document has no tag; each other kind has its sigil', () => {
    expect(unitTag(DOCUMENT_UNIT)).toBe('')
    expect(unitTag(main)).toBe('.main')
    expect(unitTag({ kind: 'permanent', key: 'player' })).toBe('~player')
    expect(unitTag({ kind: 'fragment', namespace: 'feed2' })).toBe('^feed2')
  })

  test('the escape keeps alphanumerics and spells every other byte as -xx', () => {
    expect(escapeUnitName('Main9')).toBe('Main9')
    expect(escapeUnitName('e6a68a47:0')).toBe('e6a68a47-3a0')
    expect(escapeUnitName('a_s1')).toBe('a-5fs1')
    expect(escapeUnitName('a-b')).toBe('a-2db')
    expect(escapeUnitName('é')).toBe('-c3-a9')
  })

  test('the escape is injective on names that look alike', () => {
    const names = ['a-b', 'a-2db', 'a_b', 'a.b', 'a b', 'ab', 'a', '', 'é', '-c3-a9']
    expect(new Set(names.map(escapeUnitName)).size).toBe(names.length)
  })

  test('a tag never makes an id read as slot-derived or holds comment-unsafe text', () => {
    for (const name of ['x_s1', '_s12', 'a|b', 'a--b', "a'b", 'a"b']) {
      const id = scopeId('Counter', root({ kind: 'region', id: name }))
      expect(isSlotDerivedScopeId(id)).toBe(false)
      const tag = id.slice('Counter_xxxxxx'.length)
      expect(tag).not.toMatch(/[_|'"]|--/)
    }
  })
})

describe('scopeId', () => {
  test('is Name_, 6 base36 chars and the unit tag', () => {
    expect(scopeId('Toggle', child(DOCUMENT_UNIT))).toMatch(/^Toggle_[a-z0-9]{6}$/)
    expect(scopeId('Toggle', child(main))).toMatch(/^Toggle_[a-z0-9]{6}\.main$/)
    expect(scopeId('Counter', root({ kind: 'permanent', key: 'player' }))).toMatch(/^Counter_[a-z0-9]{6}~player$/)
  })

  test('is a function of position only', () => {
    expect(scopeId('Toggle', child(main))).toBe(scopeId('Toggle', child(main, rowPath(''))))
    expect(scopeId('Toggle', child(main, rowPath('', 1)))).not.toBe(scopeId('Toggle', child(main, rowPath('', 2))))
    expect(scopeId('Toggle', child(main), 0)).not.toBe(scopeId('Toggle', child(main), 1))
    expect(scopeId('Counter', root(main, rowPath('', 0)))).not.toBe(scopeId('Counter', root(main, rowPath('', 1))))
  })

  test('ids of two units never share a text, whatever the hash does', () => {
    const units: ScopeUnit[] = [DOCUMENT_UNIT, main, { kind: 'region', id: 'side' }, { kind: 'permanent', key: 'main' }, { kind: 'fragment', namespace: 'main' }]
    const ids = units.map(u => scopeId('Counter', root(u)))
    expect(new Set(ids).size).toBe(units.length)
  })

  test('a root and a child never share an input', () => {
    expect(scopeIdInput('X', root(DOCUMENT_UNIT, 'a'), 0)).not.toBe(
      scopeIdInput('X', { kind: 'child', unit: DOCUMENT_UNIT, parent: 'a', row: '' }, 0),
    )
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
    expect(mintScopeId(new Set(), 'Counter', root(main))).toBe(scopeId('Counter', root(main), 0))
  })

  test('k advances only while the base is taken', () => {
    const used = new Set<string>()
    expect([mintScopeId(used, 'Counter', root(main)), mintScopeId(used, 'Counter', root(main))]).toEqual([
      scopeId('Counter', root(main), 0),
      scopeId('Counter', root(main), 1),
    ])
    expect(used.size).toBe(2)
  })

  test('the used-set holds bases: a base taken in another unit is skipped', () => {
    const base = scopeId('Counter', root(main), 0).slice(0, -'.main'.length)
    const used = new Set([base])
    expect(mintScopeId(used, 'Counter', root(main))).toBe(scopeId('Counter', root(main), 1))
  })
})

describe('async domains', () => {
  // Two call paths whose hashes collide on one base (found by search).
  const a: ScopePosition = { kind: 'root', unit: DOCUMENT_UNIT, path: rowPath('', 85888) }
  const b: ScopePosition = { kind: 'root', unit: DOCUMENT_UNIT, path: rowPath('', 352093) }

  test('the pair collides in one domain', () => {
    expect(scopeId('Counter', a)).toBe('Counter_fikoa3')
    expect(scopeId('Counter', b)).toBe('Counter_fikoa3')
  })

  test('the async tag follows the unit tag, one segment per boundary', () => {
    expect(asyncTag()).toBe('')
    expect(asyncTag([1, 0, 35, 36])).toBe(':1:0:z:10')
    const pos: ScopePosition = { kind: 'root', unit: { kind: 'region', id: 'main' }, path: '', async: [1] }
    const id = scopeId('List', pos)
    expect(id).toMatch(/^List_[0-9a-z]{6}\.main:1$/)
    expect(isSlotDerivedScopeId(id)).toBe(false)
    expect(isSlotDerivedScopeId(`${id}_s0`)).toBe(true)
  })

  test('the async tag is not hashed', () => {
    expect(scopeIdInput('Counter', { ...a, async: [3] }, 0)).toBe(scopeIdInput('Counter', a, 0))
  })

  test('ids minted in two domains do not depend on the order the domains run', () => {
    const inA = { ...a, async: [0] }
    const inB = { ...b, async: [1] }
    const run = (order: ScopePosition[]) => {
      const sets = new Map<string, Set<string>>()
      const out: Record<string, string> = {}
      for (const pos of order) {
        const domain = asyncTag(pos.async)
        if (!sets.has(domain)) sets.set(domain, new Set())
        out[domain] = mintScopeId(sets.get(domain)!, 'Counter', pos)
      }
      return out
    }
    const forward = run([inA, inB])
    expect(run([inB, inA])).toEqual(forward)
    expect(forward).toEqual({ ':0': 'Counter_fikoa3:0', ':1': 'Counter_fikoa3:1' })
  })

  test('refuses an ordinal that is not a non-negative integer', () => {
    expect(() => asyncTag([-1])).toThrow()
    expect(() => asyncTag([1.5])).toThrow()
  })

  test('a refused mint leaves the used-set as it was', () => {
    const used = new Set<string>()
    expect(() => mintScopeId(used, 'Counter', { ...a, async: [-1] })).toThrow()
    expect(used.size).toBe(0)
    expect(mintScopeId(used, 'Counter', a)).toBe('Counter_fikoa3')
  })
})

describe('suffix space', () => {
  test('is 36^6, so every suffix has 6 base36 characters', () => {
    expect((36 ** 6 - 1).toString(36)).toBe('zzzzzz')
    expect(scopeId('Counter', { kind: 'root', unit: DOCUMENT_UNIT, path: '' })).toMatch(/^Counter_[0-9a-z]{6}$/)
  })
})

describe('browserScopeId', () => {
  test('is Name_, the counter in 6 base36 chars and !', () => {
    expect(browserScopeId('Counter', 0)).toBe('Counter_000000!')
    expect(browserScopeId('Counter', 36)).toBe('Counter_000010!')
  })

  test('never equals a server id', () => {
    expect(browserScopeId('Counter', 1)).not.toMatch(/^Counter_[a-z0-9]{6}(?:[.~^].*)?$/)
  })

  test('refuses a counter that is not a non-negative integer', () => {
    expect(() => browserScopeId('Counter', -1)).toThrow(/non-negative/)
    expect(() => browserScopeId('Counter', 1.5)).toThrow(/non-negative/)
  })
})
