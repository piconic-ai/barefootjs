# Scope ids

Every component instance a server render emits is named by its scope id, the value of
`bf-s` (and of `bf-h`, `bf-po` and `bf-scope:` comments derived from it). This document
is the contract for how a server render mints those ids. Design discussion: #4102.

## Requirements

1. **Deterministic.** The same input renders the same bytes, so ETag/304, CDNs that compare
   bodies and SSG diffs work. The input is the data the page renders, not the time or a
   random source.
2. **Unique in the document.** No two instances in one document share an id, including a
   document the router assembles from several responses (a region swap keeps the shell and
   the regions whose content did not change).
3. **Prevented statically.** Uniqueness is the server's job, settled at compile time or render
   time. The browser never renames an id it received.
4. **Position-only.** An id is derived from where the instance is rendered, never from its
   props. A server-only prop must not be recoverable from, or change, an id.

An id holds across renders only while its position does: if the data changes (a row is
added, a key changes), the ids that depend on it change. That is the intended trade.

## Format

`<Name>_<suffix>`: the component name, `_`, and 6 lowercase base36 characters. The name
prefix is what `[bf-s^="Name_"]` selectors match. The suffix length is fixed at 6.

## Positions

An instance is in one of two positions.

- **Child.** A compiled parent rendered it. Its position is the parent's slot scope (the
  `__bfScope` the parent passes, e.g. `Page_k3x9qa_s2`) and its **row path**: the key of
  every loop around the call since the nearest instance that minted its own id, outermost
  first, or the row index when a loop has no key. The row path is empty outside loops. It
  must hold *every* such loop: keying only the innermost row still repeats ids across the
  outer rows. A component that takes its host's scope instead of minting one (a
  non-interactive component) does not reset the path: it passes the path it received on to
  its children, extended by its own loops, because its children's slot scopes are the same
  in every row.
- **Root.** Nothing compiled placed it: a component written directly in a hand-written
  template, or the top of a compiled tree. Its position is its **id namespace** and its name.
  The namespace is `''` at the top of a document. `<Region>` opens a namespace named by its
  region id, so a root inside a region does not take ids from roots outside it (the router
  swaps regions independently). A response rendered to be inserted into another document
  (a fragment endpoint) declares a namespace that distinguishes it from every other
  insertion, for example including its page or cursor.

## Derivation

The hash input for a position and an occurrence number `k`. Fields are joined by NUL
(`\0`):

| Position | Fields |
|---|---|
| child | `c`, parent slot scope, row path, name, `k` |
| root | `r`, namespace, name, `k` |

The row path is the concatenation of `<n>:<text>` for each key, where `<text>` is the key's
text and `<n>` its UTF-8 byte length. Appending keys to a received path therefore equals
encoding the whole list (`rowPath` in the reference), so a component can pass the encoded
path down as an opaque string. A string key is its own text; an integer key (or row
index) is its decimal form, so the string `'10'` and the integer `10` are the same key.
Keys that are not strings or safe integers are stringified with JS `String()`; ids built from
such keys are deterministic per adapter but not guaranteed equal across adapters. A
non-finite number is refused.

The suffix is FNV-1a 32-bit over the UTF-8 bytes of the input, modulo 36⁶, in base36,
left-padded with `0` to 6 characters.

## Occurrence number

A render keeps the set of ids it has emitted. An instance's id is the one for `k = 0`; if
that id is already in the set, `k` advances until the id is free, and the id is added to the
set. `k` is therefore not a counter: it moves only when two instances land on one position
(duplicate loop keys in the data, one root written twice in a namespace) or on a hash
collision.

The set belongs to one render of one response. Where an adapter has no per-render state to
hold it, the render cannot guarantee uniqueness and falls back to random suffixes (unique,
not deterministic).

The order in which a render reaches two instances on the same position decides which gets
`k = 0`. For compiled trees that order is fixed. Hand-written roots under concurrent async
components can be reached in a timing-dependent order; they stay unique but are only
deterministic if they sit in distinct namespaces.

## Reference and vectors

The reference implementation is `packages/shared/src/scope-id.ts` (`fnv1a32`, `rowPath`,
`scopeId`, `mintScopeId`). `packages/adapter-tests/vectors/scope-ids.json` is generated from it
(`bun run generate:scope-id-vectors` in `packages/adapter-tests`) and pins the hash, the
row-path encoding, the id for each position kind and the occurrence rule. Every adapter
runtime that mints ids is held to that file.

## Status

The functions and vectors are in place. The adapters still mint random suffixes; they move
to this contract one at a time (Hono first), each with its own tests against the vectors.
