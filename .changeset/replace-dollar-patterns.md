---
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
---

`.replace` and `.replaceAll` with a string pattern now expand `$` patterns in the replacement on the template adapters, as JavaScript and Hono do. `$$` becomes `$`, `$&` the match, `` $` `` the text before it and `$'` the text after it; `$1` and `$<name>` stay literal, since a string pattern has no captures.

**Breaking.** These sequences were rendered literally before. To keep a literal `$` before `$`, `&`, a backquote or an apostrophe, write it as `$$` (`'$$&'` renders `$&`).
