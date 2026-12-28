import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'The bare `type` of a `<script>`',
  given: 'a `type` written without a value on a `<script>` (`<script type>`)',
  expected: 'the value `true` as text (`type="true"`)',
  actual: 'renders the name alone (`type`), an empty value, so the browser still runs the body',
  fixtures: ['bare-script-type'],
})
