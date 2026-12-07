/**
 * BarefootJS Test Adapter
 *
 * A minimal adapter for testing purposes.
 * Generates simple JSX output without framework-specific features.
 */

import ts from 'typescript'
import type {
  ComponentIR,
  IRNode,
  IRElement,
  IRText,
  IRExpression,
  IRConditional,
  IRLoop,
  IRComponent,
  IRFragment,
  ParamInfo,
} from '../types.ts'
import type { AdapterOutput, TemplateSections } from './interface.ts'
import { type JsxAdapterConfig, JsxAdapter } from './jsx-adapter.ts'
import { rewriteImportsForTemplate } from './template-imports.ts'
import { propsDestructureBinding } from '../props-binding.ts'
import { isSlotDerivedScopeId } from '@barefootjs/shared'

/**
 * The generated test of whether `__bfScope` is a slot-derived scope id (the
 * parent passes event handlers through it). Emits the shared helper's own
 * source, so the generated code and the client runtime decide it the same way.
 */
const SLOT_SCOPE_TEST = `(${isSlotDerivedScopeId.toString()})(__bfScope || '')`

export class TestAdapter extends JsxAdapter {
  name = 'test'
  extension = '.test.tsx'

  protected jsxConfig: JsxAdapterConfig = { preserveTypes: false }

  generate(ir: ComponentIR): AdapterOutput {
    this.componentName = ir.metadata.componentName

    const imports = this.generateImports(ir)
    const moduleConstants = this.generateModuleScopeDeclarations(ir)
    const types = this.generateTypes(ir)
    const component = this.generateComponent(ir)

    const defaultExport = ir.metadata.hasDefaultExport
      ? `\nexport default ${this.componentName}`
      : ''

    const sections: TemplateSections = {
      imports,
      types: types || '',
      component,
      defaultExport,
      moduleConstants,
      moduleConstantsIncludeExports: true,
    }

    // Assemble template for backward compat
    const template = [imports, moduleConstants, types, component].filter(Boolean).join('\n\n') + defaultExport

    return {
      template,
      sections,
      types: types || undefined,
      extension: this.extension,
    }
  }

  private generateImports(ir: ComponentIR): string {
    const lines: string[] = []

    // TestAdapter has no client shim, so client-side packages are dropped.
    const templateImports = rewriteImportsForTemplate(
      ir.metadata.templateImports,
      undefined,
    )
    for (const imp of templateImports) {
      if (imp.specifiers.length === 0) {
        if (!imp.isTypeOnly) {
          lines.push(`import '${imp.source}'`)
        }
        continue
      }
      if (imp.isTypeOnly) {
        lines.push(`import type ${this.formatImportSpecifiers(imp.specifiers)} from '${imp.source}'`)
      } else {
        lines.push(`import ${this.formatImportSpecifiers(imp.specifiers)} from '${imp.source}'`)
      }
    }

    return lines.join('\n')
  }

  generateTypes(ir: ComponentIR): string | null {
    const lines: string[] = []

    // Source type declarations are emitted once at module scope by
    // `generateModuleScopeDeclarations` (#2570) — only the synthesized
    // hydration alias is per-component.

    // Only generate PropsWithHydration when destructured-props pattern uses it
    const propsTypeName = ir.metadata.propsType?.raw
    if (propsTypeName && !ir.metadata.propsObjectName) {
      lines.push('')
      lines.push(`type ${this.componentName}PropsWithHydration = ${propsTypeName} & {`)
      lines.push('  __instanceId?: string')
      lines.push('  __bfScope?: string')
      lines.push('}')
    }

    return lines.length > 0 ? lines.join('\n') : null
  }

  private generateComponent(ir: ComponentIR): string {
    const name = ir.metadata.componentName
    const propsTypeName = ir.metadata.propsType?.raw
    const hasClientInteractivity = ir.metadata.signals.length > 0 ||
      ir.metadata.memos.length > 0

    const typeAnnotation = propsTypeName
      ? `: ${name}PropsWithHydration`
      : ': { __instanceId?: string; __bfScope?: string }'

    const jsxBody = this.renderNode(ir.root)
    const signalInits = this.generateSignalInitializers(ir, jsxBody)

    // Determine which hydration params are used in the generated body
    // Include the scopeId line content for accurate reference checking
    const scopeIdLine = hasClientInteractivity
      ? `(${SLOT_SCOPE_TEST} ? __bfScope : null) || __instanceId`
      : `__bfScope || __instanceId`
    const bodyRefText = [jsxBody, signalInits, scopeIdLine].join('\n')
    const bfScopeAlias = /\b__bfScope\b/.test(bodyRefText) ? '__bfScope' : '__bfScope: _bfScope'

    // `key: local` rename-aware bindings, shared with the Hono SSR
    // destructure — one renderer, zero drift (`propsDestructureBinding`).
    const propsParams = ir.metadata.propsParams
      .map((p: ParamInfo) => propsDestructureBinding(p))
      .join(', ')

    const restPropsName = ir.metadata.restPropsName
    const hydrationProps = `__instanceId, ${bfScopeAlias}`
    const parts: string[] = []
    if (propsParams) {
      parts.push(propsParams)
    }
    parts.push(hydrationProps)
    if (restPropsName) {
      parts.push(`...${restPropsName}`)
    }
    const fullPropsDestructure = `{ ${parts.join(', ')} }`

    // Default the props param to `{}` when the component has no required
    // props, so a bare no-arg call (`Foo()`) doesn't crash on destructuring
    // `undefined`. This is what makes a JSX-returning arrow hoisted from an
    // object-literal value (e.g. `THEME_LOGOS[id]()`) renderable at SSR
    // (#1663). `hasRequiredProps` ignores props that carry a destructuring
    // default, but the declared props type may still mark that field
    // required — so a bare `= {}` would fail `tsc` ("Property 'x' is missing
    // in type '{}'..."). Assert the default to the param's own annotated type
    // (`{} as T`); the destructuring defaults supply the values at runtime.
    const hasRequiredProps = ir.metadata.propsParams.some(
      (p: ParamInfo) => !p.optional && p.defaultValue === undefined && !p.isRest,
    )
    const propsTypeExpr = typeAnnotation.replace(/^:\s*/, '')
    const noArgDefault = hasRequiredProps ? '' : ` = {} as ${propsTypeExpr}`

    const lines: string[] = []
    // Module-export keyword belongs to the adapter: it knows the target language
    // and whether the source declared the component as exported.
    const exportPrefix = ir.metadata.isExported === false ? '' : 'export '
    // Carry the source component's own generic type parameters, if any
    // (mirrors `HonoAdapter` — see `IRMetadata.typeParameters`'s docstring).
    const typeParameters = ir.metadata.typeParameters ?? ''
    lines.push(`${exportPrefix}function ${name}${typeParameters}(${fullPropsDestructure}${typeAnnotation}${noArgDefault}) {`)

    // Generate scope ID
    if (hasClientInteractivity) {
      // Interactive components: use __bfScope if it contains _sN (means parent passes event handlers)
      // Otherwise, generate unique ID for independent hydration
      lines.push(`  const __scopeId = (${SLOT_SCOPE_TEST} ? __bfScope : null) || __instanceId || \`${name}_\${Math.random().toString(36).slice(2, 8)}\``)
    } else {
      // Non-interactive components can inherit parent's scope or use fallback
      lines.push(`  const __scopeId = __bfScope || __instanceId || \`${name}_\${Math.random().toString(36).slice(2, 8)}\``)
    }

    if (signalInits) {
      lines.push(signalInits)
    }

    lines.push('')
    lines.push(`  return (`)
    lines.push(`    ${jsxBody}`)
    lines.push(`  )`)
    lines.push(`}`)

    return lines.join('\n')
  }

  renderNode(node: IRNode): string {
    switch (node.type) {
      case 'element':
        return this.renderElement(node)
      case 'text':
        return (node as IRText).value
      case 'expression':
        return this.renderExpression(node)
      case 'conditional':
        return this.renderConditional(node)
      case 'loop':
        return this.renderLoop(node)
      case 'component':
        return this.renderComponent(node)
      case 'fragment':
        return this.renderFragment(node as IRFragment)
      case 'slot':
        return '{children}'
      default:
        return ''
    }
  }

  renderElement(element: IRElement): string {
    const tag = element.tag
    const attrs = this.renderAttributes(element)
    const children = this.renderChildren(element.children)

    let hydrationAttrs = ''
    if (element.needsScope) {
      hydrationAttrs += ' bf-s={__scopeId}'
    }
    if (element.slotId) {
      hydrationAttrs += ` bf="${element.slotId}"`
    }

    if (children) {
      return `<${tag}${attrs}${hydrationAttrs}>${children}</${tag}>`
    } else {
      return `<${tag}${attrs}${hydrationAttrs} />`
    }
  }

  renderExpression(expr: IRExpression): string {
    if (expr.expr === 'null' || expr.expr === 'undefined') {
      return 'null'
    }
    if (expr.reactive && expr.slotId) {
      return `{bfText("${expr.slotId}")}{${expr.expr}}{bfTextEnd()}`
    }
    return `{${expr.expr}}`
  }

  renderConditional(cond: IRConditional): string {
    const whenTrue = this.renderNodeRaw(cond.whenTrue)
    let whenFalse = this.renderNodeRaw(cond.whenFalse)

    if (!whenFalse || whenFalse === '' || whenFalse === 'null') {
      whenFalse = 'null'
    }

    return `{${cond.condition} ? ${whenTrue} : ${whenFalse}}`
  }

  renderLoop(loop: IRLoop): string {
    const indexParam = loop.index ? `, ${loop.index}` : ''
    const children = this.renderChildren(loop.children)
    // Wrap with fragment when children start with `{` so the arrow body isn't
    // parsed as a block statement (matches hono-adapter behavior).
    const safeChildren = children.startsWith('{') ? `<>${children}</>` : children

    // A `.map()` callback preamble (a Stage-2 value-only `const`, or a Stage-3
    // arbitrary array-builder) runs verbatim in the block body. Use the typed
    // carrier so raw JSX leaves stay intact for the JSX runtime; `{out}`-style
    // element-array children render natively. (Without this the preamble was
    // dropped and its identifiers rendered unbound.)
    const preamble = loop.preamble?.ssrText
    if (preamble) {
      return `{${loop.array}.map((${loop.param}${indexParam}) => { ${preamble} return ${safeChildren} })}`
    }

    return `{${loop.array}.map((${loop.param}${indexParam}) => ${safeChildren})}`
  }

  renderComponent(comp: IRComponent): string {
    const props = this.renderComponentProps(comp)
    const children = this.renderChildren(comp.children)

    const scopeAttr = ' __bfScope={__scopeId}'

    if (children) {
      return `<${comp.name}${props}${scopeAttr}>${children}</${comp.name}>`
    } else {
      return `<${comp.name}${props}${scopeAttr} />`
    }
  }

  private renderFragment(fragment: IRFragment): string {
    const children = this.renderChildren(fragment.children)
    return `<>${children}</>`
  }

  private renderAttributes(element: IRElement): string {
    const parts: string[] = []

    for (const attr of element.attrs) {
      const attrName = attr.name === 'class' ? 'className' : attr.name

      switch (attr.value.kind) {
        case 'spread':
          parts.push(`{...${attr.value.expr}}`)
          break
        case 'boolean-attr':
          parts.push(attrName)
          break
        case 'expression':
          parts.push(`${attrName}={${attr.value.expr}}`)
          break
        case 'template':
          parts.push(`${attrName}={${this.flattenTemplate(attr.value)}}`)
          break
        case 'literal':
          parts.push(`${attrName}="${attr.value.value}"`)
          break
        case 'boolean-shorthand':
        case 'jsx-children':
          // Not legal on intrinsic elements; emit nothing.
          break
      }
    }

    for (const event of element.events) {
      const handlerName = event.originalAttr ?? `on${event.name.charAt(0).toUpperCase()}${event.name.slice(1)}`
      parts.push(`${handlerName}={() => {}}`)
    }

    return parts.length > 0 ? ' ' + parts.join(' ') : ''
  }

  private flattenTemplate(value: { kind: string }): string {
    // Simple stringifier for `template`-kind values; tests only need a
    // recognisable JSX shape, not byte-exact reproduction.
    const v = value as { kind: 'template'; parts: import('../types.ts').IRTemplatePart[] }
    return this.renderTemplatePartsAsJs(v.parts)
  }

  private renderComponentProps(comp: IRComponent): string {
    const parts: string[] = []

    for (const prop of comp.props) {
      switch (prop.value.kind) {
        case 'jsx-children': {
          const rendered = prop.value.children.map(c => this.renderNode(c)).join('')
          parts.push(`${prop.name}={<>${rendered}</>}`)
          break
        }
        case 'spread':
          parts.push(`{...${prop.value.expr}}`)
          break
        case 'expression':
          parts.push(`${prop.name}={${prop.value.expr}}`)
          break
        case 'template':
          parts.push(`${prop.name}={${this.flattenTemplate(prop.value)}}`)
          break
        case 'boolean-shorthand':
          parts.push(prop.name)
          break
        case 'literal':
          parts.push(`${prop.name}="${prop.value.value}"`)
          break
        case 'boolean-attr':
          // Element-only variant; component props use boolean-shorthand.
          parts.push(prop.name)
          break
      }
    }

    return parts.length > 0 ? ' ' + parts.join(' ') : ''
  }
}

export const testAdapter = new TestAdapter()
