---
"@barefootjs/jsx": patch
---

Treat an argument of `get` / `has` / `set` / `add` / `delete` as possibly written when the receiver can visibly run its own method instead of a built-in collection's: an object literal or class declaring it in one of the receiver's branches or assignments, or a direct replacement on the instance. The output kept the value from before such a write; it now reports BF101, which `/* @client */` escapes. A receiver from a source that is not followed (an import, a parameter, a call result, a container slot) is unchanged.
