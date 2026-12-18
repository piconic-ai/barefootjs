'use client'

export function PropsDestructureStraightLineReassign(props: { b?: string }) {
  let { b: local = 'x' } = props
  local = local + '!'
  return <p onClick={(event) => { event.currentTarget.dataset.clicked = local }}>{local}</p>
}
