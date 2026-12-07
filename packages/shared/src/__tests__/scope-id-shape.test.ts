import { describe, test, expect } from 'bun:test'
import { isSlotDerivedScopeId } from '../markers.ts'

describe('isSlotDerivedScopeId', () => {
  test.each(['TodoApp_xyz123_s5', 'TodoApp_xyz123_s5_s2', 'My_Comp_abc123_s0', 'X_s1_s2', 'A_b_s10'])('accepts %p', id => {
    expect(isSlotDerivedScopeId(id)).toBe(true)
  })

  test.each(['Counter_s1x9ab', 'Counter_s12345', 'Counter_abc123', 's1', '_s1', '', '_s', 'A_b_s', 'A__s1', 'A_s1x'])('rejects %p', id => {
    expect(isSlotDerivedScopeId(id)).toBe(false)
  })
})

describe('isSlotDerivedScopeId matches the reference shape /^.+_[^_]+(?:_s\\d+)+$/', () => {
  const reference = /^.+_[^_]+(?:_s\d+)+$/
  const alphabet = ['a', '_', 's', '0', '1']
  test('on every string up to length 7 over a_s01', () => {
    let checked = 0
    const visit = (prefix: string) => {
      expect([prefix, isSlotDerivedScopeId(prefix)]).toEqual([prefix, reference.test(prefix)])
      checked++
      if (prefix.length < 7) for (const c of alphabet) visit(prefix + c)
    }
    visit('')
    expect(checked).toBeGreaterThan(90000)
  })

  test('runs in linear time on the input CodeQL reported', () => {
    const hostile = `a_^${'_s0'.repeat(200000)}`
    const t = performance.now()
    isSlotDerivedScopeId(hostile)
    expect(performance.now() - t).toBeLessThan(200)
  })
})
