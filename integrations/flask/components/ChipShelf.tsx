"use client"

import { LikeChip } from './ui/like-chip'

// Renders the UI-registry `LikeChip` as loop rows. Each row is the root of a
// child with no slot, so it mints its own `<Name>_<suffix>` scope id.
function ChipShelf({ labels }: { labels: string[] }) {
  return (
    <ul className="chip-shelf">
      {labels.map((label) => (
        <LikeChip key={label} label={label} />
      ))}
    </ul>
  )
}

export default ChipShelf
