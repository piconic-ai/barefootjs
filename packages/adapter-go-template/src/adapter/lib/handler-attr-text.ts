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

/**
 * Whether the text rendered next after `runs[from]` may be a run that starts
 * with a brace. The text of a block opened on the way may be left out; the
 * other branches of a block `from` stands in are never rendered with it.
 */
function braceMayFollow(runs: readonly string[], actions: readonly string[], from: number): boolean {
  // A loop repeats its text, so any run in the attribute may be next.
  if (actions.some(action => blockKeyword(action) === 'range')) return runs.some(opensBrace)
  // Blocks opened since `from`, and not closed.
  let opened = 0
  let otherBranch = false
  for (let i = from; i < actions.length; i++) {
    const keyword = blockKeyword(actions[i])
    if (keyword === 'if' || keyword === 'with') opened++
    else if (keyword === 'else' && opened === 0) otherBranch = true
    else if (keyword === 'end' && opened > 0) opened--
    else if (keyword === 'end') otherBranch = false
    const run = runs[i + 1]
    if (otherBranch || run === '') continue
    if (opensBrace(run)) return true
    if (opened === 0) return false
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
