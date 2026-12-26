import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A destructured `length` off a value whose type is open',
  given: 'a `.map()` callback that destructures `length` off a value the types do not prove to be a string or an array (`({ length }) => …` over an `any[]` prop)',
  expected: 'a string or an array reads its own length, and a number or a boolean renders nothing',
  actual: "renders a string's or an array's `length` empty, or fails the render, with no diagnostic",
  fixtures: ['destructure-length-untyped-row', 'destructure-length-untyped-primitive-row'],
})
