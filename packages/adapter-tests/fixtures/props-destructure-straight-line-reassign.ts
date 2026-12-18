import { defineSharedFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'props-destructure-straight-line-reassign',
  componentName: 'PropsDestructureStraightLineReassign',
  sourceRoot: 'fixture',
  description: 'A reassigned body destructure renders the updated supplied prop, which its click handler also reads',
  props: { b: 'y' },
  interactions: [
    { type: 'expectText', selector: 'p', text: 'y!' },
    { type: 'click', selector: 'p' },
    { type: 'expectAttribute', selector: 'p', attribute: 'data-clicked', value: 'y!' },
  ],
}

export const fixture = defineSharedFixture(spec)
