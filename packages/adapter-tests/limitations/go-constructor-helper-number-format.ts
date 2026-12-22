import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A number format call through a local helper in a signal seed on Go',
  given:
    'a signal seed through a local zero-argument helper that formats a number expression with `toFixed` (`const fixed = () => (1 + 2).toFixed(1)`, `createSignal(fixed())`)',
  expected: 'the helper runs and the seed is the formatted number (`3.0`)',
  diagnostic: 'BF101',
  fixtures: [
    'signal-seed-helper-tofixed',
  ],
})
