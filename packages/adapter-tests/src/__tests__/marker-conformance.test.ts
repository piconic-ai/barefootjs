import { describe, expect, test } from 'bun:test'
import { markerIdViolations, type MarkerIdSets } from '../marker-conformance'

function markers(loops: string[] = [], loopEnds: string[] = []): MarkerIdSets {
  return { slots: new Set(), conds: new Set(), loops: new Set(loops), loopEnds: new Set(loopEnds) }
}

describe('markerIdViolations', () => {
  const all = markers(['l0'])
  const optional = markers()

  test('rejects an optional loop with only a start or only an end', () => {
    expect(markerIdViolations(markers(['l0']), optional, all)).toHaveLength(1)
    expect(markerIdViolations(markers([], ['l0']), optional, all)).toHaveLength(1)
  })

  test('accepts an omitted optional loop', () => {
    expect(markerIdViolations(markers(), optional, all)).toEqual([])
  })

  test('accepts an optional loop with both markers', () => {
    expect(markerIdViolations(markers(['l0'], ['l0']), optional, all)).toEqual([])
  })

  test('reports a missing required loop end', () => {
    expect(markerIdViolations(markers(['l0']), all, all)).toContain('loopEnds: expected ["l0"], got []')
  })
})
