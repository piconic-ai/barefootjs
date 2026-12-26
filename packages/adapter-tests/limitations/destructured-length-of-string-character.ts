import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A `length` destructured off an element of a string',
  given: 'a `.map()` callback over strings whose array pattern destructures `length` off one of their characters (`([{ length }]) => …`)',
  expected: "the UTF-16 length of the character, which an array pattern reads by code point (`'😀a'` gives `2`)",
  actual: 'renders the length empty, as `1` for a character outside the BMP, or fails the render, with no diagnostic',
  fixtures: ['destructure-length-string-character'],
})
