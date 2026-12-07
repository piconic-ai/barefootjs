/**
 * What is said when a prop cannot reach an independent root
 * (spec/scope-ids.md "Ownership across units").
 *
 * An instance that renders in another unit than its host initializes on its
 * own and receives its props through `bf-p`. A function, a signal or a memo
 * belongs to the instance that created it, so it cannot be one of them. Two
 * places refuse it and say the same thing: the compiler where it can prove the
 * crossing (BF121) and the server render where only the render can (the Hono
 * runtime, `@barefootjs/hono/scope-ids`). The words live here, once.
 */

import type { ScopeUnit } from './scope-id.ts'

/** A prop that cannot be sent, and why. */
export interface UnsendableProp {
  name: string
  /** `function`, `signal`, `memo` or `reactive-read` (a value read from a signal or memo). */
  why: string
}

/** The unit as a phrase in a message. */
export function describeScopeUnit(unit: ScopeUnit): string {
  switch (unit.kind) {
    case 'document': return 'the document'
    case 'region': return `the region "${unit.id}"`
    case 'permanent': return `the permanent node "${unit.key}"`
    case 'fragment': return `the fragment "${unit.namespace}"`
  }
}

/** The ways to keep a shape the error refuses (the table in spec/scope-ids.md). */
export function ownershipWaysOut(component: string): string {
  return (
    `Create the state inside <${component}> and pass it data only; or share it with provideContext in the layout and useContext in <${component}>; ` +
    'or keep it in a signal created at module scope, which a client navigation does not reload.'
  )
}

/**
 * The refusal for `props` of `<component>` rendered in `unit`, outside the unit of
 * `host` (a component name; the phrase "the component that renders it" when it is unknown).
 * `unit` is a phrase: `describeScopeUnit`, or the compiler's own when the key is computed.
 */
export function unsendableCrossingMessage(input: {
  component: string
  unit: string
  host?: string
  props: readonly UnsendableProp[]
}): { message: string; suggestion: string } {
  const host = input.host ? `'${input.host}'` : 'the component that renders it'
  const props = input.props.map(p => `'${p.name}' (${p.why})`).join(', ')
  return {
    message:
      `<${input.component}> is rendered in ${input.unit}, outside the unit of ${host}. It initializes on its own there and takes props that can be serialized; ` +
      `it cannot take ${props}: a function, a signal or a memo belongs to ${host}.`,
    suggestion: ownershipWaysOut(input.component),
  }
}
