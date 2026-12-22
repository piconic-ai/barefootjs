import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A value no template can compute, read where nothing proves the server renders it',
  given:
    "a component const running a callback with no template form, or a method or getter of an object literal const, that is not a direct read of a known kind: handed whole or inside a value (`value={{ label: joined }}`) to a provider, an imported component, a component's children or a child that only forwards it; or read where its syntax does not say whether it prints (a method returning an element of a list). A static entry written before a spread or computed key with no static value reads as written, whatever that spread or key holds",
  expected: 'the server render shows the computed value',
  actual: 'renders the value empty (or the written entry) with no diagnostic, or fails the server render',
  fixtures: [
    'component-const-unreadable-provided-whole',
    'literal-const-method-unknown-result-read',
  ],
})
