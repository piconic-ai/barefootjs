---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
---

The template adapters now render nothing for a boolean member of an object-typed prop, as Hono and the client do: `<p>{props.cfg.on}</p>` printed `true` (`1` on Mojolicious and Xslate).

This covers a member read directly, behind `??` or `||`, in a ternary, through a const, signal or memo, and off a loop row. On Go, a memo such as `createMemo(() => props.cfg.off ?? 'none')` now also keeps the boolean `false`, where it held the string `false`, which is truthy.

On Mojolicious and Xslate, a number member holding an infinity now prints `Infinity` / `-Infinity`, not `Inf` / `-Inf`.

The compiler has to know the member's type. A value of a `Record<string, boolean>` or of an `any` prints as before.
