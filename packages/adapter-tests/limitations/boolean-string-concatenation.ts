import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Filtered booleans joined into a string',
  given:
    'a signal or memo joining a `.filter()` of booleans (`[list.includes(x), list.some(f)].filter(Boolean).join(\'|\')`, `a || b` elements too), read through a string coercion: a concatenation, a template literal, `String()`, a `class` or `title` value, a local const, a loop row',
  expected: 'each boolean is spelled `true` / `false`',
  actual: 'renders `1` for `true`',
  fixtures: ['memo-type-filtered-booleans-join'],
})
