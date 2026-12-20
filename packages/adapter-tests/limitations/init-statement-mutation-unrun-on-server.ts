import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A binding a component-body statement writes, handed to a child component',
  given:
    "a top-level statement in the component body that mutates a binding after its declaration (`items.push('z')` over `const items = ['y']`), with the binding passed to a child component as a prop (`<Child items={items} />`) that the child renders, or read while evaluating a child attribute before a later spread overwrites the value",
  expected: 'the child renders the value JavaScript supplies (`2` for the direct read and `ok` when the spread wins), and the server HTML and the hydrated DOM agree',
  diagnostic: 'BF101',
  fixtures: [
    'body-statement-write-child-prop',
    'body-statement-write-child-prop-spread',
    'body-statement-write-child-prop-alias',
    'body-statement-write-child-prop-memo',
    'body-statement-write-child-prop-memo-chain',
  ],
})
