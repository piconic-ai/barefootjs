---
"@barefootjs/jsx": patch
---

Template adapters other than go-template now report BF101 when the server render reads a member of a signal or memo that holds the whole props object, such as `createMemo(() => ({ ...props }))` read as `m().title`.

Their templates have no variable for `props` itself, so the read rendered empty or failed at render time, and matched only when the prop was not passed. Read the prop from `props` where it is used, or defer the read with `/* @client */`.
