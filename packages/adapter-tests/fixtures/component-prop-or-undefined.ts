import { createFixture } from '../src/types'

/**
 * `x || undefined` on a child component's prop is the prop's value, not the
 * element-attribute presence idiom: a falsy `x` must reach the child as
 * `undefined`, so a child that spreads its props omits the attribute.
 */
export const fixture = createFixture({
  id: 'component-prop-or-undefined',
  description: 'A child component prop written `x || undefined` stays undefined when x is falsy, so a spreading child omits the attribute',
  source: `
'use client'
import { createSignal } from '@barefootjs/client'
import { Field } from './field'
export function Form() {
  const [error, setError] = createSignal(false)
  const [hint, setHint] = createSignal('')
  const [label, setLabel] = createSignal('Name')
  return (
    <div onClick={() => setError(!error())}>
      <Field
        aria-invalid={error() || undefined}
        data-hint={hint() || undefined}
        aria-label={label() || undefined}
      />
    </div>
  )
}
`,
  components: {
    './field.tsx': `
'use client'
export function Field({ type, ...props }: Record<string, unknown>) {
  return <input data-slot="input" type={type} {...props} />
}
`,
  },
  expectedHtml: `
    <div bf-s="test" bf="s1"><input aria-label="Name" bf-s="test_s0" bf="s0" data-slot="input"></div>
  `,
})
