---
"@barefootjs/jsx": minor
"@barefootjs/go-template": patch
---

The SSR seed plan now carries the refusal text and remedy of the legacy server-value passes, so one reporter decides and emits every plan-covered server-value refusal (BF101) with the same message, location and count as before. `refuseUninlinableSeedCalls` is gone; the other five passes keep only the checks no plan step can express (a declaration without a step, a template position), each with a header comment that says why. `@barefootjs/jsx` no longer exports the individual `refuse*` passes or `refusalOwner`; adapters call `refuseSettledSeeds` with a settlement recorder. No diagnostic changes.

The serialized plan's `reason` values are unchanged.
