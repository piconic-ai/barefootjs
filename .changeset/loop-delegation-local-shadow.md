---
"@barefootjs/jsx": patch
---

Fix delegated events on keyed loops when a user binding has the same name as a local of the generated row lookup (`key`, `li`, `target`, ...). Such a handler could fail to parse, throw, read the generated value instead of yours, or never find its row. A `key` that contains the loop parameter's name inside a string (`key={"v-" + v}`) now finds its row too.
