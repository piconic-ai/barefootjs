/**
 * The literal JavaScript text of an event-handler attribute
 * (`onclick={`f(${id})`}`). html/template parses it to choose how each action
 * in it is escaped, one run of text between two actions at a time.
 */

import type { AttrValueEmitter } from '@barefootjs/jsx'

import { escapeGoStaticText } from './go-emit.ts'
import { emitRawTextLiteral } from './raw-text-literal.ts'

/** One Go action, its quoted strings read whole. */
const GO_ACTION = /\{\{(?:"(?:[^"\\]|\\.)*"|`[^`]*`|[^"`])*?\}\}/gs

/** A brace the adapter prints through an action (`escapeGoStaticText`): a character of its run. */
const BRACE_ACTION = escapeGoStaticText('{')

/** The keyword of an action that opens, splits or closes a block. */
const BLOCK_KEYWORD = /^\{\{-?\s*(if|with|range|else|end)\b/

/** An `else` that takes every remaining case, unlike `{{else if …}}`. */
const PLAIN_ELSE = /^\{\{-?\s*else\s*-?\}\}$/

/** A final `$` that no `\` escapes. */
const FINAL_DOLLAR = /(?<!\\)(?:\\\\)*\$$/

/**
 * `$` typed as JavaScript: html/template prints it as written in code, and
 * escapes it to the same character in a string or a template literal.
 */
const DOLLAR_ACTION = emitRawTextLiteral('js', '$')

/**
 * `rendered`, an attribute as emitted, with a brace of its handler text
 * printed as the character it is in a JavaScript template literal. It reads
 * the finished attribute, so it covers every form a value is emitted in.
 */
export function keepHandlerBraces(name: string, rendered: string): string {
  if (!name.toLowerCase().startsWith('on')) return rendered
  // The text before `actions[i]` is `runs[i]`; the last run has no action.
  const runs = ['']
  const actions: string[] = []
  let end = 0
  for (const { 0: action, index } of rendered.matchAll(GO_ACTION)) {
    runs[runs.length - 1] += rendered.slice(end, index)
    end = index + action.length
    if (action === BRACE_ACTION) {
      runs[runs.length - 1] += action
    } else {
      actions.push(action)
      runs.push('')
    }
  }
  runs[runs.length - 1] += rendered.slice(end)
  return runs
    .map((run, i) => (FINAL_DOLLAR.test(run) && braceMayFollow(runs, actions, i) ? printFinalDollar(run) : run) + (actions[i] ?? ''))
    .join('')
}

/** An open block on the way from a run to the text rendered next after it. */
interface OpenBlock {
  /** Whether some path gets to the block with no text rendered. */
  readonly entered: boolean
  /** Whether some path gets through a branch already read with no text rendered. */
  readonly passed: boolean
  /** Whether one of the branches is always taken. */
  readonly hasElse: boolean
}

/** A block the run itself stands in: its other branches are never rendered with the run. */
const ENCLOSING_BLOCK: OpenBlock = { entered: false, passed: false, hasElse: true }

/**
 * Whether the text rendered next after `runs[from]` may be a run that starts
 * with a brace, on some path through the blocks between the two. An action
 * that prints a value counts as no text.
 */
function braceMayFollow(runs: readonly string[], actions: readonly string[], from: number): boolean {
  // A loop repeats its text, so any run in the attribute may be next.
  if (actions.some(action => blockKeyword(action) === 'range')) return runs.some(opensBrace)
  const blocks: OpenBlock[] = []
  // Whether some path gets here with no text rendered since `runs[from]`.
  let reached = true
  for (let i = from; i < actions.length; i++) {
    const keyword = blockKeyword(actions[i])
    if (keyword === 'if' || keyword === 'with') {
      blocks.push({ entered: reached, passed: false, hasElse: false })
    } else if (keyword !== undefined) {
      const block = blocks.pop() ?? ENCLOSING_BLOCK
      const passed: boolean = block.passed || reached
      if (keyword === 'end') {
        reached = passed || (block.entered && !block.hasElse)
      } else {
        blocks.push({ ...block, passed, hasElse: block.hasElse || PLAIN_ELSE.test(actions[i]) })
        reached = block.entered
      }
    }
    const run = runs[i + 1]
    if (run === '') continue
    if (reached && opensBrace(run)) return true
    reached = false
  }
  return false
}

function blockKeyword(action: string): string | undefined {
  return BLOCK_KEYWORD.exec(action)?.[1]
}

function opensBrace(run: string): boolean {
  return run.startsWith('{') && !run.startsWith(BRACE_ACTION)
}

/** `run` with its final `$` printed through `DOLLAR_ACTION`. */
function printFinalDollar(run: string): string {
  const text = run.slice(0, -1)
  // The Go lexer would read a `{` and the action after it as `{{`: the left
  // trim marker drops the space that keeps them apart.
  return text.endsWith('{') ? `${text} ${DOLLAR_ACTION.replace('{{', '{{- ')}` : text + DOLLAR_ACTION
}

/** `emitter` with `keepHandlerBraces` applied to every value that can hold actions. */
export function withHandlerBraces(emitter: AttrValueEmitter): AttrValueEmitter {
  return {
    ...emitter,
    emitExpression: (value, name) => keepHandlerBraces(name, emitter.emitExpression(value, name)),
    emitTemplate: (value, name) => keepHandlerBraces(name, emitter.emitTemplate(value, name)),
  }
}

/** The quote of the JavaScript string (or template literal) a place in handler text stands in, or '' in code. */
export type JsQuote = '' | '"' | "'" | '`'

/**
 * `quote` after literal handler text. It chooses only how a value is spelled,
 * never whether html/template escapes it: in code html/template writes a value
 * as a JavaScript literal of its Go type, so a number has to stay a number,
 * and in a string it prints Go's own text of the value, so a number has to be
 * spelled as JavaScript does first. Comments and regular expressions are not
 * read.
 */
export function quoteAfter(quote: JsQuote, text: string): JsQuote {
  let current = quote
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (current !== '') current = ch === current ? '' : current
    else if (ch === '"' || ch === "'" || ch === '`') current = ch
  }
  return current
}
