import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A component const whose callback has no template form',
  given:
    'a component-body const whose initializer runs a callback array method the template cannot evaluate (a destructured callback parameter, `new` or a write in its body), read in markup (`const joined = b.map(([first]) => first).join(\'\')`)',
  expected: 'the const holds the computed value and the read renders it (`y`)',
  diagnostic: 'BF101',
  fixtures: [
    'component-const-callback-unreadable-read',
  ],
})
