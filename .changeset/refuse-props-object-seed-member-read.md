---
"@barefootjs/jsx": minor
---

Template adapters other than go-template now report BF101 when the server render reads a member of a signal or memo that holds the whole props object, such as `createMemo(() => ({ ...props }))` read as `m().title`.

Their templates have no variable for `props` itself, so such a read rendered empty or failed at render time. A signal or memo that is just the props object (`props`, `({ ...props })`), or is computed from one that is, is also no longer written into these templates when the server never reads it, which fixes a render failure on ERB and Mojolicious.

**Breaking.** A component that built and rendered correctly can be refused now, where the read did not show in the server output: the prop was not passed, or the read sat in a condition that was false on the server or in a `.map` over an empty list. Read the prop from `props` where it is used, or defer the read with `/* @client */`. For a read in a `.map` preamble local, put the marker on the whole `.map`.
