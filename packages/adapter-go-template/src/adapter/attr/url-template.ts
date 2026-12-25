/**
 * The template literal of a URL attribute (`href={`/p/${a}`}`).
 *
 * html/template escapes a value in a URL by the part of the URL the text
 * before it has reached: the start (where it also filters the scheme), the
 * path, or the query. After a branch whose arms reach different parts it
 * cannot tell, and the render fails on the next value ("appears in an
 * ambiguous context within a URL"). Such a branch takes the rest of the
 * attribute into each of its arms, so html/template settles every value from
 * the literal text that renders before it, and escapes it as it does there.
 */

import { escapesByUrlPart, escapeGoStaticText, escapeGoUrlText, GO_ACTION_BRACE, isGoUrlAttrName, urlTextStart } from '../lib/go-emit.ts'

/** What an expression part shows html/template: a value it escapes, or literal text of a nested template literal. */
export type UrlValueStep = 'value' | { readonly text: string }

/** One arm of a branch: the action that opens it, and its literal text. */
export interface UrlBranchArm {
  readonly head: string
  readonly text: string
}

/** One part of the template literal, its expressions already rendered. */
export type UrlPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'value'; readonly go: string; readonly steps: readonly UrlValueStep[] }
  /** `exhaustive`: one of the arms is always taken. */
  | { readonly kind: 'branch'; readonly arms: readonly UrlBranchArm[]; readonly exhaustive: boolean }

/** The part of the URL html/template has reached (its `urlPart`); `mixed` when it cannot tell. */
type UrlPosition = 'start' | 'path' | 'query' | 'mixed'

/** How the attribute is read: `escape` is the HTML escape of its literal text. */
interface UrlAttr {
  readonly name: string
  readonly escape: (text: string) => string
}

/** The pieces joined as the attribute's value text. */
export function joinUrlPieces(attr: UrlAttr, pieces: readonly UrlPiece[]): string {
  return joinFrom(attr, pieces, { position: 'start', begun: false })
}

/**
 * Where the pieces stand. `begun`: every render prints literal text before
 * this point that begins the URL (`escapeGoUrlText`), counting only the
 * attribute's own text, not that of an arm that may not be taken.
 */
interface UrlCursor {
  readonly position: UrlPosition
  readonly begun: boolean
}

function joinFrom(attr: UrlAttr, pieces: readonly UrlPiece[], cursor: UrlCursor): string {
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
    const ends = new Set(piece.arms.map(arm => positionAfter(from, arm.text)))
    if (!piece.exhaustive) ends.add(from)
    const rest = pieces.slice(i + 1)
    if (ends.size > 1 && escapesByUrlPart(attr.name) && readsMixedPosition(attr, rest, begun)) {
      return output + splitBranch(attr, piece, rest, { position, begun })
    }
    output += piece.arms.map(arm => arm.head + writeText(attr, arm.text, begun)).join('') + '{{end}}'
    position = ends.size > 1 ? 'mixed' : [...ends][0]
  }
  return output
}

/** `branch` with `rest`, the pieces after it, written into each arm. */
function splitBranch(
  attr: UrlAttr,
  branch: Extract<UrlPiece, { kind: 'branch' }>,
  rest: readonly UrlPiece[],
  { position, begun }: UrlCursor,
): string {
  const arms = branch.arms.map(({ head, text }) =>
    head + writeText(attr, text, begun)
      + joinFrom(attr, rest, { position: positionAfter(position, text), begun: begun || beginsUrl(text) }))
  if (!branch.exhaustive) arms.push('{{else}}' + joinFrom(attr, rest, { position, begun }))
  return arms.join('') + '{{end}}'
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
    const texts = piece.kind === 'text' ? [piece.text] : piece.arms.map(arm => arm.text)
    if (texts.some(printsBrace)) return true
    if (texts.every(opensQuery) && (piece.kind === 'text' || piece.exhaustive)) return false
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
