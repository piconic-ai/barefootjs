import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'Ambient-locale number formatting',
  given: 'a number formatted with zero-argument `toLocaleString()` (no explicit locale or options) in server-rendered markup',
  expected: 'the number renders formatted for the server process default locale',
  diagnostic: 'BF101',
  reason:
    'The zero-argument form resolves against the runtime environment ambient locale, which is not knowable at build time and differs across backend languages and between the server and the browser. Any template lowering would be a silent divergence; format the string in the backend and pass it as a prop, or render it on the client only.',
  fixtures: ['number-tolocale-string'],
})
