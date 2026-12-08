import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Client child passed as children to a component that places them in another unit',
  given:
    'a `"use client"` component written as the children of a component that renders them inside a `<Region>` or a `data-bf-permanent` node, in a host outside that unit',
  expected:
    'the child is an independent root of the unit its callee places it in: no `bf-h` / `bf-m`, a root marker `bf-r` and a `bf-p` payload of its own, so the router can replace or keep it without its host',
  actual:
    'renders the child as a slot of its host, in the host\'s unit: it keeps `bf-h` / `bf-m` and carries no root marker or payload of its own, because the children are rendered before the callee that places them is known',
  fixtures: ['scope-id-children-through-region-layout'],
})
