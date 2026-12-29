import { describe, expect, test } from 'bun:test'
import { asCallbackMethodCall, parseExpression } from '../expression-parser'

const lowered = (source: string) => asCallbackMethodCall(parseExpression(source))

describe('comparator-less sort', () => {
  test.each([
    'tags.toSorted()',
    'tags.slice().sort()',
    'tags.filter(t => t).sort()',
    '(props.tags ?? []).sort()',
    'items().sort()',
  ])('%s lowers with the string-order comparator', (source) => {
    expect(lowered(source)?.arrow.params).toEqual(['a', 'b'])
  })

  // Without types `x.sort()` may read a `sort` getter off an object, which the
  // server renders as that field.
  test.each(['ctx.sort()', 'props.table.sort()', 'ctx.find(x).sort()'])('%s stays a plain call', (source) => {
    expect(lowered(source)).toBeNull()
  })
})
