---
"@barefootjs/perl": minor
"@barefootjs/mojolicious": minor
"@barefootjs/xslate": minor
---

Mojolicious and Text::Xslate: a component without `"use client"` no longer sends its props to the browser, as on Hono. Its template emits no `bf-p` and no `bf-r`, no client JS is built for it, and each `"use client"` component it renders is a hydration root of its own that carries only the props passed to it.

**Breaking.** A server component can no longer contain a function prop to a client component (`BF004`), an event handler or `ref` (`BF005`), a `/* @client */` expression (`BF006`) or a `Context.Provider` (`BF007`). Each error names the fix; adding `"use client"` to the file fixes all four.

Upgrade `BarefootJS.pm` together with the compiler: compiled templates now call `bf->client_root(...)` and `bf->render_from_server(...)`. A child renderer registered with `register_child_renderer` needs no change.

`scope_comment` writes `<` and `>` in its props JSON as `\u003c` / `\u003e`, so a prop value containing `-->` can no longer end the comment of a fragment-rooted component.
