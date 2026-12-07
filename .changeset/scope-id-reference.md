---
"@barefootjs/shared": minor
---

Add the reference for deterministic, position-only scope ids (`spec/scope-ids.md`): `fnv1a32`, `rowPath`, `rowKeyText`, `escapeUnitName`, `unitTag`, `asyncTag`, `scopeId`, `scopeIdInput`, `mintScopeId` and `browserScopeId`, with `DOCUMENT_UNIT` and the `ScopePosition`, `ScopeUnit` and `ScopeRowKey` types. An id carries the tag of the unit it was minted in (the document, a region, a permanent node, a fragment), so ids from different units never coincide in a document the router assembles, and the ordinal of each async boundary around it, so ids do not depend on which promise settles first. Nothing uses them yet; the adapters adopt them in later releases.
