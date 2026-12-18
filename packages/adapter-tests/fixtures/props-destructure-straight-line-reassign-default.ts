import { defineSharedFixture, type SharedFixtureSpec } from './_helpers'
import { spec as supplied } from './props-destructure-straight-line-reassign'

export const spec: SharedFixtureSpec = {
  ...supplied,
  id: 'props-destructure-straight-line-reassign-default',
  description: 'A reassigned body destructure renders the updated default when the prop is omitted',
  props: {},
  interactions: [
    { type: 'expectText', selector: 'p', text: 'x!' },
    { type: 'click', selector: 'p' },
    { type: 'expectAttribute', selector: 'p', attribute: 'data-clicked', value: 'x!' },
  ],
}

export const fixture = defineSharedFixture(spec)
