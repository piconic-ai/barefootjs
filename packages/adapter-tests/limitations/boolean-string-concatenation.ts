import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Filtered booleans joined and read back through a memo',
  given:
    'a memo joining a `.filter()` of boolean method results (`[list.includes(x)].filter(Boolean).join(\'|\')`) that is read back as text (`String(v())`)',
  expected: 'the boolean is spelled `true` / `false`',
  actual: 'renders `1` for `true`',
  fixtures: ['memo-type-filtered-booleans-join'],
})
