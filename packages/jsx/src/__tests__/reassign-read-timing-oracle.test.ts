import { afterAll, beforeAll, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { checkIndependentFoldsMount, checkLegacyTiming, checkTiming, compoundPositionCases, foldOrderingCases, legacyTimingCases, timingCases } from './reassign-read-timing-oracle'

let registeredDom = false
beforeAll(() => {
  if (typeof window !== 'undefined') return
  GlobalRegistrator.register()
  registeredDom = true
})

afterAll(async () => {
  if (registeredDom) await GlobalRegistrator.unregister()
})

test.each(compoundPositionCases)('$name', checkTiming)
test('fold ordering: independent folds mount as 7/1 in CSR', checkIndependentFoldsMount)
test.each(foldOrderingCases)('$name', checkTiming)
test.each(timingCases)('$name', checkTiming)
test.each(legacyTimingCases)('$name', checkLegacyTiming)
