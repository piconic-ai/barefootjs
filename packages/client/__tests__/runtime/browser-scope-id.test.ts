import { describe, test, expect } from 'bun:test'
import { isSlotDerivedScopeId } from '@barefootjs/shared'
import { mintBrowserScopeId } from '../../src/runtime/browser-scope-id'

describe('mintBrowserScopeId', () => {
  test('is Name_, a 6-character base36 counter and the reserved ! tag', () => {
    expect(mintBrowserScopeId('Counter')).toMatch(/^Counter_[0-9a-z]{6}!$/)
  })

  test('never repeats within a page', () => {
    const ids = Array.from({ length: 1000 }, () => mintBrowserScopeId('Counter'))
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('reads as slot-derived only with a slot segment', () => {
    const id = mintBrowserScopeId('Counter')
    expect(isSlotDerivedScopeId(id)).toBe(false)
    expect(isSlotDerivedScopeId(`${id}_s0`)).toBe(true)
  })
})
