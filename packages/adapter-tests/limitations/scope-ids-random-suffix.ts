import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Scope ids are not position-derived',
  given:
    'a component rendered by the adapter: a root the host places, a child of a compiled parent, a row of a loop, an instance inside a region or a permanent node',
  expected:
    'every `bf-s` is `Name_<6 base36>` plus the unit tag, derived from where the instance renders (spec/scope-ids.md), so the same page renders the same ids on every request and in every adapter',
  actual:
    'renders ids with a suffix of its own (a random one, or a counter in render order), so ids differ from the reference and from render to render',
  fixtures: [
    'scope-id-slot-children',
    'scope-id-keyed-loop',
    'scope-id-index-key-loop',
    'scope-id-nested-loops',
    'scope-id-duplicate-keys',
    'scope-id-row-key-shapes',
    'scope-id-unkeyed-loop',
    'fragment-root-keyed-loop-row',
    'loop-row-child-own-child-row-prop-portal',
    'scope-id-two-roots',
    'scope-id-empty-row-key',
  ],
})
