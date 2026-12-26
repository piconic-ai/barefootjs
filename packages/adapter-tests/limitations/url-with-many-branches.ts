import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A URL attribute with many conditional parts that reach different parts of the URL',
  given:
    'a template literal in a URL attribute with a value after many ternaries or `Record` lookups, each of which may leave the value at the start, in the path or in the query of the URL (a dozen lookups whose entries are empty, a path and a `?`)',
  expected: 'the text each part chooses, then the value',
  diagnostic: ['BF101'],
  fixtures: ['url-attr-many-branches-before-value'],
})
