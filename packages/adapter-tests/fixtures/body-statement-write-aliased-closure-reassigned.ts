import { createFixture } from '../src/types'

/**
 * A `let` a body statement reassigns, read by a closure that an ALIAS of an
 * object declared before the statement keeps, called by a constant declared
 * after it:
 *
 *   let local = ['y']
 *   const box = { read: () => local.length }
 *   const alias = box
 *   local = ['y', 'z']
 *   const n = alias.read()
 *
 * `alias` is `box`, and its closure reads the binding `local` when it is
 * called: `2`, which the click handler observes.
 */
export const fixture = createFixture({
  id: 'body-statement-write-aliased-closure-reassigned',
  description: 'An aliased closure called after a reassignment reads the updated value on click',
  source: `
'use client'
export function BodyStatementWriteAliasedClosureReassigned() {
  let local = ['y']
  const box = { read: () => local.length }
  const alias = box
  local = ['y', 'z']
  const n = alias.read()
  return <button onClick={() => console.log(n)}>n</button>
}
`,
  expectedHtml: `
    <button bf-s="test" bf="s0">n</button>
  `,
})
