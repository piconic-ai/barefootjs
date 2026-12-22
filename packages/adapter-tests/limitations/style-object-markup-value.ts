import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A style object value holding characters HTML escapes',
  given:
    "a `style={{ … }}` object with a dynamic value that holds `&`, `<`, `>` or a balanced quote pair (`style={{ color: a() }}` with `a()` returning `'a&b'` or `'<a/>'`)",
  expected: 'the value renders escaped once (`color:a&amp;b`, `color:&lt;a/&gt;`)',
  actual: 'renders each such character escaped twice (`color:a&amp;amp;b`)',
  fixtures: [
    'style-object-markup-seed-value',
  ],
})
