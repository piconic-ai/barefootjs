import { expect, test } from 'bun:test'
import { numberValuedSeedNames } from '../adapters/number-value'
import { parseExpression } from '../expression-parser'
import type { SsrSeedPlan } from '../ssr-seed-plan'

test('static numeric signals and memos supply number evidence to later derived reads', () => {
  const plan: SsrSeedPlan = {
    baseScope: [],
    steps: [
      { kind: 'static', origin: 'signal', name: 'sum', value: 0.1 + 0.2, serverRead: true },
      { kind: 'static', origin: 'memo', name: 'zero', value: 0, serverRead: true },
      { kind: 'static', origin: 'memo', name: 'label', value: '0', serverRead: true },
      { kind: 'static', origin: 'prop', name: 'defaultNumber', value: 1, serverRead: true },
      { kind: 'derived', origin: 'memo', name: 'copy', expr: 'sum()', parsed: parseExpression('sum()'), frees: ['sum'], serverRead: true },
    ],
  }
  expect([...numberValuedSeedNames(plan, () => false, () => false)]).toEqual(['sum', 'zero', 'copy'])
})
