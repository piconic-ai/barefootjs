/**
 * The last line of defence for emitted client JS: whatever shape reached an
 * emitter that could not lower it, a module that does not parse is reported
 * instead of shipped. The check reads the generated module's own parse tree,
 * so it needs no knowledge of which lowering missed.
 */

import ts from 'typescript'
import type { ComponentIR, CompilerError } from './types.ts'
import type { TemplateAdapter } from './adapters/interface.ts'
import { isServerComponent } from './server-component.ts'
import { ErrorCodes, createError } from './errors.ts'

/**
 * Where `code` stops being plain JavaScript: the first syntax error, or the
 * first JSX node (the parser accepts JSX in `.js`, a browser does not).
 * `null` when it parses.
 */
function firstUnparsedPosition(code: string): number | null {
  const sf = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const find = (node: ts.Node): number | undefined =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)
      ? node.getStart(sf)
      : ts.forEachChild(node, find)
  const jsx = find(sf)
  if (jsx !== undefined) return jsx
  const { parseDiagnostics } = sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }
  return parseDiagnostics?.[0]?.start ?? null
}

/** The line of `code` around `position`, cut to a readable length. */
function excerptAt(code: string, position: number): string {
  const lineStart = code.lastIndexOf('\n', position - 1) + 1
  const lineEnd = code.indexOf('\n', position)
  const from = Math.max(lineStart, position - 40)
  return code.slice(from, Math.min(lineEnd === -1 ? code.length : lineEnd, from + 100)).trim()
}

/**
 * Push BF021 into `errors` when a component's generated client JS does not
 * parse. Stays quiet when the compile already failed: that diagnostic names
 * the cause, and the broken output is its consequence. A server component
 * under an adapter that emits templates is left alone, as
 * `refuseJsxMapInTextExpression` leaves it: its server output evaluates the
 * authored JSX.
 */
export function checkEmittedClientJs(
  code: string,
  ir: ComponentIR,
  adapter: Pick<TemplateAdapter, 'emitsTemplates'>,
  errors: CompilerError[],
): void {
  if (errors.some(e => e.severity === 'error')) return
  if (adapter.emitsTemplates !== false && isServerComponent(ir)) return
  const position = firstUnparsedPosition(code)
  if (position === null) return
  errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, ir.root.loc, {
      message:
        `The client JS generated for ${ir.metadata.componentName} is not valid JavaScript, ` +
        `most often because JSX is used where the compiler cannot lower it. ` +
        `Near: ${excerptAt(code, position)}`,
      suggestion: {
        message:
          'Keep JSX in child position: render a list as its own {items.map(...)} child, ' +
          'test the source data ({items.length ? ...}) rather than the rendered JSX, ' +
          'and move other JSX-producing callbacks into a component.',
      },
    }),
  )
}
