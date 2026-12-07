'use client'

import { createMemo, createSignal } from '@barefootjs/client'

/**
 * Components for the first hydration of a conditional (`e2e/blog-scope-ids.spec.ts`,
 * spec/scope-ids.md "Ownership across units"). The first pass of a conditional
 * may rebuild what the server rendered; a child the server rendered in another
 * unit than its host (here: inside a `data-bf-permanent` node) is an independent
 * root and has to stay the one node the server rendered.
 */
interface ChipProps {
  label: string
}

/** A stateful leaf, so a duplicate, a lost handler or a swapped payload is visible. */
export function Chip(props: ChipProps) {
  const [n, setN] = createSignal(0)
  return (
    <button className="chip" type="button" data-label={props.label} onClick={() => setN((v) => v + 1)}>
      {props.label}: <span className="v">{n()}</span>
    </button>
  )
}

interface ChipBoardProps {
  rows: string[]
}

/**
 * One element conditional that holds, side by side: a hosted `Chip` (same unit as
 * the board), an independent `Chip` of the same name (inside a permanent node),
 * and the rows of a keyed loop, every row an independent root.
 */
export function ChipBoard(props: ChipBoardProps) {
  const [open, setOpen] = createSignal(true)
  return (
    <section className="chip-board">
      <button className="chip-toggle" type="button" onClick={() => setOpen((o) => !o)}>
        toggle
      </button>
      {open() ? (
        <div className="chips-open">
          <Chip label="hosted" />
          <div className="chip-perm" data-bf-permanent="chip-board-single">
            <Chip label="independent" />
          </div>
          <div className="chip-rows" data-bf-permanent="chip-board-rows">
            {props.rows.map((r) => (
              <Chip key={r} label={r} />
            ))}
          </div>
        </div>
      ) : (
        <p className="chips-closed">closed</p>
      )}
    </section>
  )
}

interface Group {
  id: string
  tracks: string[]
}

interface DeckProps {
  groups: Group[]
}

/**
 * Keyed groups, each holding a permanent node with keyed `Chip` rows, and the
 * groups reuse the same row keys. The server renders the groups in the order
 * the data has; the browser's first pass renders them reversed (`document` is
 * not defined on the server).
 */
export function Deck(props: DeckProps) {
  const [open] = createSignal(true)
  const [browser] = createSignal(typeof document !== 'undefined')
  const ordered = createMemo(() => (browser() ? [...props.groups].reverse() : props.groups))
  return (
    <div className="deck">
      {open() ? (
        <div className="deck-groups">
          {ordered().map((g) => (
            <section key={g.id} className="deck-group" data-group={g.id}>
              <div className="deck-tracks" data-bf-permanent={`deck-${g.id}`}>
                {g.tracks.map((t) => (
                  <Chip key={t} label={`${g.id}/${t}`} />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  )
}
