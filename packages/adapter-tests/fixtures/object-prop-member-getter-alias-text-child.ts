import { createFixture } from '../src/types'

/**
 * A boolean and an infinite member of an object-typed prop, read through a
 * second name for the signal or memo getter that holds it. The alias loses
 * the member's type; the getter itself keeps it
 * (`object-prop-member-text-child-shapes`).
 */
export const fixture = createFixture({
  id: 'object-prop-member-getter-alias-text-child',
  description: 'A boolean member of an object prop renders nothing, and an infinite one Infinity, through an alias of a getter',
  source: `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function ObjectPropMemberGetterAliasTextChild(props: { cfg: { on: boolean; off: boolean; max: number } }) {
  const [flag, setFlag] = createSignal(props.cfg.on)
  const shown = createMemo(() => props.cfg.off)
  const limit = createMemo(() => props.cfg.max)
  const readFlag = flag
  const readShown = shown
  const readLimit = limit
  return <p onClick={() => setFlag(false)}>[{readFlag()}][{readShown()}][{readLimit()}]</p>
}
`,
  props: { cfg: { on: true, off: false, max: Infinity } },
  expectedHtml: `
    <p bf-s="test" bf="s3">[<!--bf:s0--><!--/-->][<!--bf:s1--><!--/-->][<!--bf:s2-->Infinity<!--/-->]</p>
  `,
})
