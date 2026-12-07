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

describe('two runtime copies on one page', () => {
  test('share one counter', async () => {
    // Two module instances, as two bundles on the page would load, each
    // imported fresh (a query string no other import uses) and minted from
    // once. A counter kept in each module would start both at 0 and return the
    // same id; only a counter shared through globalThis tells them apart.
    const first = await import('../../src/runtime/browser-scope-id.ts?copy=first')
    const second = await import('../../src/runtime/browser-scope-id.ts?copy=second')
    expect(first.mintBrowserScopeId).not.toBe(second.mintBrowserScopeId)
    expect(first.mintBrowserScopeId('Counter')).not.toBe(second.mintBrowserScopeId('Counter'))
  })
})
