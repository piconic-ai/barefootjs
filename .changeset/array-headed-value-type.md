---
"@barefootjs/jsx": patch
"@barefootjs/go-template": patch
---

An untyped signal, memo or const that only starts with an array literal (`['sm', 'md'].includes(size()) ? 'a' : 'b'`, `['y', 'z'].length + 1`, `['a', 'b'].join('-') + '!'`) is typed by what it yields, not as an array. go-template rendered such a memo empty, and refused the signal form with BF101.
