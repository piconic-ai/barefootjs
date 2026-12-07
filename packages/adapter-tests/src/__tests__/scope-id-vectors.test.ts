/**
 * Freshness + shape guard for the scope-id vectors (spec/scope-ids.md).
 *
 * scope-ids.json is generated from vectors/scope-ids-generate.ts and
 * committed; adapter runtimes hold their id minting to the committed file.
 */
import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { buildScopeIdVectors, serializeScopeIdVectors, SCOPE_ID_VECTORS_PATH } from '../../vectors/scope-ids-generate'

describe('scope-id vectors', () => {
  test('scope-ids.json is up to date (run `bun run generate:scope-id-vectors`)', () => {
    expect(readFileSync(SCOPE_ID_VECTORS_PATH, 'utf8')).toBe(serializeScopeIdVectors())
  })

  test('case notes are unique within each section — harnesses report by note', () => {
    const v = buildScopeIdVectors()
    for (const section of [v.hash, v.ids, v.mint, v.domains]) {
      const notes = section.map(c => c.note)
      expect(new Set(notes).size).toBe(notes.length)
    }
  })

  test('every id case yields a distinct id: the cases are distinct positions', () => {
    const ids = buildScopeIdVectors().ids.map(c => c.expect)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
