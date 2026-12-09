import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A signal seeded through a local helper that reads a member of a destructured prop',
  given:
    "a `createSignal` whose initial value calls a local arrow helper whose body reads a member of a parameter-destructured prop (`const read = () => word.length; createSignal(read())`), rendered as text with the prop present",
  expected: 'the server HTML renders the seed read from the prop (`3`, `b`)',
  actual: 'renders the seed as absent: the helper reads the prop as nil',
  fixtures: ['optional-chain-signal-seed', 'optional-chain-signal-seed-index'],
})
