import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A provider field or getter reads a memo that calls a local function',
  given: 'a provider object with a data field or expression-bodied getter that reads a memo calling a local function with an argument',
  expected: 'the provider uses the computed memo value while rendering its children',
  diagnostic: 'BF101',
  fixtures: ['server-value-extra-provider-field-refusal', 'server-value-extra-provider-getter-refusal'],
})
