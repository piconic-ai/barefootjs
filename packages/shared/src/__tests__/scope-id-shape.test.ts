import { describe, test, expect } from 'bun:test'
import { isSlotDerivedScopeId } from '../markers.ts'

describe('isSlotDerivedScopeId', () => {
  test.each(['TodoApp_xyz123_s5', 'TodoApp_xyz123_s5_s2', 'My_Comp_abc123_s0'])('accepts %p', id => {
    expect(isSlotDerivedScopeId(id)).toBe(true)
  })

  test.each(['Counter_s1x9ab', 'Counter_s12345', 'Counter_abc123', 's1', '_s1'])('rejects %p', id => {
    expect(isSlotDerivedScopeId(id)).toBe(false)
  })
})
