import { createFixture } from '../src/types'

/**
 * `return null` guards on object and array props: an empty object and an empty
 * array are truthy on every host, `null` and an omitted value are not.
 */
export const fixture = createFixture({
  id: 'return-null-guard-object',
  description: 'A `return null` guard on an object or array follows JavaScript truthiness',
  source: `
'use client'
import { User } from './user'
import { Items } from './items'
export function ReturnNullGuardObject() {
  return (
    <div>
      <User />
      <User user={null} />
      <User user={{}} />
      <User user={{ name: 'a' }} />
      <Items />
      <Items items={[]} />
      <Items items={['a']} />
    </div>
  )
}
`,
  components: {
    './user.tsx': `
'use client'
export function User({ user }: { user?: { name?: string } | null }) {
  if (!user) return null
  return <b>user</b>
}
`,
    './items.tsx': `
'use client'
export function Items(props: { items?: string[] }) {
  if (!props.items) return null
  return <i>items</i>
}
`,
  },
  expectedHtml: `
    <div bf-s="test">
      <!--bf-cond-start:s0-->
      <!--bf-cond-end:s0-->
      <!--bf-cond-start:s0-->
      <!--bf-cond-end:s0-->
      <b bf-c="s0">user</b>
      <b bf-c="s0">user</b>
      <!--bf-cond-start:s0-->
      <!--bf-cond-end:s0-->
      <i bf-c="s0">items</i>
      <i bf-c="s0">items</i>
    </div>
  `,
})
