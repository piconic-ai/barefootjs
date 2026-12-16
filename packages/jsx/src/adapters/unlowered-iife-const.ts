/**
 * An IIFE retained in an ordinary const or let initializer has no seed step.
 * A transitive read from the template still needs a diagnostic at that binding.
 */
import type { ComponentIR } from '../types.ts'
import { recordSeedRefusal, type SeedRefusalCheck } from './seed-refusal-check.ts'

export function checkConstIifes(ir: ComponentIR, check: SeedRefusalCheck): void {
  const refused = new Set((ir.metadata.localConstants ?? []).filter(c => c.callsFunctionLiteral)
    .map(c => `${c.isModule ? 'module' : 'component'}:${c.name}`))
  if (!refused.size) return
  for (const read of check.reads) {
    const { name, loc } = read
    if (read.kind !== 'const' || !refused.has(`${read.scope}:${name}`)) continue
    const message =
      `'${name}' is initialized by calling a function literal in place, which no template evaluates ` +
      `(only a zero-param arrow returning an expression that holds no function and gives the same value each time is read as that expression). ` +
      `The server render would show '${name}' empty where JS shows what the function returns.`
    const advice = `Write the value the function returns as the initializer (\`const ${name} = value\`)`
    const escape = check.readByChild(read) ? undefined : `${advice}, or defer the reads of '${name}' to the client with /* @client */.`
    recordSeedRefusal(check, loc, message, advice + '.', escape)
  }
}
