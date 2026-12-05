import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: "A loop-row component with a rest object can't hand a per-row prop to a component of its own",
  given:
    'a loop row that passes a row-dependent prop to a component which has forwarded children or sits inside an element row, where that component collects a rest object and passes the prop on to a component in its own template (e.g. `items.map(item => <Badge key={item.id} label={item.label}><b>{item.label}</b></Badge>)` with `function Badge({ label, children, ...rest }) { return <em {...rest}><Dot tone={label} />{children}</em> }`)',
  expected: "every row's nested component renders with that row's value",
  diagnostic: 'BF101',
  fixtures: ['loop-row-child-rest-own-child-row-prop'],
})
