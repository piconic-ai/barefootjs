---
"@barefootjs/go-template": minor
"@barefootjs/jsx": minor
---

The Go adapter now settles every server-read signal, memo and child-prop seed: it either emits a constructor value that computes it or records BF101 at the declaration, instead of leaving a zero value the template then renders.

Shapes the Go evaluator did not compute before (array filters and slices, `split`, `at`, nullish and conditional fallbacks over module values) are now computed at construction. Two shapes still have no Go form and are refused with a remedy: a `split` result read from a signal or memo (`go-constructor-nested-method`) and the same shape passed to a child prop (`go-constructor-child-prop`); mark the declaration `/* @client */` to render it after hydration. `@barefootjs/jsx` exports `walkServerReads` and lets an adapter tell the expression serializer which methods its evaluator supports.

A child component's server-read inputs are now found however it reads them (destructured name, `props.x`, bracket, rest, default, pass-through), and a provider or default context value under a key such as `onDuty` is kept unless the member is a callback.
