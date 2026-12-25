import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'An attribute written without a value whose name is not a boolean attribute',
  given:
    'an attribute written without a value on an HTML element, with a name outside the reference\'s boolean attribute set (`<script type>`, `<p title data-x>`)',
  expected: 'the value `true` as text (`type="true"`, `data-x="true"`)',
  actual: 'renders the name alone (`type`, `data-x`), an empty value',
  fixtures: ['bare-attribute-value', 'bare-script-type'],
})
