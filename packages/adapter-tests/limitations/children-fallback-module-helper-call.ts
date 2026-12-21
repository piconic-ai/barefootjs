import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A children fallback that calls a module function',
  given:
    'a component const initialized `props.children ?? fallback()`, where `fallback` is a module function returning a string, read in text with the children absent',
  expected: 'the fallback\'s string renders, escaped (`&lt;s&gt;missing&lt;/s&gt;`)',
  actual: 'renders the const empty with no diagnostic (the render fails on go-template and Mojolicious, and the client-only render is empty too)',
  fixtures: [
    'component-const-children-fallback-module-call',
  ],
})
