import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A style object value holding markup characters',
  given:
    "a `style={{ … }}` object with a dynamic value that holds `<` or `>` (`style={{ color: a() }}` with `a()` returning `'<a/>'`)",
  expected: 'the value renders escaped once (`color:&lt;a/&gt;`)',
  actual: 'renders the value escaped twice (`color:&amp;lt;a/&amp;gt;`)',
  fixtures: [
    'style-object-markup-seed-value',
  ],
})
