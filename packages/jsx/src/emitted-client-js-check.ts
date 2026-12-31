/**
 * The last line of defence for emitted client JS: whatever shape reached an
 * emitter that could not lower it is reported instead of shipped silently.
 * The check reads the generated module's own parse tree, so it needs no
 * knowledge of which lowering missed.
 */

import ts from 'typescript'
import type { ComponentIR, CompilerError } from './types.ts'
import type { TemplateAdapter } from './adapters/interface.ts'
import { isServerComponent } from './server-component.ts'
import { ErrorCodes, createError } from './errors.ts'

/**
 * The first place `code` stops being plain JavaScript. A syntax error makes
 * the module an `error`: nothing can compile it. JSX that otherwise parses is
 * a `warning`: a bundler's JSX transform can still compile it, so such a
 * build may work. `null` for plain JavaScript.
 */
function firstNonJavaScript(code: string): { position: number; severity: 'error' | 'warning' } | null {
  // ScriptKind.JS parses JSX, so these diagnostics are errors even as JSX.
  const sf = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const { parseDiagnostics } = sf as unknown as { parseDiagnostics?: readonly ts.DiagnosticWithLocation[] }
  const syntaxError = parseDiagnostics?.[0]
  if (syntaxError) return { position: syntaxError.start, severity: 'error' }
  const find = (node: ts.Node): number | undefined =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)
      ? node.getStart(sf)
      : ts.forEachChild(node, find)
  const jsx = find(sf)
  return jsx === undefined ? null : { position: jsx, severity: 'warning' }
}

/** The line of `code` around `position`, cut to a readable length. */
function excerptAt(code: string, position: number): string {
  const lineStart = code.lastIndexOf('\n', position - 1) + 1
  const lineEnd = code.indexOf('\n', position)
  const from = Math.max(lineStart, position - 40)
  return code.slice(from, Math.min(lineEnd === -1 ? code.length : lineEnd, from + 100)).trim()
}

/**
 * Push BF021 into `errors` when a component's generated client JS is not
 * plain JavaScript. Stays quiet when the compile already failed: that diagnostic names
 * the cause, and the broken output is its consequence. A server component
 * under an adapter that emits templates is left alone, as
 * `refuseJsxMapInTextExpression` leaves it: its server output evaluates the
 * authored JSX.
 */
export function checkEmittedClientJs(
  code: string | undefined,
  ir: ComponentIR,
  adapter: Pick<TemplateAdapter, 'emitsTemplates'>,
  errors: CompilerError[],
): void {
  if (code === undefined || errors.some(e => e.severity === 'error')) return
  if (adapter.emitsTemplates !== false && isServerComponent(ir)) return
  const found = firstNonJavaScript(code)
  if (found === null) return
  const problem =
    found.severity === 'error'
      ? 'is not valid JavaScript, most often because JSX is used where the compiler cannot lower it.'
      : 'keeps JSX that only a JSX transform can compile, and may render wrongly.'
  errors.push(
    createError(ErrorCodes.UNSUPPORTED_JSX_PATTERN, ir.root.loc, {
      severity: found.severity,
      message:
        `The client JS generated for ${ir.metadata.componentName} ${problem} ` +
        `Near: ${excerptAt(code, found.position)}`,
      suggestion: {
        message:
          'Keep JSX in child position: render a list as its own {items.map(...)} child, ' +
          'test the source data ({items.length ? ...}) rather than the rendered JSX, ' +
          'and move other JSX-producing callbacks into a component.',
      },
    }),
  )
}
