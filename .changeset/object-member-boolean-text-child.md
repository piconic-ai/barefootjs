---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
---

The template adapters now render nothing for a boolean member of an object-typed prop, as Hono and the client do: `<p>{props.cfg.on}</p>` printed `true` (`1` on Mojolicious and Xslate).

This covers a member read directly, behind `??` or `||`, in a ternary, through a const, signal or memo, and off a loop row. Two reads still print the boolean: an alias of a signal or memo getter (`const read = shown`), and, on Go, a memo such as `createMemo(() => props.cfg.off ?? 'none')` read through a const (`const via = shown()`) or behind another `??`.

On Mojolicious and Xslate, a number member holding an infinity now prints `Infinity` / `-Infinity`, not `Inf` / `-Inf`.

The compiler has to resolve the member's type. A value of a `Record<string, boolean>` or of an `any` prints as before, and so does a member of a utility type (`Readonly<Cfg>`, `Pick<Cfg, 'on'>`), an indexed access type (`Root['cfg']`) or a generic type (`Box<boolean>`).
