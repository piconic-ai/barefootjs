import ts from 'typescript'
import { join } from 'path'

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/** Point the compiled module's runtime import declarations at the runtime source. */
export function useRuntimeSource(clientJs: string): string {
  const file = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  let out = clientJs
  for (const statement of [...file.statements].reverse()) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const specifier = statement.moduleSpecifier
    if (specifier.text !== '@barefootjs/client/runtime') continue
    out = out.slice(0, specifier.getStart(file)) + JSON.stringify(runtimePath) + out.slice(specifier.getEnd())
  }
  return out
}
