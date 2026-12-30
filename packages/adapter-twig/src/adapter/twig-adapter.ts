/**
 * BarefootJS Twig (PHP) Template Adapter
 *
 * Generates Twig template files (.twig) from BarefootJS IR.
 *
 * Near-mechanical port of the Jinja2 adapter
 * (packages/adapter-jinja/src/adapter/jinja-adapter.ts) — itself a
 * near-mechanical port of the Text::Xslate (Kolon) adapter — from Jinja2
 * syntax to Twig syntax. The expression-lowering PIPELINE (JS → scalar
 * values / `bf.helper(...)` calls) is shared in spirit across all three; the
 * surrounding template syntax differs:
 *
 *   Jinja `{{ EXPR }}`                     → Twig `{{ EXPR }}`                    (same; HTML-escaped)
 *   Jinja `{{ EXPR | safe }}`              → Twig `{{ EXPR | raw }}`              (raw)
 *   Jinja `bf.method(args)`                → Twig `bf.method(args)`               (same; Twig resolves `foo.bar(...)` to method `bar` directly)
 *   Jinja `name`                           → Twig `name`                          (same)
 *   Jinja `{% if C %}A{% elif D %}B{% else %}E{% endif %}` → Twig `{% if C %}A{% elseif D %}B{% else %}E{% endif %}` (`elif` → `elseif`)
 *   Jinja `{% for item in arr %}…{% endfor %}` → Twig (same)
 *   Jinja `{% set x = e %}`                → Twig (same)
 *   Jinja `{'k': v}` dict literal          → Twig `{'k': v}` hash literal (ALWAYS quoted key — see `lib/twig-naming.ts`)
 *   Jinja `~` concat                       → Twig `~` concat (same; every non-literal operand still routes `bf.string(...)`)
 *   Jinja `(a if t else b)` ternary        → Twig `(t ? a : b)` (Twig has no `X if T else Y` form — see `expr/emitters.ts`'s file header, divergence 1)
 *   Jinja `(l if (l is defined and l is not none) else r)` (`??`) → Twig `((l)|bf_js_nullish((__bf_lazy) => r))` — the runtime's nullish test, never Twig's own `??` (see divergence 3 below)
 *   Jinja `==`/`!=` (for `===`/`!==`)      → Twig `bf.eq(l, r)` / `bf.neq(l, r)` — **NEVER** Twig's own `==`/`!=` (see divergence 4 below)
 *   Jinja macro children capture          → Twig `{% set NAME %}…{% endset %}` set-block (same construct; see "Children capture" below)
 *
 * The render Twig `Environment` this adapter's output assumes:
 * `FilesystemLoader`, `autoescape: 'html'`, `strict_variables: false`. Note
 * Twig's default `htmlspecialchars`-based escaper emits `&quot;`/`&#039;`
 * for `"`/`'`, where Perl/Go/markupsafe emit the numeric forms
 * `&#34;`/`&#39;` — a byte-form difference the PHP runtime side canonicalizes
 * at the conformance-harness layer rather than a custom Twig escaper (see
 * `packages/adapter-twig/php/`); this adapter's own HTML-attribute escaping
 * for STATIC text it inlines directly (`escapeAttrText`, e.g. `style="..."`
 * literal segments) still emits the numeric forms for parity with the other
 * adapters' static-text escaping. JS `undefined` is the runtime's
 * `Barefoot\Undefined` (`bf.undefined()`, #3848 U6), which every declared
 * prop the caller omits is seeded with; `strict_variables: false` keeps a
 * var Twig never received from raising (it reads as `null`). Templates
 * are named `<snake_case_component>.twig` (same convention as Jinja's
 * `.jinja` files).
 *
 * **Whitespace policy.** Twig's lexer strips the newline immediately after a
 * `{% … %}` block tag by default (Jinja's `trim_blocks=True`, built in, not
 * configurable off in a way this adapter's output depends on) but has NO
 * `lstrip_blocks` equivalent — leading whitespace/indentation BEFORE a block
 * tag on its own line leaks verbatim into the rendered output (verified
 * empirically against Twig 3.x: a block tag preceded by two spaces of
 * indentation reproduces those two spaces in the render). This adapter's
 * control-tag emission was ALREADY flush-left with no leading indentation
 * before this port started (every `{% … %}` line here is built via
 * `lines.push('{% … %}')` / plain template-string concatenation, never
 * prefixed with spaces) — the SAME structural convention the Jinja port
 * uses. So the single uniform policy is: **emit every control tag at column
 * 0 of its own source line, exactly as the Jinja adapter already does; never
 * introduce leading indentation before `{%`.** No `{%-`/`-%}` whitespace-
 * control modifiers are needed anywhere in this adapter, since the "leak"
 * failure mode the dash-modifiers would guard against never arises when
 * indentation is never emitted in the first place.
 *
 * Divergences beyond the syntax table above (all uniform, not per-fixture —
 * see the individual definition sites for the full rationale):
 *
 *   1. **JS truthiness** (`@barefootjs/jsx`'s `adapters/boolean-result.ts`, `expr/emitters.ts`'s
 *      `truthyTest`, this file's `convertConditionToTwig`). PHP's `''` /
 *      `'0'` / `0` / `[]` / `null` are falsy; JS's `'0'` and `[]`/`{}` are
 *      truthy. Every condition-TEST position (an `{% if %}` / `{% elseif %}`
 *      test, a ternary test, the left operand of `&&`/`||`) routes through
 *      `bf.truthy(...)` unless it is structurally already boolean-shaped.
 *   2. **Stringification** (`bf.string`, applied at every text/attribute
 *      interpolation position). PHP's `(string)` cast diverges from JS
 *      `String(x)`: `(string) true` == `"1"` (not `"true"`), `(string) null`
 *      == `""` (coincidentally matches JS here), and float formatting
 *      differs. Twig's `~` concatenation operator calls PHP's string
 *      coercion internally, so — exactly like the Jinja port — EVERY
 *      text/attribute-position value (not already boolean-routed) is routed
 *      through `bf.string(...)` before it reaches Twig's own
 *      escaping/concat machinery, not just values that "look" non-string.
 *   3. **Every nil test is the runtime's.** JS `undefined` is the runtime's
 *      `Barefoot\Undefined` object (#3848 U6), which Twig's own `??`,
 *      `is null` and `is defined` read as a value, so the LOGICAL `??`
 *      lowering is the runtime's `bf_js_nullish` filter (`expr/emitters.ts`'s
 *      `logical`), the nullable-optional-prop attribute-OMISSION rule in
 *      `elementAttrEmitter` below tests `not bf.is_nullish(v)`, and the
 *      `passed` fallback `not bf.is_undefined(v)`.
 *   4. **`===`/`!==` route through `bf.eq`/`bf.neq`, NEVER Twig's own
 *      `==`/`!=`.** This is a NEW divergence the Jinja/Kolon ports didn't
 *      have (Python/Perl's `==` already compares strings and numbers
 *      correctly for this adapter's purposes). Twig's `==` compiles to PHP's
 *      loose `==` (`'1' == 1` is `true` — wrong for JS strict equality), and
 *      Twig's `is same as` test (PHP `===`) is wrong the OTHER direction
 *      (`1 === 1.0` is `false` in PHP; JS has one number type, so
 *      `1 === 1.0` is `true`). `bf.eq`/`bf.neq` is the ONE shared
 *      JS-strict-equality implementation (mirrored by the PHP Evaluator's
 *      `_strict_eq`), so this adapter emits it unconditionally for
 *      `===`/`!==` — see `expr/emitters.ts`'s file header for the full
 *      rationale.
 *   5. **No Twig lambda** (`expr/emitters.ts` header, divergence 5). Kolon's
 *      `-> $x { … }` lambda has no Twig equivalent, same as it has no Jinja
 *      equivalent. This adapter uses ONE mechanism for every higher-order
 *      callback (the evaluator-JSON `*_eval` payload); an unserializable
 *      predicate surfaces `BF101` instead of a lambda fallback. `.sort`'s
 *      non-lambda STRUCTURED fallback (`bf.sort` with a `{keys: […]}`
 *      descriptor) is unaffected and ports unchanged.
 *   6. **Children/fallback capture via `{% set %}...{% endset %}`, never a
 *      macro.** Every set-block capture site in this adapter (`renderComponent`'s
 *      children forward, `renderAsync`'s fallback) is invoked immediately, in
 *      place, with zero arguments — never reused elsewhere or invoked lazily
 *      with different arguments. Twig's set-block (`{% set NAME %}…{% endset %}`)
 *      captures exactly that shape as a `Markup` string (verified empirically:
 *      under `autoescape: 'html'`, `{{ NAME }}` referencing a captured
 *      set-block does NOT re-escape its already-escaped content) with no
 *      macro indirection needed; the captured name is referenced bare
 *      (`NAME`, not `NAME()`) everywhere.
 *   7. **Reserved-word identifier mangling** (`lib/twig-naming.ts`). Every
 *      bare Twig variable reference / `{% set %}` target is passed through
 *      `twigIdent()`; the PHP runtime must apply the IDENTICAL mangling when
 *      it builds the per-render template-var array (so a prop literally
 *      named e.g. `if` is threaded through as template var `'if_'` on both
 *      sides). Hash-LITERAL keys are a separate, unconditional concern — see
 *      `twigHashKey`'s docstring for why they are always quoted (unlike
 *      Kolon's bareword-key sugar).
 *   8. **In-template signal/memo self-reference seeding is NOT skipped**
 *      (`memo/seed.ts`'s file header) — Twig's `{% set x = x + 1 %}` safely
 *      resolves the right-hand `x` from the enclosing scope (verified
 *      empirically, same as Jinja), unlike Kolon's `my`-shadowing hazard, so
 *      a same-name prop-derived signal/memo IS seeded in-template here.
 *   9. **`Record[key]` lookup has no `.get(key, default)` equivalent.**
 *      Jinja dicts expose a Python-style `.get(key, default)` method; Twig
 *      hashes do NOT (verified empirically: calling `.get('a')` on an inline
 *      Twig hash literal silently resolves to `null` under
 *      `strict_variables: false`, never the value). The `${MAP[KEY]}`
 *      template-literal lookup part (`convertTemplateLiteralPartsToTwig`)
 *      therefore lowers to `bf.string(bf.index({...}, keyExpr))` instead —
 *      the runtime's JS `MAP[KEY]` reads a miss as `undefined`, which
 *      `bf.string` prints as the same "empty string when no case matches"
 *      default `.get(key, '')` gave the Jinja port.
 */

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
  IRSlot,
  IRIfStatement,
  IRProvider,
  IRAsync,
  IRProp,
  IRScopeUnit,
  AttrValue,
  IRTemplatePart,
  TypeInfo,
  TemplatePrimitiveRegistry,
} from '@barefootjs/jsx'
import {
  bareAttrMarkup,
  DslTemplateAdapter,
  type IRNodeEmitter,
  type EmitIRNode,
  type AttrValueEmitter,
  parseExpression,
  stringifyParsedExpr,
  exprToString,
  lowerProviderMember,
  providerObjectMembers,
  planStyleObject,
  type ExpressionAttr,
  isSupported,
  isSupportedValue,
  emitParsedExpr,
  emitIRNode,
  emitAttrValue,
  parseRecordIndexAccess,
  extractArrowBodyExpression,
  collectContextConsumers,
  isLowerableLoopDestructure,
  unitOpenedByElement,
  type ContextConsumer,
  lookupStaticRecordLiteral,
  spellStaticConstMember,
  lookupLiteralConst,
  childTemplateName,
  isEmptyComponentProps,
  isBooleanTypedPropRef,
  planAttrExpression,
  loopHeaderTargets,
  savedLoopBindings,
  spellDestructureLocals,
  spellFilteredRow,
  spellSortedSource,
  type DestructureSpelling,
  type LoopRefusalSpelling,
  planSpreadAttr,
  planComponentProps,
  spellComponentProps,
  rootPropReadName,
  isRootPropsObject,
  attrValueMayBeNullish,
  isAriaBooleanAttr,
  isBooleanResultExpr,
  planTest,
  planTestOfSource,
  isExplicitStringCall,
  hasClientInteractivity,
  containsComponentCall,
  renderElementShell, rawTextPartList, rawTextChildError,
  renderFragmentScope,
  renderDangerousInnerHtml,
  type ElementShellSpelling,
  inlineChildPropConst,
  inlineComputedConstAttr,
  inlineComputedConsts,
  escapeBraceDelimiters,
} from '@barefootjs/jsx'
import type { ParsedExpr, PrimitivePlan, BindingScope } from '@barefootjs/jsx'
import { callbackMarkEntry, callUnitTwig, markCallbackProps, mayBeUnnamed, placementEntries, scopeHead, unitTwig, type EnclosingUnit } from './scope-placement.ts'
import { isOpaqueLocalAccessorName } from '@barefootjs/jsx'
import { BF_SLOT, BF_COND, escapeHtml } from '@barefootjs/shared'

import type { TwigRenderCtx } from './lib/types.ts'
import { TWIG_PRIMITIVE_EMIT_MAP } from './lib/constants.ts'
import { twigHashKey, twigIdent, twigStringLiteral, twigLoopBindingAccessor } from './lib/twig-naming.ts'
import { renderSortMethod, EVAL_SPELLING } from './expr/array-method.ts'
import { staticValueToTwig } from './lib/static-value.ts'
import { TwigFilterEmitter, TwigTopLevelEmitter, truthyTest, CALLBACK_LOWERING, NATIVE_SAFE, numberLiteral } from './expr/emitters.ts'
import type { TwigEmitContext, TwigSpreadContext, TwigMemoContext } from './emit-context.ts'
import {
  conditionalSpreadToTwig,
  objectLiteralExprToTwigDict,
} from './spread/spread-codegen.ts'
import {
  generateContextConsumerSeed,
  generateDerivedMemoSeed,
} from './memo/seed.ts'
import { collectStringValueNames } from './props/prop-classes.ts'

export type { TwigAdapterOptions } from './lib/types.ts'
import type { TwigAdapterOptions } from './lib/types.ts'

/** How a lowered loop destructure binding reads off the row item. */
const DESTRUCTURE_SPELLING: DestructureSpelling = {
  accessor: twigLoopBindingAccessor,
  length: (parent) => `bf.length(${parent})`,
  slice: (parent, from) => `bf.slice(${parent}, ${from}, bf.undefined())`,
  omit: (parent, keys) => `bf.omit(${parent}, [${keys.map((k) => twigStringLiteral(k)).join(', ')}])`,
}

/** The wording of the loop refusals the plan decides (BF104 / BF101). */
const LOOP_REFUSALS: LoopRefusalSpelling = {
  destructureMessage: (param) =>
    `Loop callback uses a destructure pattern (\`${param}\`) that the Twig adapter cannot lower — e.g. an object-rest binding used as a bare value, a \`.filter().map(destructure)\` chain, or a reserved \`__bf_\`-prefixed binding name.`,
  destructureSuggestion:
    `Options:\n` +
    `  1. Read the rest binding via member access (\`rest.flag\`) or spread it onto the element (\`{...rest}\`) instead of using it as a bare value.\n` +
    `  2. Mark the loop position as @client-only so the destructure runs in JS on the client.\n` +
    `  3. Move the loop into a primitive that the adapter registers explicitly.`,
  unresolvableConst: 'Twig',
}

/**
 * The `TwigAdapter` template adapter. Pass an instance as the `adapter` option of `@barefootjs/vite`.
 *
 * @since 0.18.0
 * @stability alpha
 */
export class TwigAdapter extends DslTemplateAdapter implements IRNodeEmitter<TwigRenderCtx> {
  name = 'twig'
  /** A no-directive component is server output only; its client children are their own roots (#4100). */
  override serverComponentsStayOnServer = true

  extension = '.twig'
  templatesPerComponent = true

  /**
   * Identifier-path callees the Twig runtime can render in template scope.
   * The relocate pass consults this map to mark matching calls as
   * template-safe; the SSR template emitter substitutes the JS call with the
   * registered `bf.NAME(...)` helper invocation.
   */
  templatePrimitives: TemplatePrimitiveRegistry = TWIG_PRIMITIVE_EMIT_MAP

  private options: Required<TwigAdapterOptions>
  /** Names bound at template level (signals, memos, props, local constants):
   * a loop that binds one with `{% set %}` saves and restores it (#3391). */
  private templateLevelNames: Set<string> = new Set()

  constructor(options: TwigAdapterOptions = {}) {
    super()
    this.options = {
      clientJsBasePath: options.clientJsBasePath ?? '/static/components/',
      barefootJsPath: options.barefootJsPath ?? '/static/components/barefoot.js',
    }
  }

  protected readonly loopChildDiagnosticName = 'Twig'
  // Two source names that Twig's renaming of reserved names turns into one
  // template variable would read the same value (#3404).
  protected override readonly templateIdentifierSpelling = { ident: twigIdent, label: 'Twig' }

  /**
   * Names (signal getters + props) whose value is a string. Carried for
   * parity with the Perl-family adapters (Mojo needs it for `eq`/`ne`
   * selection); the Twig emitters don't consume it — `===`/`!==` always
   * routes through `bf.eq`/`bf.neq` regardless of operand type (see
   * `twig-adapter.ts`'s file header, divergence 4).
   */
  protected stringValueNamesFor(ir: ComponentIR): Set<string> {
    return collectStringValueNames(ir)
  }

  protected override resetAdapterState(ir: ComponentIR): void {
    this.templateLevelNames = new Set([
      ...ir.metadata.signals.map(sig => sig.getter),
      ...ir.metadata.memos.map(m => m.name),
      ...ir.metadata.propsParams.map(p => p.name),
      ...(ir.metadata.localConstants ?? []).map(c => c.name),
    ])
    this.functionNames = new Set([
      ...ir.metadata.localFunctions.map(fn => fn.name),
      ...ir.metadata.localConstants.filter(c => c.parsed?.kind === 'arrow').map(c => c.name),
      ...ir.metadata.signals.flatMap(signal => (signal.setter ? [signal.setter] : [])),
    ])
    this.rootVaries = ir.metadata.scopeUnits?.rootVaries === true
    this.enclosingUnits = []
    this.unitLocalCounter = 0
  }

  protected contextConsumerSeed(ir: ComponentIR): string {
    return generateContextConsumerSeed(ir)
  }

  /**
   * The memo seeds, then the statement that names the instance (`scopeHead`):
   * after them, so a permanent key computed from a memo reads the value the
   * template computed. The name of the root's unit is fixed when the root
   * element opens one; a component whose root branches disagree names it where
   * the branch renders (`atRootUnit`).
   */
  protected derivedMemoSeed(ir: ComponentIR): string {
    const root = ir.metadata.scopeUnits?.root
    const own = root ? unitTwig(root, value => this.attrValueTwig(value)) : null
    return generateDerivedMemoSeed(this.memoCtx, ir, this.serverValueSettlements) + scopeHead(ir.metadata.componentName, !this.serverOnly, own)
  }

  /** An attribute value as a Twig expression: a permanent key that is computed at render (`unitTwig`). */
  private attrValueTwig(value: AttrValue): string {
    switch (value.kind) {
      case 'literal': return twigStringLiteral(String(value.value))
      case 'template': return this.convertTemplateLiteralPartsToTwig(value.parts)
      case 'expression': return value.parts
        ? this.convertTemplateLiteralPartsToTwig(value.parts)
        : this.convertExpressionToTwig(value.expr, value.parsed)
      default: return 'null'
    }
  }

  /**
   * Names the component declares as functions (local functions, function-valued
   * consts, signal setters), which tell a call's marked `function` props apart
   * from a handler that may hold `undefined` (`placementEntries`).
   */
  private functionNames: Set<string> = new Set()
  /**
   * The units of the elements and calls being rendered that open one below the
   * component's root element, innermost first: where a call written here sits
   * (`placementEntries`).
   */
  private enclosingUnits: EnclosingUnit[] = []
  /** Names the locals that hold the units of elements with a computed key (`renderElement`). */
  private unitLocalCounter = 0
  /** The component's root branches open different units (`IRMetadata.scopeUnits.rootVaries`). */
  private rootVaries = false

  // ===========================================================================
  // Script Registration
  // ===========================================================================

  protected generateScriptRegistrations(ir: ComponentIR, scriptBaseName?: string, scriptAssets?: string[], preloadAssets?: string[]): string {
    // `scriptAssets`, when present (including `[]`), fully supersedes the
    // adapter-computed `barefootJsPath` / `clientJsBasePath` pair — see
    // `AdapterGenerateOptions.scriptAssets`. The caller (e.g. the Vite
    // plugin) has already decided the exact ordered URL list, including
    // whether any script is needed at all.
    if (scriptAssets) {
      if (scriptAssets.length === 0) return ''
      const lines: string[] = []
      // `preloadAssets` is only meaningful alongside a non-empty
      // `scriptAssets` (see `AdapterGenerateOptions.preloadAssets`) — this
      // branch is only reached when that already holds. Emitted BEFORE the
      // script registrations: every preload hint must precede the script
      // tags it describes, or the hint is useless.
      if (preloadAssets && preloadAssets.length > 0) {
        preloadAssets.forEach((url, i) => {
          lines.push(`{% set _bf_pre${i} = bf.register_preload('${url}') %}`)
        })
      }
      scriptAssets.forEach((url, i) => {
        lines.push(`{% set _bf_reg${i} = bf.register_script('${url}') %}`)
      })
      lines.push('')
      return lines.join('\n')
    }

    const hasInteractivity = hasClientInteractivity(ir)
    if (!hasInteractivity) return ''

    const name = scriptBaseName ?? ir.metadata.componentName
    const runtimePath = this.options.barefootJsPath
    const clientJsPath = `${this.options.clientJsBasePath}${name}.client.js`

    // Unlike Kolon's `:` line marker (which PRINTS a bare statement's value,
    // forcing a throwaway `my` bind so `register_script`'s return value
    // doesn't leak into the HTML), Twig's `{% set %}` statement tag never
    // prints anything regardless — no throwaway-bind trick is needed here.
    // Distinct names are kept anyway for direct traceability with the Kolon
    // port (Twig has no restriction on re-`{% set %}`ing the same name).
    const lines: string[] = []
    lines.push(`{% set _bf_reg0 = bf.register_script('${runtimePath}') %}`)
    lines.push(`{% set _bf_reg1 = bf.register_script('${clientJsPath}') %}`)
    lines.push('')
    return lines.join('\n')
  }

  // ===========================================================================
  // Node Rendering
  // ===========================================================================

  /**
   * Public entry point for node rendering. Delegates to the shared
   * `IRNodeEmitter` dispatcher; per-kind logic lives in the `IRNodeEmitter`
   * methods below.
   */
  renderNode(node: IRNode): string {
    return emitIRNode<TwigRenderCtx>(node, this, {} as TwigRenderCtx)
  }

  // ===========================================================================
  // IRNodeEmitter implementation (Twig)
  // ===========================================================================

  emitElement(node: IRElement, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return this.renderElement(node)
  }

  emitText(node: IRText): string {
    // IRText carries the entity-DECODED value (Phase 1 decodes JSX
    // character references); re-escape for direct HTML emission, then
    // keep any tag opener (`{{`, `{%`, `{#`) away from the Twig lexer.
    if (node.rawText) throw rawTextChildError()
    return escapeTwigStaticText(escapeHtml(node.value))
  }

  /**
   * The whole text of a `<style>` / `<script>` (`IRElement.rawTextContent`,
   * #3934), printed through the runtime's `raw_text` in one call over every
   * part. The HTML parser decodes no character reference there, so the text
   * is not HTML-escaped; `raw_text` joins the parts and rewrites each `<`
   * that could begin markup, which is only sound over the whole text (an
   * end tag can be spelled across parts).
   */
  private renderRawTextContent(tag: NonNullable<IRText['rawText']>, parts: readonly (IRText | IRExpression)[]): string {
    const value = rawTextPartList(parts, twigStringLiteral, expr => this.renderExpression(expr, true) || twigStringLiteral(''))
    return `{{ bf.raw_text("${tag}", ${value}) | raw }}`
  }

  emitExpression(node: IRExpression): string {
    return this.renderExpression(node)
  }

  emitConditional(node: IRConditional, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return this.renderConditional(node)
  }

  emitLoop(node: IRLoop, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return this.renderLoop(node)
  }

  emitComponent(node: IRComponent, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    const rendered = this.renderComponent(node)
    // #3141: see `wrapComponentRootScopeComment`'s docstring.
    return node.needsScopeComment ? this.wrapComponentRootScopeComment(rendered) : rendered
  }

  emitFragment(node: IRFragment, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return renderFragmentScope(node, children => this.renderChildren(children), rendered => this.wrapComponentRootScopeComment(rendered))
  }

  emitSlot(node: IRSlot): string {
    return this.renderSlot(node)
  }

  emitIfStatement(node: IRIfStatement, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return this.renderIfStatement(node)
  }

  emitProvider(node: IRProvider, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    // SSR context propagation (#1297): bracket the children with a
    // provide/revoke pair on the shared controller-stash context stack so a
    // descendant `useContext` consumer reads the value during the same
    // render. Both helpers return '' (empty), so the inline `{{ … }}`
    // expression form discards their output cleanly — no extra whitespace,
    // no line-statement needed inside the element body.
    const value = this.providerValueTwig(node.valueProp, node.callbackKeys)
    const children = this.renderChildren(node.children)
    const name = node.contextName
    return (
      `{{ bf.provide_context('${name}', ${value}) }}` +
      children +
      `{{ bf.revoke_context('${name}') }}`
    )
  }

  /** Lower a `<Ctx.Provider value>` value prop to a Twig expression. */
  private providerValueTwig(valueProp: IRProvider['valueProp'], callbackKeys?: readonly string[]): string {
    const v = valueProp.value
    if (v.kind === 'literal') {
      if (typeof v.value === 'string') {
        return twigStringLiteral(v.value)
      }
      if (typeof v.value === 'boolean') return v.value ? 'true' : 'false'
      return String(v.value)
    }
    if (v.kind === 'expression') {
      const dict = this.providerObjectLiteralTwig(v, callbackKeys)
      if (dict !== null) return dict
      return this.convertExpressionToTwig(v.expr)
    }
    if (v.kind === 'template') return this.convertTemplateLiteralPartsToTwig(v.parts)
    // Out-of-shape value (spread / jsx-children) — null; consumer defaults.
    return 'null'
  }

  /**
   * Lower an object-literal provider value (`value={{ open: () => props.open
   * ?? false, onOpenChange: … }}`) to a Twig hash literal (#1897). The
   * SSR lowering is a per-member snapshot of what a consumer would READ
   * during the same render:
   *
   * - zero-param expression-body arrows are getters — lower the body (the
   *   value is fixed for the render, so the call-time indirection drops out)
   * - Callback members are client-only
   *   behavior SSR never invokes — lower to `null`
   * - anything else lowers through the normal expression pipeline (so an
   *   unsupported getter body still refuses loudly with BF101)
   *
   * Keys keep their JS names verbatim so a consumer-side `ctx.open` access
   * maps onto the same hash key. Returns `null` when the expression is not a
   * plain object literal (spread / computed key) — the caller falls back to
   * the whole-expression path, which refuses those shapes with BF101.
   */
  private providerObjectLiteralTwig(value: ExpressionAttr, callbackKeys?: readonly string[]): string | null {
    const members = providerObjectMembers(value, callbackKeys)
    if (members === null) return null
    const entries = members.map(m => lowerProviderMember(m.kind, () => {
      const key = twigHashKey(m.name)
      if (m.kind === 'function') return `${key}: null`
      const src = m.kind === 'getter' ? m.body : m.expr
      const object = m.parsedValue?.kind === 'object-literal'
        ? objectLiteralExprToTwigDict(this.spreadCtx, m.parsedValue)
        : null
      return `${key}: ${object ?? this.convertExpressionToTwig(src)}`
    }))
    return `{${entries.join(', ')}}`
  }

  emitAsync(node: IRAsync, _ctx: TwigRenderCtx, _emit: EmitIRNode<TwigRenderCtx>): string {
    return this.renderAsync(node)
  }

  // ===========================================================================
  // Element Rendering
  // ===========================================================================

  renderElement(element: IRElement): string {
    // An element that opens a unit below the root is the unit of every call
    // written inside it (`enclosingUnits`). The component's own root element is
    // the host's: its unit is what the instance settles (`derivedMemoSeed`, or
    // `atRootUnit`), and a call inside it finds that through the host.
    // A computed key is read once, where the element opens, into a local: a
    // loop below the element can bind the same name again, and the call reads
    // the unit the element named.
    const opened = element.needsScope ? null : unitOpenedByElement(element)
    if (!opened) return this.atRootUnit(element, renderElementShell(element, this.elementShell))
    const twig = unitTwig(opened, value => this.attrValueTwig(value))
    const local = mayBeUnnamed(opened) ? `__bf_unit_${this.unitLocalCounter++}` : null
    this.enclosingUnits.unshift({ unit: opened, twig: local ?? twig })
    try {
      const rendered = this.atRootUnit(element, renderElementShell(element, this.elementShell))
      return local ? `{% set ${local} = ${twig} %}${rendered}` : rendered
    } finally {
      this.enclosingUnits.shift()
    }
  }

  /**
   * A root element that opens a unit, in a component whose roots disagree on the
   * unit they open: the instance is named again in this unit when this branch
   * renders (`BarefootJS::root_unit`), so its id, and the ids of what it hosts,
   * are the ones of this root. The id named for the context's unit stays
   * reserved and is not emitted.
   */
  private atRootUnit(element: IRElement, rendered: string): string {
    const unit = this.rootVaries && element.needsScope ? unitOpenedByElement(element) : null
    if (!unit) return rendered
    return `{{ bf.root_unit(${unitTwig(unit, value => this.attrValueTwig(value))}) }}${rendered}`
  }

  /**
   * Route an `ssrPortalOwnerScope`-flagged element's ALREADY-RENDERED
   * markup (the `bf-po` attribute already stamped on its own tag) into
   * `bf.register_portal_element` instead of leaving it at its source
   * position (#3119).
   *
   * Reuses Twig's native `{% set NAME %}…{% endset %}` set-block — the
   * SAME mechanism `renderComponent` already uses to forward JSX children
   * (see this file's "Children capture" header notes): the element
   * renders inline as normal Twig (its own `{{ }}` interpolations
   * evaluate exactly as they would anywhere else), the set-block captures
   * the fully-evaluated result into a local, and a SEPARATE
   * `{% set _ = … %}` statement (never `{{ }}`, so nothing prints at the
   * source position) hands that string to the portal collector —
   * mirroring how `register_script` calls are already threaded through
   * `{% set %}` purely for their side effect. `@barefootjs/php`'s
   * `register_portal_element` (shared with Blade, #3123) always returns
   * `''`, so this is belt-and-suspenders rather than strictly required,
   * but keeps the same idiom as every other `{% set %}`-sunk call in this
   * file.
   */
  private wrapSsrPortalElement(rendered: string): string {
    const captureName = `bf_po_${this.childrenCaptureCounter++}`
    const sinkName = `bf_po_sink_${this.childrenCaptureCounter++}`
    return `{% set ${captureName} %}${rendered}{% endset %}{% set ${sinkName} = bf.register_portal_element(${captureName}) %}`
  }

  // ===========================================================================
  // Expression Rendering
  // ===========================================================================

  renderExpression(expr: IRExpression, rawTextPart = false): string {
    // A `<style>` / `<script>` text child prints only as part of the whole
    // text (`renderRawTextContent`), where it is the bare value.
    if (expr.rawText && !rawTextPart) throw rawTextChildError()
    // @client: an ordinary claimed 'text' slot pair (slot unification A3,
    // spec/slot-unification.md §5-A3), empty at SSR since the expression
    // can't be evaluated server-side — the client's claim creates the
    // missing Text node on first write (A2's create-if-absent semantics).
    // Replaces the old unpaired `client:sN` comment, which nothing adopted.
    if (expr.clientOnly) {
      // Slot unification Step B: `client-only-elision.ts` already proved
      // `elidedPath` alone is enough for the claim plan — drop the marker.
      if (expr.markerless) return ''
      if (expr.slotId) {
        return `{{ bf.text_start("${expr.slotId}") | raw }}{{ bf.text_end() | raw }}`
      }
      return ''
    }

    // Text-position interpolation of a possibly-non-string value — see the
    // file header, divergence 2. Thread the IR-carried `.parsed` tree
    // through (mirrors go-template's `convertExpressionToGo(expr.expr,
    // classify, expr.parsed)`) so a resolved bare-identifier
    // `.map`/`.filter`/… callback (`resolveCallbackMethodFunctionReferences`,
    // #2206) isn't lost to a fresh, unresolved re-parse of the raw string.
    // A boolean text child renders nothing, an array its items one after
    // another (#3824, `planTextDisplay`).
    const { display, parsed } = expr.parsed ? this.textChildPlan(expr.parsed) : { display: 'plain', parsed: undefined }
    const converted = this.convertExpressionToTwig(expr.expr, parsed)
    if (display === 'empty') return expr.slotId ? `{{ bf.text_start("${expr.slotId}") | raw }}{{ bf.text_end() | raw }}` : ''
    const twigExpr = display === 'items'
      ? `bf.child_text(${converted}${rawTextPart ? ', true' : ''})`
      : `bf.string(${display === 'display' ? `bf.display(${converted})` : converted})`
    if (rawTextPart) return twigExpr

    if (expr.slotId) {
      return `{{ bf.text_start("${expr.slotId}") | raw }}{{ ${twigExpr} }}{{ bf.text_end() | raw }}`
    }

    return `{{ ${twigExpr} }}`
  }

  // ===========================================================================
  // Conditional Rendering
  // ===========================================================================

  renderConditional(cond: IRConditional): string {
    if (cond.clientOnly && cond.slotId) {
      return `{{ bf.comment("cond-start:${cond.slotId}") | raw }}{{ bf.comment("cond-end:${cond.slotId}") | raw }}`
    }

    // #3166: thread `cond.parsedCondition` through — a recognised
    // `<action>.isPending()` / `.error()` read has already been substituted
    // with its seed literal there; re-parsing `cond.condition` fresh here
    // would lose that and fall into the generic member-access lowering
    // (undefined at render time).
    const condition = this.convertConditionToTwig(cond.condition, cond.parsedCondition)
    const whenTrue = this.renderNode(cond.whenTrue)
    const whenFalse = this.renderNodeOrNull(cond.whenFalse)

    // When slotId is present, add bf-c marker.
    // Use comment markers for fragments (multiple sibling elements), attribute
    // for single elements.
    const isFragmentBranch = cond.whenTrue.type === 'fragment' || cond.whenFalse.type === 'fragment'
    const useCommentMarkers = cond.slotId && isFragmentBranch

    let markedTrue = whenTrue
    let markedFalse = whenFalse
    if (cond.slotId && !useCommentMarkers) {
      markedTrue = this.addCondMarkerToFirstElement(whenTrue, cond.slotId)
      markedFalse = whenFalse ? this.addCondMarkerToFirstElement(whenFalse, cond.slotId) : whenFalse
    }

    // Inline, with no newline of our own around the tags (#3321): a newline
    // before `{% if %}` or ending a branch rendered as whitespace between the
    // conditional and adjacent text (`x: off` for `x:{c ? 'on' : 'off'}`).
    let result: string
    if (useCommentMarkers) {
      // Fragment branches: use comment markers
      const inner = whenFalse
        ? `{% if ${condition} %}${whenTrue}{% else %}${whenFalse}{% endif %}`
        : `{% if ${condition} %}${whenTrue}{% endif %}`
      result = `{{ bf.comment("cond-start:${cond.slotId}") | raw }}${inner}{{ bf.comment("cond-end:${cond.slotId}") | raw }}`
    } else if (markedFalse) {
      result = `{% if ${condition} %}${markedTrue}{% else %}${markedFalse}{% endif %}`
    } else if (cond.slotId) {
      // Conditional with no else: wrap with comment markers for client hydration
      result = `{{ bf.comment("cond-start:${cond.slotId}") | raw }}{% if ${condition} %}${whenTrue}{% endif %}{{ bf.comment("cond-end:${cond.slotId}") | raw }}`
    } else {
      result = `{% if ${condition} %}${whenTrue}{% endif %}`
    }

    return result
  }

  /**
   * Add bf-c attribute to the first HTML element in a branch.
   * If no element found, wrap with comment markers.
   */
  private addCondMarkerToFirstElement(content: string, condId: string): string {
    // Match first HTML open tag
    const match = content.match(/^(<\w+)([\s>])/)
    if (match) {
      return content.replace(/^(<\w+)([\s>])/, `$1 ${BF_COND}="${condId}"$2`)
    }
    // Fall back to comment markers for non-element content
    return `{{ bf.comment("cond-start:${condId}") | raw }}${content}{{ bf.comment("cond-end:${condId}") | raw }}`
  }

  // ===========================================================================
  // Loop Rendering
  // ===========================================================================

  renderLoop(loop: IRLoop): string {
    // clientOnly loops must not render items at SSR time, but must still emit
    // the `loop:`/`/loop:` boundary marker pair (Hono and Go parity) so the
    // client runtime's mapArray() can locate the insertion anchor when
    // hydrating the array. Without the markers, mapArray() resolves
    // anchor = null and appends after sibling markers (#872). The marker id
    // disambiguates sibling `.map()` calls under the same parent (#1087).
    if (loop.clientOnly) {
      return `{{ bf.comment("loop:${loop.markerId}") | raw }}{{ bf.comment("/loop:${loop.markerId}") | raw }}`
    }

    // A `.map()` destructure loop param (`([k, v]) => ...` / `({ id, title,
    // ...rest }) => ...`) lowers to a Twig `{% set %}` local per binding, off
    // a structured accessor built from `LoopParamBinding.segments` (#2087) —
    // see `twigLoopBindingAccessor`. `isLowerableLoopDestructure` (#2087
    // Phase A) admits: fixed bindings at any field/index depth (`.field`,
    // `[k, v]`, and nested combinations), array-rest (`[first, ...tail]` →
    // `bf.slice`), and object-rest (`{ id, ...rest }` → `bf.omit`) whose
    // every use is a member read (`rest.flag`) or a `{...rest}` spread onto
    // an intrinsic element. Still refused (→ BF104): any OTHER object-rest
    // use (needs the actual residual value some other way, e.g.
    // `String(rest)` or `{...fn(rest)}`), a `.filter().map(destructure)`
    // chain (needs the filter-param rewrite to retarget the synthetic
    // per-item var), and a binding name in the reserved `__bf_` namespace
    // (would collide with the synthetic per-item loop var). (#1310, #2087)
    const loopPlan = this.loopPlanFor(loop, {
      resolveLiteralConst: (name) => this._resolveLiteralConst(name),
      callbackLowering: CALLBACK_LOWERING,
      spellStatic: staticValueToTwig,
    })
    loop = loopPlan.loop
    this.recordLoopPlanRefusals(loop, loopPlan, LOOP_REFUSALS)

    // A `.map()` loop whose array is a bare identifier bound to a local
    // const (module- or function-scope, #2946) with a non-statically-
    // evaluable initializer that reads props/signals/a function call (e.g.
    // `const entries = Object.entries(props.x ?? {}).filter(...)`) can't
    // render correctly. Locals get no per-render stash slot — this
    // adapter's only "elsewhere" is inlining a const's value at its use
    // site (`_resolveLiteralConst`'s numeric/single-quoted-string fast
    // path, or a static-record-literal lookup), never binding one as a
    // `{% set %}` template local. Left unchecked, `{% for item in entries
    // %}` over an unbound name would silently iterate zero times (Twig's
    // `strict_variables: false` resolves it to `null` rather than raising)
    // instead of failing loudly. Pre-existing, general limitation,
    // orthogonal to #2087's destructure-binding work — newly reachable in
    // this adapter's test corpus only because the widened destructure gate
    // (#2087 Phase A/B) no longer refuses this fixture's `([emoji, users])
    // => ...` param first. Same policy and shape as the Jinja / ERB
    // adapters' check.
    // #2208/#2946: a loop source that is a fully-static array literal —
    // either inline (`[{ label: 'Alpha' }, ...].map(...)`) or a bare
    // identifier bound to a local const (module- or function-scope) whose
    // initializer has no prop/signal/function-call dependency — inlines as
    // a native Twig array/hash literal below. A runtime-computed local
    // (#2069, e.g. `Object.entries(props.tags).filter(...)`) still refuses
    // below, whichever scope it's declared in. `isNameShadowed` guards a
    // DIFFERENT, enclosing loop's own callback param shadowing this
    // identifier (fable review) — never resolve the static const in that
    // case. `rawArray` then falls through to the bare identifier expression
    // below, same as before #2208 — which still trips the pre-existing
    // BF101 gate for an unresolvable local const reference (a loud,
    // conservative refusal, not a silent wrong value). Canonical,
    // position-accurate predicate (#2482 Stage 2) — the enclosing loop
    // scope's own membership, not a coarse whole-component union.
    const staticArray = loopPlan.staticSource

    const rawArray = staticArray ?? this.convertExpressionToTwig(loop.array)
    // The source sorted by the loop's comparator, when it has one: the
    // plan decides the evaluator, the structured `{keys: …}` descriptor or
    // the refusal, which keeps the source unsorted so the template stays
    // valid (#3473).
    const array = spellSortedSource(loopPlan.sort, rawArray, {
      emit: (e) => this.convertExpressionToTwig('', e),
      eval: EVAL_SPELLING,
      structured: renderSortMethod,
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
    })
    const param = loop.param
    // Twig's `{% for item in array %}` binds the item directly. The index,
    // when needed (`.keys().map(k => ...)` or an explicit `index` param),
    // comes from Twig's own loop object (`loop.index0`, 0-based) — no
    // Kolon-style `$~loopvar.index` indirection needed.

    // A `.keys()` iteration's param is the index and a lowered destructure's
    // bindings read off the item, so either iterates a throwaway item var
    // (`loopPlan.itemVar`). The index local (a `.keys()` param or an explicit
    // index param) reads Twig's `loop.index0`. Each destructure binding is a
    // local off the item var, spelled from its structured `segments` path
    // (#2087 Phase B, never `b.path`): a native accessor for a fixed binding,
    // the runtime's slice / omit for an array / object rest — a true
    // residual, not an alias of the whole item. An object iteration's key and value
    // bind through the for-header below instead.
    const loopVar = loopPlan.itemVar
    const rowIndex = this.rowIndexSource(loop, !!loopPlan.filter)
    const indexSet = loopPlan.indexLocal ? [`{% set ${twigIdent(loopPlan.indexLocal)} = ${rowIndex.expr} %}`] : []
    // A filtered row reads its index after the guard has advanced the counter.
    const indexLocalLines: string[] = rowIndex.counter ? [] : indexSet
    const rowIndexLines: string[] = rowIndex.counter ? indexSet : []
    for (const { name, value } of spellDestructureLocals(loopPlan, twigIdent(loopVar), DESTRUCTURE_SPELLING)) {
      indexLocalLines.push(`{% set ${twigIdent(name)} = ${value} %}`)
    }

    // The row window (#3473): the row's scope around everything that
    // evaluates per row (the preamble locals' initializers, the children
    // under `inLoop`, the whole-item-conditional key anchor). The filter
    // predicate stays outside it: a filter callback's own param is a
    // separate frame, never folded into the `.map()` row.
    const { outside, row, rootAliases, preamble: preambleLines, body: bodyChildren } = this.renderLoopRow(loop, {
      preamble: (d) => `{% set ${twigIdent(d.name)} = ${this.convertExpressionToTwig(d.raw, d.valueParsed)} %}`,
      keyAnchor: (key) => `{{ bf.comment("loop-i:" ~ bf.escape_comment_key(${this.convertExpressionToTwig(key)})) | raw }}`,
    })
    const savedBindings = savedLoopBindings(
      { outside, row, templateLevelNames: this.templateLevelNames },
      loopHeaderTargets(loop, loopPlan),
      (_name, ordinal) => `__bf_saved_${loop.markerId}_${ordinal}`,
    )

    // A name the filter predicate captures from an enclosing row that this
    // loop's own row binds again would read the row's item inside the loop;
    // keep the enclosing value under a loop-scoped alias (#3402).
    const captureAliases = loopPlan.captureAliases
    const lines: string[] = []
    // Scoped per-call-site marker so sibling `.map()`s under the same parent
    // each get their own reconciliation range.
    for (const { name, alias } of rootAliases) lines.push(`{% set ${twigIdent(alias)} = ${twigIdent(name)} %}`)
    for (const { name, alias } of captureAliases) lines.push(`{% set ${twigIdent(alias)} = ${twigIdent(name)} %}`)
    for (const { name, temporary } of savedBindings) lines.push(`{% set ${temporary} = ${twigIdent(name)} %}`)
    lines.push(`{{ bf.comment("loop:${loop.markerId}") | raw }}`)
    // `objectIteration` (#2168 object-entries-map): Twig's own `for` tag
    // needs a plain PHP array to unpack `key, value` from (it can't iterate
    // a `stdClass` — the live representation for a `json_decode()`-sourced
    // object prop — directly, since `stdClass` isn't `Traversable`), so
    // this routes through the runtime's `bf.entries`/`bf.keys`/`bf.values`
    // (a `(array)` cast, which preserves the object's own insertion order
    // — see those methods' docstrings in `BarefootJS.php`).
    const forHeader = loop.objectIteration === 'entries'
      ? `{% for ${twigIdent(loop.index ?? param)}, ${twigIdent(param)} in bf.entries(${array}) %}`
      : loop.objectIteration === 'keys'
        ? `{% for ${twigIdent(param)} in bf.keys(${array}) %}`
        : loop.objectIteration === 'values'
          ? `{% for ${twigIdent(param)} in bf.values(${array}) %}`
          : `{% for ${twigIdent(loopVar)} in ${array} %}`
    lines.push(...rowIndex.declare)
    lines.push(forHeader)
    for (const il of indexLocalLines) lines.push(il)

    // The row, inside the filter's guard for a filter().map() loop. The plan
    // renames the predicate's shadowed captures to their aliases (#3402) and
    // refuses a filter without a predicate (#3534).
    const rowPath = this.rowPathLines(loop, row, loopPlan.indexLocal, rowIndex.expr)
    const advance = rowIndex.advance(rowIndexLines.length > 0 || rowPath.usesIndex)
    const pairLine = loopPlan.pairKey ? [`{% set ${twigIdent(param)} = [${loopPlan.pairKey}, ${twigIdent(param)}] %}`] : []
    const rowLines = [...advance, ...rowIndexLines, ...pairLine, ...preambleLines, rowPath.push, bodyChildren, rowPath.pop]
    lines.push(...spellFilteredRow(loopPlan.filter, rowLines.filter((l) => l !== ''), {
      // See the file header, divergence 1: the loop-hoist filter test is a
      // condition position too.
      condition: (filter) =>
        truthyTest(
          this.filterTestPlan(filter),
          this.renderInScope(this.scope.enterAliases(filter.aliases), () => this.renderTwigFilterExpr(filter.onRow, param)),
        ),
      refuse: (message, suggestion) => this._recordExprBF101(message, suggestion),
      refused: 'true',
      open: (condition) => `{% if ${condition} %}`,
      close: '{% endif %}',
    }))

    lines.push(`{% endfor %}`)
    for (const { name, temporary } of savedBindings) lines.push(`{% set ${twigIdent(name)} = ${temporary} %}`)
    lines.push(`{{ bf.comment("/loop:${loop.markerId}") | raw }}`)

    return lines.join('\n')
  }

  /**
   * Where a loop row reads its index. The index of a `.filter().map()` row is
   * its place among the rows the filter keeps, not in the source: a counter
   * (`bf.row_counter()`) the guard advances once per kept row, before the row
   * reads its index (the local and the row key); an unfiltered loop reads
   * Twig's own `loop.index0`.
   */
  private rowIndexSource(loop: IRLoop, filtered: boolean): { expr: string; counter: string | null; declare: string[]; advance: (needed: boolean) => string[] } {
    if (!filtered) return { expr: 'loop.index0', counter: null, declare: [], advance: () => [] }
    const counter = `__bf_fi_${loop.markerId.replace(/\W/g, '_')}`
    return {
      expr: counter,
      counter,
      declare: [`{% set ${counter}_rows = bf.row_counter() %}`],
      advance: (needed) => (needed ? [`{% set ${counter} = ${counter}_rows.next() %}`] : []),
    }
  }

  /**
   * The statements that add a row's key to the row path of the components in
   * the row (spec/scope-ids.md "Positions"), as Hono's `rowKeyPlan` decides the
   * key: the row's key expression, else its index. Empty for a row with no
   * component call in it, which has nothing to pass the path to. Emitted as
   * `{% set %}`, so nothing is written.
   */
  private rowPathLines(loop: IRLoop, row: BindingScope, indexLocal: string | null, indexExpr: string): { push: string; pop: string; usesIndex: boolean } {
    if (!loop.children.some(containsComponentCall)) return { push: '', pop: '', usesIndex: false }
    let key: string
    let usesIndex = false
    if (loop.key && loop.key.trim()) {
      // Lowered in the row's own scope, as the child's `key` prop is: a callback
      // argument can shadow the name the key reads (`rows.map(props => <X key={props.id} />)`).
      key = this.renderInScope(row, () => this.convertExpressionToTwig(loop.key!))
    } else {
      // The `keys()` / `Object.keys()` / `Object.values()` shapes bind no index.
      const bindsIndex = !!loop.index && loop.iterationShape !== 'keys' && loop.objectIteration !== 'keys' && loop.objectIteration !== 'values'
      const bound = bindsIndex && (indexLocal === loop.index || loop.objectIteration === 'entries')
      key = bound ? twigIdent(loop.index!) : indexExpr
      usesIndex = !bound
    }
    return {
      push: `{% set __bf_row_in = bf.row_push(${key}) %}`,
      pop: `{% set __bf_row_out = bf.row_pop() %}`,
      usesIndex,
    }
  }

  // ===========================================================================
  // Component Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for component invocation props (Twig hash-entry
   * form). Twig CANNOT splat a hash into positional args, so every prop is
   * emitted as a `'key': value` entry that the caller collects into ONE hash
   * literal passed to `bf.render_child(name, { ... })`.
   *
   * `jsx-children` returns empty — children are captured via a Twig
   * set-block below, not threaded through the hash entry list.
   */
  private readonly componentPropEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${twigHashKey(name)}: ${twigStringLiteral(value.value)}`,
    emitExpression: (value, name) => {
      if (value.parts) {
        return `${twigHashKey(name)}: ${this.convertTemplateLiteralPartsToTwig(value.parts)}`
      }
      const init = inlineChildPropConst(value.parsed, this.computedConsts)
      if (init) return `${twigHashKey(name)}: ${this.convertExpressionToTwig('', init, 'value')}`
      // Inline object-literal child prop (carousel's `opts={{ align: 'start' }}`):
      // lower to a Twig hash so the child can serialize it (`data-opts`),
      // instead of refusing the bare object with BF101. (#1971) Read the
      // IR-carried structured `ParsedExpr` tree (#2018) instead of
      // re-parsing `value.expr`; the lowering returns null for any
      // non-object-literal shape, so the common non-object case falls
      // straight through to the bare-expression path below.
      if (value.parsed) {
        const dict = objectLiteralExprToTwigDict(this.spreadCtx, value.parsed)
        if (dict !== null) return `${twigHashKey(name)}: ${dict}`
      }
      return `${twigHashKey(name)}: ${this.convertExpressionToTwig(value.expr)}`
    },
    emitSpread: (value) => {
      // Twig hashes can't be splatted into the entry list the way `**`
      // flattens Ruby/Python kwargs into a call literal. `renderComponent`
      // handles EVERY spread shape itself (both the enumerated propsObject
      // case and the general `|merge(...)` chain — see its own docstring),
      // so this callback is never reached for `kind: 'spread'` props; it
      // only exists to satisfy the `AttrValueEmitter` interface.
      return this.convertExpressionToTwig(value.expr)
    },
    emitTemplate: (value, name) =>
      `${twigHashKey(name)}: ${this.convertTemplateLiteralPartsToTwig(value.parts)}`,
    emitBooleanAttr: (_value, name) => `${twigHashKey(name)}: true`,
    emitBooleanShorthand: (_value, name) => `${twigHashKey(name)}: true`,
    // JSX children flow through the Twig set-block capture below; they're
    // not part of the hash entry list.
    emitJsxChildren: () => '',
  }


  /**
   * Fold ordered prop segments into a single Twig expression via chained
   * `|merge(...)` calls — Twig's array/hash union filter, later argument
   * wins on key conflict, exactly like `{...a, ...b}`. Empty `'entries'`
   * segments are dropped so a leading/trailing spread doesn't drag in a
   * needless `{}|merge(...)`. Returns `'{}'` when every segment is empty
   * (no props at all).
   */
  private combineComponentPropSegments(
    segments: ReadonlyArray<{ kind: 'entries'; parts: string[] } | { kind: 'spread'; expr: string }>,
  ): string {
    let acc: string | null = null
    for (const seg of segments) {
      const text = seg.kind === 'entries'
        ? (seg.parts.length > 0 ? `{${seg.parts.join(', ')}}` : null)
        : seg.expr
      if (text === null) continue
      acc = acc === null ? text : `${acc}|merge(${text})`
    }
    return acc ?? '{}'
  }

  renderComponent(comp: IRComponent): string {
    // Each named JSX-valued prop (`header={<strong>Title</strong>}`, #2168)
    // and the forwarded children are captured with a set-block, evaluated in
    // the parent's template scope (signals, conditionals), and passed by
    // name; `render_child` materializes the children through the backend
    // before handing them to the child. See the file header, divergence 4,
    // for why a set-block (not a macro) is the uniform mechanism. A named
    // slot's capture name is counter-based: a prop name can contain
    // characters (`data-slot`) that are no valid `{% set %}` target.
    const tplName = childTemplateName(comp.name, this.importAliases)
    const captures: string[] = []
    const capture = (children: IRNode[], name: () => string) => {
      // The arguments render inside the unit the call opens.
      if (comp.opens) this.enclosingUnits.unshift({ unit: comp.opens, twig: unitTwig(comp.opens, value => this.attrValueTwig(value)) })
      const body = this.renderChildren(children)
      if (comp.opens) this.enclosingUnits.shift()
      const captured = name()
      captures.push(`{% set ${captured} %}${body}{% endset %}`)
      // Twig's set-block yields a plain '' for an empty body, not a
      // `Markup`. A server component's call marks the capture as markup
      // whatever its length, so the runtime leaves it out of the client
      // child's props (`islandPropsOf`) and still keeps a data prop that
      // is an empty string (#4100).
      return this.serverOnly ? `bf.backend.mark_raw(${captured})` : captured
    }
    const plan = planComponentProps(markCallbackProps(comp, this.functionNames, (name) => this.scope.isBound(name)), {
      propsObjectName: this.propsObjectName,
      propsParams: this.propsParams,
      callerKeys: true,
    })
    const segments = spellComponentProps(plan, {
      entry: (entry) => {
        switch (entry.kind) {
          case 'value':
            return callbackMarkEntry(entry.name, entry.value) ?? emitAttrValue(entry.value, this.componentPropEmitter, entry.name)
          case 'named-slot':
            return `${twigHashKey(entry.name)}: ${capture(entry.children, () => `bf_prop_${this.childrenCaptureCounter++}`)}`
          case 'props-param':
            return `${twigHashKey(entry.name)}: ${twigIdent(entry.name)}`
          case 'slot-id':
            return `${twigHashKey('_bf_slot')}: '${entry.slotId}'`
          case 'children':
            return `${twigHashKey('children')}: ${capture(entry.children, () => `bf_children_${comp.slotId ?? 'c' + this.childrenCaptureCounter++}`)}`
        }
      },
      spread: (value) => `bf.omit(${this.convertExpressionToTwig(value.expr)}, [])`,
      // The fallback (no caller keys recorded) is JS `name in props` read
      // off the value: present unless `undefined`, so an explicit `null`
      // counts as passed. Not `is not null`, which `UNDEF` passes.
      presentParam: (name) =>
        `(bf.passed(${twigHashKey(name)}, not bf.is_undefined(${twigIdent(name)})) ? {${twigHashKey(name)}: ${twigIdent(name)}} : {})`,
    })
    // Where the call sits goes after the props, so no spread can override it.
    const placement = placementEntries(comp, {
      enclosing: this.enclosingUnits,
      attr: (value) => this.attrValueTwig(value),
    })
    if (placement.length > 0) segments.push({ kind: 'entries', parts: placement })
    const dict = isEmptyComponentProps(segments) ? '' : `, ${this.combineComponentPropSegments(segments)}`
    // A server component's child call says so: a "use client" child then
    // renders as a hydration root of its own (#4100).
    const call = this.serverOnly ? 'render_from_server' : 'render_child'
    return `${captures.join('')}{{ bf.${call}('${tplName}'${dict}) | raw }}`
  }

  /** Uniquifies the `presenceOrUndefined` temp binding (`bf_puN`) so two
   *  presence-folded attrs in one template don't collide. */
  private presenceVarCounter = 0
  // ===========================================================================
  // If-Statement (Conditional Return) Rendering
  // ===========================================================================

  protected renderIfStatement(ifStmt: IRIfStatement): string {
    const condition = this.convertConditionToTwig(ifStmt.condition, ifStmt.parsedCondition)
    const consequent = ifStmt.consequent.type === 'if-statement'
      ? this.renderIfStatement(ifStmt.consequent as IRIfStatement)
      : this.renderNode(ifStmt.consequent)
    let result = `{% if ${condition} %}\n${consequent}\n`

    if (ifStmt.alternate) {
      if (ifStmt.alternate.type === 'if-statement') {
        const altResult = this.renderIfStatement(ifStmt.alternate as IRIfStatement)
        // Replace leading "{% if" with "{% elseif" (Twig's `elif` spelling).
        result += altResult.replace(/^\{% if/, '{% elseif')
        // The nested statement already closed the chain.
        return result
      } else {
        const alternate = this.renderNode(ifStmt.alternate)
        result += `{% else %}\n${alternate}\n`
      }
    } else {
      // No alternate: the component renders nothing, as an empty scope pair
      // (spec/compiler.md "Empty scopes").
      result += `{% else %}\n${this.wrapComponentRootScopeComment('<!--bf-empty-->')}\n`
    }

    result += `{% endif %}`
    return result
  }

  // ===========================================================================
  // Fragment & Slot Rendering
  // ===========================================================================

  /**
   * Wrap already-rendered output in the comment-based scope marker pair.
   * Shared by a `needsScopeComment` fragment root and a `needsScopeComment`
   * component root (#3141) — both are "this scope has no DOM element of its
   * own to carry bf-s/bf-p", so both lean on the same runtime helper pair.
   */
  private wrapComponentRootScopeComment(rendered: string): string {
    // A server component's comment carries no props, and its host only
    // below a "use client" component (#4100).
    const open = this.serverOnly ? 'bf.scope_comment(false)' : 'bf.scope_comment()'
    return `{{ ${open} | raw }}${rendered}{{ bf.scope_comment_end() | raw }}`
  }

  private renderSlot(_slot: IRSlot): string {
    // Captured children arrive under the `children` context key (see
    // renderComponent's set-block capture + render_child call), so the var
    // is `children`. The content is already-rendered markup, so emit it
    // as-is via `| raw` — otherwise Twig's autoescape would entity-escape
    // the child tags. (The IR producer doesn't currently emit `slot`
    // nodes — `{children}` lowers to an expression whose captured value is
    // already raw — so this is defensive correctness for if/when a slot
    // node is produced.)
    return `{{ ${twigIdent('children')} | raw }}`
  }

  override renderAsync(node: IRAsync): string {
    const fallback = this.renderNode(node.fallback)
    const children = this.renderChildren(node.children)
    // Capture the fallback into a Twig set-block and pass its rendered HTML
    // to `bf.async_boundary`, which wraps it in a `<div bf-async="aX">`
    // placeholder. Same shape as `renderComponent`'s children capture.
    const captureName = `bf_async_fallback_${node.id}`
    return `{% set ${captureName} %}${fallback}{% endset %}{{ bf.async_boundary('${node.id}', ${captureName}) | raw }}\n${children}`
  }

  // ===========================================================================
  // Attribute Rendering
  // ===========================================================================

  /**
   * AttrValue lowering for intrinsic-element attributes (Twig).
   */
  private readonly elementAttrEmitter: AttrValueEmitter = {
    emitLiteral: (value, name) => `${name}="${escapeTwigStaticText(escapeHtml(value.value))}"`,
    emitExpression: (source, name) => {
      // A computed const reads as its initializer (#3494).
      const value = inlineComputedConstAttr(source, this.computedConsts)
      // `style={{ … }}` object literal → a CSS string with dynamic values
      // interpolated, instead of refusing the bare object with BF101 (#1322).
      if (name === 'style') {
        const css = this.tryLowerStyleObject(value)
        if (css !== null) return `style="${css}"`
      }
      const plan = planAttrExpression(value, name, {
        propsObjectName: this.propsObjectName,
        restPropsName: this.restPropsName,
        nullableOptionalProps: this.nullableOptionalProps,
        nullableSignalGetters: this.nullableSignalGetters,
        nullishAttrCtx: this.nullishAttrCtx,
        isLoopBound: (n) => this.isLoopBoundName(n),
        boolStr: (expr, attr) => this.shouldBoolStr(expr, attr),
      })
      // A dynamic value is printed through `bf.attr_value`, which escapes
      // markup the component received.
      const attrValue = (printed: string) => `${name}="{{ bf.attr_value(${printed}) }}"`
      const attr = (v: string, boolStr: boolean) =>
        boolStr ? `${name}="{{ bf.bool_str(${v}) }}"` : attrValue(`bf.string(${v})`)
      // Each kind is documented on `AttrExpressionPlan`.
      switch (plan.kind) {
        case 'omit-nullable': {
          // A bare read here, so it doubles as the guard test and the value.
          const v = this.convertExpressionToTwig(value.expr)
          return `\n{% if not bf.is_nullish(${v}) %}\n${attr(v, plan.boolStr)}\n{% endif %}\n`
        }
        case 'boolean-attr': {
          const v = this.convertExpressionToTwig(value.expr, value.parsed)
          return `{{ (${this.wrapConditionExpr(value.expr, v, value.parsed)} ? '${name}' : '') }}`
        }
        case 'presence': {
          const v = this.convertExpressionToTwig(value.expr)
          const tmp = `bf_pu${this.presenceVarCounter++}`
          return `\n{% set ${tmp} = ${v} %}\n{% if ${this.wrapConditionExpr(value.expr, tmp, value.parsed)} %}\n${attr(tmp, plan.boolStr)}\n{% endif %}\n`
        }
        case 'undefined-alternate': {
          // Reuse the parsed branches so lowering can inspect them directly.
          const m = plan.ternary
          const cond = this.convertConditionToTwig('', m.testParsed)
          const val = this.convertExpressionToTwig('', m.consequentParsed)
          return `\n{% if ${cond} %}\n${attrValue(`bf.string(${val})`)}\n{% endif %}\n`
        }
        case 'omit-nil': {
          const v = this.convertExpressionToTwig(value.expr, value.parsed)
          const tmp = `bf_pu${this.presenceVarCounter++}`
          return `\n{% set ${tmp} = ${v} %}\n{% if not bf.is_nullish(${tmp}) %}\n${attr(tmp, plan.boolStr)}\n{% endif %}\n`
        }
        case 'plain':
          return attr(this.convertExpressionToTwig(value.expr, value.parsed), plan.boolStr)
      }
    },
    emitBooleanAttr: (_value, name) => bareAttrMarkup(name),
    // Routed through `bf.string(...)` so the engine's autoescaper always
    // escapes it: Twig leaves a constant expression unescaped (a bare string
    // literal, or a ternary whose branches are literals), so `'a"b'` would
    // otherwise close the attribute. The joined parts are already a string,
    // so the call does not change the value.
    emitTemplate: (value, name) =>
      `${name}="{{ bf.attr_value(bf.string(${this.convertTemplateLiteralPartsToTwig(value.parts)})) }}"`,
    // Spread attributes (`<div {...attrs()} />`) lower through the
    // `bf.spread_attrs` runtime helper, mirroring the Jinja adapter.
    emitSpread: (value) => {
      const plan = planSpreadAttr(value, {
        propsObjectName: this.propsObjectName,
        propsParams: this.propsParams,
        localConstants: this.localConstants ?? [],
        isBound: (n) => this.scope.isBound(n),
      })
      // `{...props}`: props arrive as separate template vars, so enumerate them.
      if (plan.kind === 'props-object') {
        const entries = plan.params.map((p) => `${twigHashKey(p)}: ${twigIdent(p)}`)
        return `{{ bf.spread_attrs({${entries.join(', ')}}) | raw }}`
      }
      // A conditional inline-object spread (`{...(cond ? {…} : {})}`) lowers to
      // a ternary of hashes; the falsy `{}` omits the key.
      for (const candidate of plan.candidates) {
        const lowered = conditionalSpreadToTwig(this.spreadCtx, candidate)
        if (lowered !== null) return `{{ bf.spread_attrs(${lowered}) | raw }}`
      }
      return `{{ bf.spread_attrs(${this.convertExpressionToTwig(value.expr)}) | raw }}`
    },
    // Neither variant is legal on intrinsic elements.
    emitBooleanShorthand: () => '',
    emitJsxChildren: () => '',
  }

  /** How this adapter spells the parts of an element `renderElementShell` writes. */
  private readonly elementShell: ElementShellSpelling = {
    attrEmitter: this.elementAttrEmitter,
    renderDangerousInnerHtml: element =>
      renderDangerousInnerHtml(element, this.errors, this.name, (expr, parsed) =>
        // Lower the `__html` expression and emit it through Twig's `| raw`
        // filter, which suppresses autoescape for this one value. The runtime
        // evaluates the expression, so no template-metachar guard applies; the
        // element already carries its hydration slot marker. #2319.
        `{{ ${this.convertExpressionToTwig(expr, parsed)} | raw }}`,
      ),
    renderChildren: children => this.renderChildren(children),
    renderRawTextContent: (tag, parts) => this.renderRawTextContent(tag, parts),
    renderScopeMarker: instanceIdExpr => this.renderScopeMarker(instanceIdExpr),
    renderSlotMarker: slotId => this.renderSlotMarker(slotId),
    dataKeyRelay: `{{ bf.data_key_attr() | raw }}`,
    scopeIdValue: `{{ bf.scope_attr() }}`,
    wrapSsrPortalElement: rendered => this.wrapSsrPortalElement(rendered),
  }

  /**
   * Lower a `style={{ … }}` object literal to a `bf.style_object(...)` call,
   * e.g. `{ backgroundColor: color }` → `{{ bf.style_object('background-color',
   * color) | raw }}`. `style_object` is the single oracle-matching sanitizer
   * (ported from Hono's `hasUnsafeStyleValue`): it drops any key:value pair
   * whose value could break out of a CSS declaration and HTML-escapes the
   * rest, so the call is piped through `| raw` (not left to Twig's own
   * autoescape) to avoid double-encoding the already-safe result (#2261).
   * Returns null when the shape is unsupported or any value can't be lowered
   * (caller falls through to BF101). (#1322)
   */
  private tryLowerStyleObject(value: ExpressionAttr): string | null {
    const entries = planStyleObject(value)
    if (!entries) return null
    const args = entries.flatMap(e => [
      twigStringLiteral(e.cssKey),
      e.kind === 'literal' ? twigStringLiteral(e.value) : this.convertExpressionToTwig(e.expr, e.parsed),
    ])
    return `{{ bf.style_object(${args.join(', ')}) | raw }}`
  }

  // ===========================================================================
  // Hydration Markers
  // ===========================================================================

  renderScopeMarker(_instanceIdExpr: string): string {
    // bf-s is the addressable scope id. hydration_attrs adds bf-h / bf-m /
    // bf-r conditionally; props_attr adds bf-p when props are present.
    // A server component is no hydration root and its props stay on the
    // server; it names its host only below a "use client" component,
    // which the runtime decides (#4100).
    if (this.serverOnly) return `bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs(false) | raw }}`
    return `bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | raw }} {{ bf.props_attr() | raw }}`
  }

  renderSlotMarker(slotId: string): string {
    return `${BF_SLOT}="${slotId}"`
  }

  renderCondMarker(condId: string): string {
    return `${BF_COND}="${condId}"`
  }

  // ===========================================================================
  // Filter Predicate Rendering (ParsedExpr → Twig)
  // ===========================================================================

  /**
   * Convert a ParsedExpr AST to a Twig expression string for filter
   * predicates. Wraps the shared ParsedExpr dispatcher with a
   * `TwigFilterEmitter` carrying the predicate's loop param and any
   * block-body local var aliases.
   */
  private renderTwigFilterExpr(
    expr: ParsedExpr,
    param: string,
    localVarMap: Map<string, string> = new Map(),
  ): string {
    // The predicate's own param and locals shadow an outer string-typed name.
    const predicateScope = this.scope.enterCallback([param, ...localVarMap.keys()])
    return emitParsedExpr(
      expr,
      new TwigFilterEmitter(
        param,
        localVarMap,
        (n, property, path) => this._isStringValueName(n, property, path, predicateScope),
        // A nested callback method inside the predicate has no Twig scalar
        // form — surface BF101 (#2038) instead of silently degrading it to
        // its receiver.
        (message, reason) => this._recordExprBF101(message, reason),
        n => this.scope.isBound(n),
        this.scope.propsObject,
      ).typedBy(this.operandTyping, predicateScope),
    )
  }

  // ===========================================================================
  // Expression Conversion: JS → Twig
  // ===========================================================================

  private convertTemplateLiteralPartsToTwig(literalParts: IRTemplatePart[]): string {
    const parts: string[] = []
    for (const part of literalParts) {
      if (part.type === 'string') {
        parts.push(twigStringLiteral(part.value))
      } else if (part.type === 'expression') {
        parts.push(`bf.string(${this.convertExpressionToTwig(part.expr, this.splitLiteralValue(literalParts, part))})`)
      } else if (part.type === 'ternary') {
        const cond = this.convertConditionToTwig(part.condition)
        // Twig's symbolic ternary (see this file's header, divergence tied
        // to `expr/emitters.ts`'s divergence 1) — `(test ? a : b)`.
        parts.push(
          `(${cond} ? ${twigStringLiteral(part.whenTrue)} : ${twigStringLiteral(part.whenFalse)})`,
        )
      } else if (part.type === 'lookup') {
        // `${MAP[KEY]}` against a Record<T, string> literal — emit a Twig
        // hash literal read through the runtime's `bf.index` (JS
        // `MAP[KEY]`), whose miss is `undefined`, which `bf.string` prints as
        // the same "empty when no case matches" default (see the file
        // header, divergence 9: Twig hashes have no `.get(key, default)`).
        // Twig's own `[KEY] ?? ''` would throw on an `UNDEF` key (an object
        // is no array offset; #3848 U6).
        const keyExpr = this.convertExpressionToTwig(part.key)
        const entries = Object.entries(part.cases)
          .map(([k, v]) => `${twigHashKey(k)}: ${twigStringLiteral(v)}`)
          .join(', ')
        parts.push(`bf.string(bf.index({${entries}}, ${keyExpr}))`)
      }
    }
    // Join with Twig string concatenation (`~`). Every term is already a
    // string (literal or `bf.string(...)`-wrapped), so `~`'s own coercion
    // is a no-op here.
    return parts.length === 1 ? parts[0] : parts.join(' ~ ')
  }

  /**
   * Build the EmitContext seam the top-level `ParsedExpr` emitter depends on.
   * Built as a private object (the adapter does NOT `implements TwigEmitContext`)
   * so the wrapped bookkeeping — `_searchParamsLocals`, the const/record
   * resolvers, BF101 recording, the filter-predicate entry — stays private and
   * off the exported adapter's public type, matching the Go adapter's
   * `emitCtx` and the `spreadCtx` / `memoCtx` seams below.
   */
  private get emitCtx(): TwigEmitContext {
    return {
      _searchParamsLocals: this._searchParamsLocals,
      _propsObjectName: this.propsObjectName,
      _isGlobalName: (name: string) => this.computedConsts?.isGlobal(name) ?? false,
      _loweringMatchers: this._loweringMatchers,
      _resolveModuleStringConst: (name) => this._resolveModuleStringConst(name),
      _resolveLiteralConst: (name) => this._resolveLiteralConst(name),
      _rootPropReadName: (name) => rootPropReadName(name, this.scope, this.rootPropAliases),
      _isRootPropsObject: (expr) => isRootPropsObject(expr, n => this.scope.isBound(n), this.scope.propsObject),
      _resolveStaticRecordLiteral: (o, k) => this._resolveStaticRecordLiteral(o, k),
      _staticConstMember: (o, k) => spellStaticConstMember(o, k, this.localConstants, n => this.scope.isBound(n), this.errorSink()),
      _isStringValueName: (name, property, path) => this._isStringValueName(name, property, path),
      _operandTyping: () => this.operandTypingAt(),
      _arithmeticCoercion: (op, operand, other) => this.arithmeticCoercion(op, operand, other, n => this.isLoopBoundName(n)),
      _isOpaqueLocalAccessorCall: (name) => isOpaqueLocalAccessorName(name, this.localConstants),
      _recordExprBF101: (message, reason) => this._recordExprBF101(message, reason),
      _renderTwigFilterExprPublic: (e, p) => this._renderTwigFilterExprPublic(e, p),
    }
  }

  /**
   * Build the narrow context the extracted spread lowering depends on. Passing
   * a purpose-built object (rather than `this`) keeps the adapter's bookkeeping
   * members private — they stay internal implementation detail, not part of the
   * exported class's public surface.
   */
  private get spreadCtx(): TwigSpreadContext {
    return {
      componentName: this.componentName,
      errors: this.errors,
      localConstants: this.localConstants,
      propsParams: this.propsParams,
      convertExpressionToTwig: (e, preParsed) => this.convertExpressionToTwig(e, preParsed),
      convertConditionToTwig: (e, preParsed) => this.convertConditionToTwig(e, preParsed),
    }
  }

  /** Build the narrow context the extracted memo seeding depends on. */
  private get memoCtx(): TwigMemoContext {
    return {
      convertExpressionToTwig: (e, preParsed, pos) => this.convertExpressionToTwig(e, preParsed, pos),
      errors: this.errors,
    }
  }

  private convertExpressionToTwig(
    expr: string,
    preParsed?: ParsedExpr,
    pos: 'rendered' | 'value' = 'rendered',
  ): string {
    // Parse-first lowering — parity with the Jinja adapter's
    // `convertExpressionToJinja`. Parse the JS expression once, gate it on the
    // shared `isSupported`, and render every supported shape through the AST
    // emitter. Unsupported shapes surface as BF101.
    //
    // `preParsed` is the IR-carried `ParsedExpr` tree (cf. go-template's
    // `convertExpressionToGo(jsExpr, out?, preParsed?)`); when present it is
    // used directly instead of re-parsing `expr`, so spread condition/value
    // lowering threads the carried tree through without a stringify→re-parse
    // round-trip. The diagnostic text is then derived from the tree
    // (`stringifyParsedExpr`) so callers can pass `''` for `expr`.
    let parsed: ParsedExpr
    if (preParsed) {
      parsed = preParsed
    } else {
      const trimmed = expr.trim()
      if (trimmed === '') return "''"
      parsed = parseExpression(trimmed)
    }
    parsed = inlineComputedConsts(parsed, this.computedConsts)

    // `pos` distinguishes a derived-seed RHS (an assignment, checked via
    // `isSupportedValue`) from every other, genuinely rendered call site —
    // the rendered gate would otherwise re-refuse a tree the seed plan
    // already classified `derived` at value position (#2696 review).
    // Registered call lowerings (#2057) — including the built-in `queryHref`
    // plugin (#2042) — are consulted by this gate no matter where the call
    // sits in the tree (`TwigTopLevelEmitter`'s `lowering` seam does the
    // actual rendering below, via `emitParsedExpr`'s shared `call` case).
    const supportOpts = { loweringMatchers: this._loweringMatchers }
    const support = pos === 'value' ? isSupportedValue(parsed, supportOpts) : isSupported(parsed, supportOpts)
    if (!support.supported) {
      this.errors.push({
        code: 'BF101',
        severity: 'error',
        message: `Expression not supported: ${preParsed ? stringifyParsedExpr(parsed) : expr.trim()}`,
        loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
        suggestion: {
          message: support.reason
            ? `${support.reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend`
            : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend',
        },
      })
      // Safe Twig empty-string literal — valid in every context the result
      // might land in.
      return "''"
    }

    return this.renderParsedExprToTwig(parsed)
  }

  /**
   * Convert a JS condition (an `if` / ternary / loop-filter test) to a Twig
   * boolean expression, routing through `bf.truthy(...)` unless the
   * expression is structurally already boolean-shaped. See the file header,
   * divergence 1.
   */
  private convertConditionToTwig(expr: string, preParsed?: ParsedExpr): string {
    const twig = this.convertExpressionToTwig(expr, preParsed)
    return this.wrapConditionExpr(expr, twig, preParsed)
  }

  /**
   * Shared helper: given the ORIGINAL JS expression (or its already-parsed
   * tree) and its ALREADY-RENDERED Twig text, wrap the rendered text with
   * `bf.truthy(...)` unless the expression is structurally boolean-shaped.
   * Split from `convertConditionToTwig` so a caller that already lowered the
   * expression for another purpose (e.g. the `presenceOrUndefined` temp bind)
   * doesn't lower it twice.
   */
  private wrapConditionExpr(expr: string, twig: string, preParsed?: ParsedExpr): string {
    return truthyTest(preParsed ? planTest(preParsed, this.operandTypingAt(), NATIVE_SAFE) : planTestOfSource(expr, this.operandTypingAt(), NATIVE_SAFE), twig)
  }

  /** The ToBoolean plan of a loop filter's predicate, typed in the predicate's own scope (#3824). */
  private filterTestPlan(filter: { readonly predicate: ParsedExpr; readonly param: string }): PrimitivePlan {
    return planTest(filter.predicate, this.operandTypingAt(this.scope.enterCallback([filter.param])), NATIVE_SAFE)
  }

  /**
   * Render a full ParsedExpr tree to Twig for top-level (non-filter)
   * expressions where identifiers are signals / template vars.
   */
  private renderParsedExprToTwig(expr: ParsedExpr): string {
    return emitParsedExpr(expr, new TwigTopLevelEmitter(this.emitCtx))
  }

  /** Whether `name` (a signal getter or prop) holds a string value. Carried
   *  for parity with the Perl-family adapters; the Twig emitters don't
   *  consume it (`===`/`!==` always routes through `bf.eq`/`bf.neq`
   *  regardless of operand type). */
  private _isStringValueName(name: string, componentProperty = false, path: readonly string[] = [], scope = this.scope): boolean {
    return this.isStringValueNameAt(name, componentProperty, path, scope)
  }

  /**
   * Parse `cond ? value : undefined` (or `: null`), returning the
   * condition/consequent source spans, else `null`. Used for the
   * attribute-omission rule (#1897).
   */  /** Position-accurate loop-bound-name check — see `this.scope`'s docstring. */
  private isLoopBoundName(name: string): boolean {
    return this.scope.isBound(name)
  }

  /**
   * Whether an attribute-value expression should route through
   * `bf.bool_str` (vs. plain `bf.string`) at its interpolation site.
   * `isExplicitStringCall` is checked FIRST and short-circuits the other
   * three: an explicit `String(x)` call already lowers to `bf.string(x)`,
   * which correctly stringifies a real boolean on its own (see the PHP
   * runtime's `string()` helper's bool branch), so layering `bf.bool_str`
   * on top would run PHP truthiness over the ALREADY-STRINGIFIED text
   * instead of the original boolean. See `isExplicitStringCall`'s docstring
   * in `@barefootjs/jsx`'s `adapters/boolean-result.ts` for the full double-wrap failure mode this
   * guards against.
   */
  private shouldBoolStr(expr: string, name: string): boolean {
    if (isExplicitStringCall(expr)) return false
    return isBooleanResultExpr(expr) || isAriaBooleanAttr(name) || isBooleanTypedPropRef(expr, { propsObjectName: this.propsObjectName, booleanTypedProps: this.booleanTypedProps, isBound: (n) => this.scope.isBound(n) })
  }

  /**
   * Inline a const (any scope) whose initializer is a pure numeric or
   * single-quoted string literal (`const totalPages = 5`, #1897
   * pagination) — function-scope consts never reach the per-render
   * context, so a bare reference would resolve to Undefined.
   *
   * The lookup is a flat name match with no notion of AST scope, so a
   * name bound by the CURRENTLY ENCLOSING loop's item/index/destructure/
   * preamble param never inlines (#2221) — the occurrence may be the
   * loop's own (shadowing) binding, and substituting the outer const's
   * value there renders every iteration with the same hard-coded literal.
   * Position-accurate via the threaded `this.scope` (#2482 Stage 2) — a
   * same-named const elsewhere in the component, outside any loop that
   * shadows it, still inlines.
   */
  private _resolveLiteralConst(name: string): string | null {
    const lit = lookupLiteralConst(name, this.localConstants, n => this.scope.isBound(n))
    if (lit === null) return null
    if (lit.kind === 'number') return numberLiteral(lit.value, null)
    if (lit.kind === 'boolean') return lit.text === 'true' ? 'true' : 'false'
    if (lit.kind === 'null') return 'null'
    return twigStringLiteral(lit.text)
  }

  /**
   * Resolve `IDENT.key` where `IDENT` is a module-scope object-literal const
   * (`variantClasses.ghost`, #1896/#1897) to the looked-up scalar.
   *
   * The lookup is a flat name match on `objectName` with no notion of AST
   * scope, so an enclosing loop callback's own param of the same name
   * (`.map((cfg) => <li>{cfg.x}</li>)` shadowing a module `const cfg = {…}`)
   * still resolved to the OUTER const's member value at every iteration
   * (#2237) — the sibling hazard to #2221's `_resolveLiteralConst`.
   * Position-accurate via the threaded `this.scope` (#2482 Stage 2), passed
   * as `lookupStaticRecordLiteral`'s required guard: a name the CURRENTLY
   * ENCLOSING loop binds never inlines, falling back to the bare `cfg.x`
   * member expression (which a Twig for-loop binds correctly at the
   * shadowed occurrence); a same-named const elsewhere, outside any loop
   * that shadows it, still inlines.
   */
  private _resolveStaticRecordLiteral(objectName: string, key: string): string | null {
    const hit = lookupStaticRecordLiteral(objectName, key, this.localConstants, name => this.scope.isBound(name))
    if (!hit) return null
    return hit.kind === 'number'
      ? hit.text
      : twigStringLiteral(hit.text)
  }

  private _resolveModuleStringConst(name: string): string | null {
    // A loop body may bind a `{% set %}` local that shadows a module const of
    // the same name; never inline inside one (conservative — drop to the
    // bare identifier).
    if (this.inLoop) return null
    const value = this.moduleStringConsts.get(name)
    if (value === undefined) return null
    return twigStringLiteral(value)
  }

  private _recordExprBF101(message: string, reason?: string): void {
    this.errors.push({
      code: 'BF101',
      severity: 'error',
      message,
      loc: { file: this.componentName + '.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: reason
          ? `${reason}\n\nOptions:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend`
          : 'Options:\n1. Use /* @client */ for client-side evaluation\n2. Pre-compute the value in the backend',
      },
    })
  }

  /** Internal hook for higher-order: predicate body re-uses the filter emitter. */
  private _renderTwigFilterExprPublic(expr: ParsedExpr, param: string): string {
    return this.renderTwigFilterExpr(expr, param)
  }
}

export const twigAdapter = new TwigAdapter()

/**
 * Static template text (an element's text run or a literal attribute value,
 * already HTML-escaped) with every brace that could open a Twig tag
 * (`{{`, `{%`, `{#`, or a trailing `{` before the adapter's next tag)
 * printed through an output tag, so Twig renders it as written. A carriage
 * return is printed through an output tag too: Twig's lexer rewrites a
 * `\r\n` or a lone `\r` in template text to `\n`. A brace right before a
 * CR is printed through its tag as well, so it cannot join the CR's tag into
 * a longer opener.
 */
function escapeTwigStaticText(s: string): string {
  return escapeBraceDelimiters(s, '{%#\r', "{{ '{' }}").replaceAll('\r', `{{ ${twigStringLiteral('\r')} }}`)
}
