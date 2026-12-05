import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Non-finite number member of an object-typed prop as a text child',
  given: 'a member of an object-typed prop holding `Infinity` or `-Infinity`, read as a text child (`{props.range.max}`)',
  expected: 'the text is `Infinity` / `-Infinity`, as for a top-level number prop',
  actual: 'renders the runtime language\'s own spelling: `Inf` / `-Inf`',
  fixtures: ['object-prop-member-non-finite-text'],
})
