"use client"

import { createSignal } from '@barefootjs/client'

// A UI-registry component (`ui/<name>/index`) whose directory name is not its
// export's snake_case key: compiled callers reach it as `like_chip`, while the
// manifest lists it under `ui/like-chip/index`.
export function LikeChip(props: { label: string }) {
  const [liked, setLiked] = createSignal(false)
  return (
    <li className="like-chip">
      <button className="like-chip-button" onClick={() => setLiked(!liked())}>
        {props.label}: {liked() ? 'liked' : 'not liked'}
      </button>
    </li>
  )
}
