import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A server component in a loop row mints a scope of its own',
  given:
    'a component without the `"use client"` directive rendered once per row of a keyed loop, whose root element holds a client component',
  expected:
    'the root element takes the loop\'s slot scope (`Host_xxxxxx_s0`, one per row, told apart by `data-key`), and the client component inside it is the instance that carries a scope of its own',
  actual:
    'renders a scope of its own on the component\'s root element (`Row_xxxxxx`), an instance the host did not create and the client never initializes',
  fixtures: ['scope-id-loop-through-server-component'],
})
