import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An object-valued style in an intrinsic spread on Pebble',
  given:
    'an intrinsic element that spreads a bag whose `style` member is an object (`<p {...attrs()} />` with `attrs = { id: \'ok\', style: { color: \'red\' } }`)',
  expected: 'the CSS declarations (`style="color:red"`)',
  actual:
    'renders `style="[object Object]"`, since the Java runtime stringifies the map instead of converting it to CSS',
  fixtures: ['server-value-extra-static-object-spread-style'],
})
