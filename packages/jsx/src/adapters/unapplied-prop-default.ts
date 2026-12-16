/**
 * A blocked destructure default has no seed step. The prop still has an
 * input binding, but the template cannot supply its value when omitted.
 */
import type { ComponentIR } from '../types.ts'
import { recordSeedRefusal, type SeedRefusalCheck } from './seed-refusal-check.ts'

export function checkBlockedDefaults(ir: ComponentIR, check: SeedRefusalCheck): void {
  for (const param of ir.metadata.propsParams) {
    const { name } = param
    const resolved = check.defaults.get(name)
    if (!resolved?.blocked.length || !check.props.has(name)) continue
    const names = resolved.blocked.map(blocked => `'${blocked}'`).join(', ')
    const message =
      `The default of prop '${name}' reads ${names}, which no template can compute when it applies the default: ` +
      `only a prop, or a 'const' or a function returning one expression that reads no signal, memo, 'let' or reassigned ` +
      `value, is read there. The server render would show '${name}' empty where JS shows the default.`
    const advice = 'Compute the default from props and consts only'
    const escape = check.childProps.has(name) ? undefined : `${advice}, or defer the reads of '${name}' to the client with /* @client */.`
    recordSeedRefusal(check, resolved.loc ?? ir.root.loc, message, advice + '.', escape)
  }
}
