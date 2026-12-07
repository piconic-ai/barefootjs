import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Client child rendered in another unit than its host',
  given:
    'a `"use client"` component written inside a `<Region>` or a `data-bf-permanent` node whose host component is outside it',
  expected:
    'the child is an independent root: no `bf-h` / `bf-m`, a root marker `bf-r` and a `bf-p` payload of its own, so the router can replace or keep it without its host',
  actual:
    'renders the child as a slot of its host: it keeps `bf-h` / `bf-m` and carries no root marker or payload of its own',
  fixtures: [
    'unit-region-child-independent-root',
    'unit-permanent-child-independent-root',
    'unit-same-unit-child-keeps-host-link',
    'scope-id-permanent-in-region',
  ],
})
