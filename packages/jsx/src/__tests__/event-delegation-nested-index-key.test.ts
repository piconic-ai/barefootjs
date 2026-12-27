/**
 * The multi-level (`data-key-N`) keyed lookup with keys that read a loop
 * index. Runs the stringified listener against stub elements.
 */
import { describe, test, expect } from 'bun:test'
import { stringifyEventDelegation } from '../ir-to-client-js/control-flow/stringify/event-delegation'
import type { EventDelegationPlan } from '../ir-to-client-js/control-flow/plan/types'

describe('nested delegated lookup with index-reading keys', () => {
  test('binds the outer and inner index', () => {
    const lines: string[] = []
    stringifyEventDelegation(lines, {
      kind: 'event-delegation',
      containerVar: 'box',
      events: [{
        eventName: 'click',
        childSlotId: 's0',
        handler: '() => pick(g, i, o, j)',
        domDepth: 1,
        nestedLoops: [{
          kind: 'nested', depth: 1, array: 'OPTS', param: 'o', key: '`${i}-${j}`',
          index: 'j', keyReadsIndex: true,
        }],
      }],
      itemLookup: {
        kind: 'keyed', arrayExpr: 'groups', param: 'g', keyWithItem: 'i', indexParam: 'i',
        keyReadsIndex: true, hasBindings: false, mapPreamble: null, mapPreambleDeclaredNames: [],
      },
    } as unknown as EventDelegationPlan)

    let listener: (e: unknown) => void = () => {}
    const el = {
      closest: (sel: string) => ({ getAttribute: () => (sel === '[data-key-1]' ? '1-1' : '1') }),
    }
    const box = { addEventListener: (_: string, fn: typeof listener) => { listener = fn }, contains: () => true }
    const picked: unknown[] = []
    new Function('box', 'groups', 'OPTS', 'pick', lines.join('\n'))(
      box, [undefined, undefined], ['a', 'b'], (...args: unknown[]) => picked.push(...args),
    )
    listener({ target: { closest: () => el } })
    expect(picked).toEqual([undefined, 1, 'b', 1])
  })
})
