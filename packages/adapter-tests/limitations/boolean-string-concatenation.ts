import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A joined boolean read back through a memo',
  given:
    'a memo joining a boolean method result (`[list.includes(x)].join(\'|\')`) that another memo concatenates',
  expected: 'the boolean is spelled `true` / `false`',
  actual: 'renders `1` for `true`',
  fixtures: ['memo-type-joined-booleans'],
})
