import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'refusal',
  title: 'A child reads a caller input that cannot be constructed on the server',
  given: 'a child renders a caller-supplied prop that uses an unsupported operation or depends on a component-body mutation',
  expected: 'the child renders the value of the caller expression, including any preceding mutation',
  diagnostic: 'BF101',
  fixtures: [
    'body-statement-write-child-prop',
    'child-prop-typeof',
    'destructure-default-spread-const-child-prop',
    'destructure-default-spread-inline-child-prop',
    'module-const-inherited-key-child-prop',
    'server-value-child-prop-typeof-out-of-vocabulary',
    'server-value-extra-go-rule-child-prop-refusal',
    'server-value-extra-go-rule-child-read-bracket',
    'server-value-extra-go-rule-child-read-default',
    'server-value-extra-go-rule-child-read-loop',
    'server-value-extra-go-rule-child-read-pass-through',
    'server-value-extra-go-rule-child-read-props-object',
    'server-value-extra-go-rule-child-read-rename',
    'server-value-extra-go-rule-child-read-rest',
  ],
})
