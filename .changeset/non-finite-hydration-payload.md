---
"@barefootjs/perl": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/go-template": patch
---

Write a non-finite number prop as `null` in the hydration payload on every runtime.

The payload (`bf-p`, and the JSON of a fragment root's `<!--bf-scope:…-->` comment) is `JSON.stringify` of the props on the Hono reference, where `NaN`, `Infinity` and `-Infinity` are `null` at any depth.

- **Perl** (Mojolicious, Text::Xslate): the number went to the host's encoder as it was. `Mojo::JSON` wrote it as a string in Perl's own spelling (`"Inf"`, `"NaN"`), so the client hydrated with a string where the server printed a number, and `JSON::PP` wrote a bare `Inf` / `NaN`, which is not JSON, so the payload did not parse.
- **Ruby** (ERB): `JSON.generate` raised on the float, which aborted the render.
- **Go**: a non-finite float in a struct-typed prop (`range: { min: number; max: number }`) failed the render with `json: unsupported value: +Inf`, for a server-only component too. Top-level props, slices and maps already wrote `null`. The `JSON.stringify` helper takes the same encoding. A struct with an embedded field is not rebuilt and still reports the float.
- **Go**: a value of a recursive container type (`type Tree []Tree`, or `type A []B` with `type B []A`) overflowed the stack in `JSON` and the hydration payload, an empty one included. It is now written as the encoder writes it.
- **Python** (Jinja): the default encoder already wrote `null`; a host's own `json_encoder` now never receives the float.

A string that spells such a number (`'Infinity'`, `'nan'`) stays a string. The server HTML still prints the number as JS does (`Infinity`, `-Infinity`, `NaN`).
