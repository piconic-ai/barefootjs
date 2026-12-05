/**
 * What a server component may not contain.
 *
 * A server component (`isServerOnlyComponent`) never runs in the browser:
 * it ships no client JS and serializes no props. Constructs that only do
 * anything in the browser would then fail without a word, so each is
 * refused here with the way out in the message. The compiler runs this
 * once per component, right after the IR is built.
 */

import path from 'node:path'
import { fileHasUseClientDirective, resolveRelativeImportToFile } from './analyzer.ts'
import { createError, ErrorCodes } from './errors.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import { walkIR } from './ir-to-client-js/walker.ts'
import type { TemplateAdapter } from './adapters/interface.ts'
import { isServerOnlyComponent } from './server-component.ts'
import type { CompilerError, ComponentIR, IRComponent, IRElement, IRMetadata, IRProp, SourceLocation } from './types.ts'

const USE_CLIENT_FILE = 'Or add "use client" to this file: its props then go to the browser.'

/** Push one diagnostic per construct of `ir` that needs the browser. A no-op unless `ir` stays on the server for `adapter`. */
export function checkServerComponentBoundary(
  ir: ComponentIR,
  adapter: Pick<TemplateAdapter, 'emitsTemplates' | 'serverComponentsStayOnServer'>,
  filePath: string,
  errors: CompilerError[],
): void {
  if (!isServerOnlyComponent(ir, adapter)) return
  const name = ir.metadata.componentName
  const clientChildren = importedClientComponents(ir.metadata, filePath)
  const functionNames = localFunctionNames(ir.metadata)

  const refuseClientOnly = (clientOnly: boolean | undefined, loc: SourceLocation): void => {
    if (clientOnly) errors.push(clientMarkerError(name, loc))
  }

  walkIR<null>(ir.root, null, {
    element: ({ node, descend }) => {
      for (const error of elementErrors(node, name)) errors.push(error)
      // The form-control lowering defers `value` on its own; the author wrote no marker.
      for (const attr of node.attrs) refuseClientOnly(attr.clientOnly && !attr.formValueLowered, attr.loc)
      descend()
    },
    expression: ({ node }) => refuseClientOnly(node.clientOnly, node.loc),
    conditional: ({ node, descend }) => {
      refuseClientOnly(node.clientOnly, node.loc)
      descend()
    },
    loop: ({ node, descend }) => {
      refuseClientOnly(node.clientOnly, node.loc)
      descend()
    },
    component: ({ node, descend, descendJsxChildren }) => {
      for (const prop of node.props) refuseClientOnly(prop.clientOnly, prop.loc)
      if (clientChildren.has(node.name)) {
        for (const prop of node.props) {
          if (isFunctionProp(prop, functionNames)) errors.push(functionPropError(name, node, prop))
        }
      }
      descend()
      descendJsxChildren()
    },
    provider: ({ node, descend }) => {
      errors.push(
        createError(ErrorCodes.SERVER_COMPONENT_CONTEXT_PROVIDER, node.loc, {
          message:
            `'${name}' has no "use client" directive, so the value of <${node.contextName}.Provider> never reaches the browser: ` +
            'a client component below it would read the context default after hydration.',
          suggestion: {
            message:
              `Move the provider into a "use client" component that takes the value as a prop and renders its children, and use that component here. ${USE_CLIENT_FILE}`,
          },
        }),
      )
      descend()
    },
  })
}

function elementErrors(node: IRElement, name: string): CompilerError[] {
  const errors: CompilerError[] = []
  for (const event of node.events) {
    const attr = event.originalAttr ?? `on:${event.name}`
    errors.push(
      createError(ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER, event.loc, {
        message:
          `'${name}' has no "use client" directive, so the '${attr}' handler on <${node.tag}> would never be attached: a server component ships no JavaScript.`,
        suggestion: {
          message: `Move the <${node.tag}> element and its handler into a "use client" component. ${USE_CLIENT_FILE}`,
        },
      }),
    )
  }
  if (node.ref !== null) {
    errors.push(
      createError(ErrorCodes.SERVER_COMPONENT_EVENT_HANDLER, node.loc, {
        message:
          `'${name}' has no "use client" directive, so the 'ref' on <${node.tag}> would never be called: a server component ships no JavaScript.`,
        suggestion: {
          message: `Move the <${node.tag}> element and its ref into a "use client" component. ${USE_CLIENT_FILE}`,
        },
      }),
    )
  }
  return errors
}

function clientMarkerError(name: string, loc: SourceLocation): CompilerError {
  return createError(ErrorCodes.SERVER_COMPONENT_CLIENT_MARKER, loc, {
    message:
      `'${name}' has no "use client" directive, so an expression marked /* @client */ would never be evaluated: a server component ships no JavaScript.`,
    suggestion: {
      message: `Move the expression into a "use client" component. ${USE_CLIENT_FILE}`,
    },
  })
}

function functionPropError(name: string, child: IRComponent, prop: IRProp): CompilerError {
  return createError(ErrorCodes.SERVER_COMPONENT_FUNCTION_PROP, prop.loc, {
    message:
      `'${name}' has no "use client" directive, so it cannot pass the function '${prop.name}' to the client component <${child.name}>: ` +
      'a function cannot be sent to the browser, and the values it reads would have to be.',
    suggestion: {
      message:
        `Pass the values the function needs as props and define the function inside <${child.name}>, ` +
        `or wrap <${child.name}> in a small "use client" component that defines it. ${USE_CLIENT_FILE}`,
    },
  })
}

/**
 * The tags of `metadata`'s file that name a `"use client"` component: a
 * relative import whose file carries the directive. An aliased or package
 * import is not resolved here, so a function passed to such a child is not
 * reported at compile time.
 */
function importedClientComponents(metadata: IRMetadata, filePath: string): Set<string> {
  const names = new Set<string>()
  if (!path.isAbsolute(filePath)) return names
  for (const imp of metadata.imports) {
    if (imp.isTypeOnly) continue
    if (!imp.source.startsWith('./') && !imp.source.startsWith('../')) continue
    const resolved = resolveRelativeImportToFile(imp.source, filePath)
    if (!resolved || !fileHasUseClientDirective(resolved)) continue
    for (const spec of imp.specifiers) {
      if (!spec.isNamespace) names.add(spec.alias ?? spec.name)
    }
  }
  return names
}

/** Component-scope and module-scope names bound to a function. */
function localFunctionNames(metadata: IRMetadata): Set<string> {
  const names = new Set<string>()
  for (const fn of metadata.localFunctions) names.add(fn.name)
  for (const constant of metadata.localConstants) {
    if (constant.parsed?.kind === 'arrow') names.add(constant.name)
  }
  return names
}

/**
 * Whether `prop` hands the child a function: an `on*` handler name, an
 * arrow written in place, or a bare read of a local function.
 */
function isFunctionProp(prop: IRProp, functionNames: ReadonlySet<string>): boolean {
  if (prop.value.kind !== 'expression') return false
  if (isEventHandlerName(prop.name)) return true
  const parsed = prop.value.parsed
  if (!parsed) return false
  if (parsed.kind === 'arrow') return true
  return parsed.kind === 'identifier' && functionNames.has(parsed.name)
}
