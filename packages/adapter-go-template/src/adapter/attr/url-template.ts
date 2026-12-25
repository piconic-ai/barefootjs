/**
 * The template literal of a URL attribute (`href={`/p/${a}`}`).
 *
 * html/template escapes a value in a URL by the part of the URL the text
 * before it has reached: the start (where it also filters the scheme), the
 * path, or the query. After a branch whose arms reach different parts it
 * cannot tell, and the render fails on the next value ("appears in an
 * ambiguous context within a URL"). Such a branch is split by the part its
 * arms reach, and takes the rest of the attribute into each side, so
 * html/template settles every value from the literal text that renders before
 * it, and escapes it as it does there.
 */

import { escapesByUrlPart, escapeGoStaticText, escapeGoUrlText, GO_ACTION_BRACE, isGoUrlAttrName, urlTextStart } from '../lib/go-emit.ts'

/** What an expression part shows html/template: a value it escapes, or literal text of a nested template literal. */
export type UrlValueStep = 'value' | { readonly text: string }

/** One tested arm of a branch: its Go condition, and its literal text. */
export interface UrlBranchArm {
  readonly when: string
  readonly text: string
}

/** A choice between literal texts. At most one arm's condition holds. */
export interface UrlBranch {
  readonly kind: 'branch'
  /** Actions that declare what the conditions read. */
  readonly preamble: string
  readonly arms: readonly UrlBranchArm[]
  /** The text when no arm is taken, or null when the branch has no such arm and prints nothing. */
  readonly otherwise: string | null
}

/** One part of the template literal, its expressions already rendered. */
export type UrlPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'value'; readonly go: string; readonly steps: readonly UrlValueStep[] }
  | UrlBranch

/** `{{if …}}…{{else if …}}…{{else}}…{{end}}` over the arms, each text printed by `write`. */
export function writeBranch(branch: UrlBranch, write: (text: string) => string): string {
  const arms = branch.arms.map(({ when, text }, i) => `${i === 0 ? '{{if' : '{{else if'} ${when}}}${write(text)}`)
  const otherwise = branch.otherwise === null ? '' : `{{else}}${write(branch.otherwise)}`
  return `${branch.preamble}${arms.join('')}${otherwise}{{end}}`
}

/** The part of the URL html/template has reached (its `urlPart`); `mixed` when it cannot tell. */
type UrlPosition = 'start' | 'path' | 'query' | 'mixed'

/** How the attribute is read: `escape` is the HTML escape of its literal text. */
interface UrlAttr {
  readonly name: string
  readonly escape: (text: string) => string
}

/**
 * How many times one attribute may write the rest of it into a side of a
 * split branch. Each split has at most three sides, one for each part of the
 * URL, and a side only moves forward in the URL, so the copies grow with the
 * cube of the number of branches: an ordinary attribute stays far below.
 */
const MAX_REST_COPIES = 64

/** The pieces joined as the attribute's value text, or null when its branches need more copies than `MAX_REST_COPIES`. */
export function joinUrlPieces(attr: UrlAttr, pieces: readonly UrlPiece[]): string | null {
  const copies = { left: MAX_REST_COPIES }
  const text = joinFrom({ ...attr, copies }, pieces, { position: 'start', begun: false })
  return copies.left < 0 ? null : text
}

interface UrlWriter extends UrlAttr {
  readonly copies: { left: number }
}

/**
 * Where the pieces stand. `begun`: every render that gets here prints literal
 * text before this point that begins the URL (`escapeGoUrlText`), counting
 * only the attribute's own text, not that of an arm that may not be taken.
 */
interface UrlCursor {
  readonly position: UrlPosition
  readonly begun: boolean
}

function joinFrom(attr: UrlWriter, pieces: readonly UrlPiece[], cursor: UrlCursor): string {
  let { position, begun } = cursor
  let output = ''
  for (const [i, piece] of pieces.entries()) {
    if (piece.kind === 'text') {
      output += writeText(attr, piece.text, begun)
      position = positionAfter(position, piece.text)
      begun ||= beginsUrl(piece.text)
      continue
    }
    if (piece.kind === 'value') {
      output += piece.go
      for (const step of piece.steps) if (step !== 'value') position = positionAfter(position, step.text)
      continue
    }
    const from = position
    const ends = new Set(branchTexts(piece).map(text => positionAfter(from, text)))
    const rest = pieces.slice(i + 1)
    if (ends.size > 1 && escapesByUrlPart(attr.name) && readsMixedPosition(attr, rest, begun)) {
      return output + splitBranch(attr, piece, rest, { position, begun })
    }
    const known = begun
    output += writeBranch(piece, text => writeText(attr, text, known))
    position = ends.size > 1 ? 'mixed' : [...ends][0]
  }
  return output
}

/** Every text the branch may print, the empty one of a missing last arm included. */
function branchTexts(branch: UrlBranch): string[] {
  return [...branch.arms.map(arm => arm.text), branch.otherwise ?? '']
}

/**
 * `branch` split by the position its arms reach, with `rest`, the pieces
 * after it, written once for each position. The arms that reach the same one
 * stay a branch of their own before it.
 */
function splitBranch(attr: UrlWriter, branch: UrlBranch, rest: readonly UrlPiece[], { position, begun }: UrlCursor): string {
  const write = (text: string): string => writeText(attr, text, begun)
  const lastEnd = positionAfter(position, branch.otherwise ?? '')
  const sides = new Map<UrlPosition, UrlBranchArm[]>([[lastEnd, []]])
  for (const arm of branch.arms) {
    const end = positionAfter(position, arm.text)
    sides.set(end, [...(sides.get(end) ?? []), arm])
  }
  const withRest = (side: UrlBranch, end: UrlPosition): string => {
    if (--attr.copies.left < 0) return ''
    const text = side.arms.length > 0 ? writeBranch(side, write) : write(side.otherwise ?? '')
    return text + joinFrom(attr, rest, { position: end, begun: begun || branchTexts(side).every(beginsUrl) })
  }
  const heads: string[] = []
  for (const [end, arms] of sides) {
    if (end === lastEnd) continue
    // The condition of the side leaves its last arm as the only one left.
    const side = { ...branch, preamble: '', arms: arms.slice(0, -1), otherwise: arms[arms.length - 1].text }
    const when = arms.length === 1 ? arms[0].when : `or ${arms.map(arm => `(${arm.when})`).join(' ')}`
    heads.push(`${heads.length === 0 ? '{{if' : '{{else if'} ${when}}}${withRest(side, end)}`)
  }
  const last = withRest({ ...branch, preamble: '', arms: sides.get(lastEnd) ?? [] }, lastEnd)
  return `${branch.preamble}${heads.join('')}{{else}}${last}{{end}}`
}

/** Whether html/template escapes a value of `pieces` before literal text settles a mixed position. */
function readsMixedPosition(attr: UrlAttr, pieces: readonly UrlPiece[], begun: boolean): boolean {
  // A literal brace that prints through an action is a value too.
  const printsBrace = (text: string): boolean => writeText(attr, text, begun).includes(GO_ACTION_BRACE)
  for (const piece of pieces) {
    if (piece.kind === 'value') {
      for (const step of piece.steps) {
        if (step === 'value' || escapeGoStaticText(step.text).includes(GO_ACTION_BRACE)) return true
        if (opensQuery(step.text)) return false
      }
      continue
    }
    const texts = piece.kind === 'text' ? [piece.text] : branchTexts(piece)
    if (texts.some(printsBrace)) return true
    if (texts.every(opensQuery)) return false
  }
  return false
}

/**
 * Literal text, escaped. Only a URL attribute html/template knows by its
 * whole name keeps a brace as text (`isGoUrlAttrName`).
 */
function writeText(attr: UrlAttr, text: string, begun: boolean): string {
  const html = attr.escape(text)
  return isGoUrlAttrName(attr.name) ? escapeGoUrlText(html, begun) : escapeGoStaticText(html)
}

function beginsUrl(text: string): boolean {
  return urlTextStart(text) !== -1
}

function opensQuery(text: string): boolean {
  return /[#?]/.test(text)
}

/** html/template's `tURL` over literal text. A brace that prints through an action is not text. */
function positionAfter(position: UrlPosition, text: string): UrlPosition {
  if (opensQuery(text)) return 'query'
  if (position !== 'start') return position
  return /[^ \t\n\f\r]/.test(escapeGoStaticText(text).replaceAll(GO_ACTION_BRACE, '')) ? 'path' : 'start'
}
