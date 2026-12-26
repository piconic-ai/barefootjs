import { createFixture } from '../src/types'

/**
 * A boolean member the compiler finds no type for: a value of a `Record`, and
 * a member of an `any` value. It prints as an untyped value does (limitation
 * `boolean-text-child-unresolved-type`). `object-prop-member-boolean-text-child`
 * is the typed twin.
 */
export const fixture = createFixture({
  id: 'boolean-text-child-unresolved-type',
  description: 'A boolean value of a Record or of an untyped object renders nothing as a text child',
  source: `
'use client'
export function BooleanTextChildUnresolvedType(props: { cfg: { flags: Record<string, boolean>; loose: any } }) {
  return <p>[{props.cfg.flags.on}][{props.cfg.loose.on}]</p>
}
`,
  props: { cfg: { flags: { on: true }, loose: { on: true } } },
  expectedHtml: `
    <p bf-s="test" bf="s2">[<!--bf:s0--><!--/-->][<!--bf:s1--><!--/-->]</p>
  `,
})
