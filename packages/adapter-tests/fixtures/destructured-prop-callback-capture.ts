import { defineSharedFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'destructured-prop-callback-capture',
  componentName: 'DestructuredPropCallbackCapture',
  sourceRoot: 'fixture',
  description: 'A filter callback keeps its row binding and captures the outer destructured prop through init',
  props: { rows: [{ on: false }, { on: true }], flag: true },
  interactions: [
    { type: 'expectText', selector: 'button', text: '1/0' },
    { type: 'click', selector: 'button' },
    { type: 'expectText', selector: 'button', text: '1/1' },
  ],
}

export const fixture = defineSharedFixture(spec)
