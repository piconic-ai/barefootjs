import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A loop row passing its child an array-valued prop',
  given: 'a keyed component loop row that passes the child an array-valued prop (an array literal built from the row, `tags={[x + \'!\']}`, or an array prop, `tags={props.items}`) beside a plain row read (`label={x}`)',
  expected: 'each row renders its child with that array (`a:a!`, `b:b!`)',
  actual: 'renders the loop with no rows',
  fixtures: [
    'loop-row-array-literal-child-prop',
  ],
})
