import { describe, expect, test } from 'bun:test'
import { asCallbackMethodCall, parseExpression } from '../expression-parser'

const lowered = (source: string) => asCallbackMethodCall(parseExpression(source))

describe('comparator-less sort', () => {
  test.each([
    'tags.slice().toSorted()',
    'tags.slice().sort()',
    'tags.filter(t => t).sort()',
    '(props.tags ?? []).sort()',
    'items().sort()',
  ])('%s lowers with the string-order comparator', (source) => {
    expect(lowered(source)?.arrow.params).toEqual(['a', 'b'])
  })

  // Without types `x.sort()` / `x.toSorted()` may read a user member of that
  // name off an object, which the server renders as that field.
  test.each([
    'ctx.sort()',
    'ctx.toSorted()',
    'props.table.sort()',
    'props.table.toSorted()',
    'ctx.find(x).sort()',
    'ctx.find(x).toSorted()',
  ])('%s stays a plain call', (source) => {
    expect(lowered(source)).toBeNull()
  })
})
