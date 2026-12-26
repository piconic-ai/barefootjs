# PR review instructions

Read `AGENTS.md` before reviewing. It is the shared design contract for this
codebase, not style guidance — use it as review criteria. When you flag a violation, name the
section instead of restating it.

## Design conformance (must-address)

Check the diff against the **"Never …"** conventions in AGENTS.md's Code Conventions section.
A violation is must-address even when the code works. Name the violated convention and point to the
sanctioned alternative it prescribes (IR metadata / AST walk, structured IR through a single
renderer, the lowering-plugin registry, `BindingScope`).

## Coverage coupling (must-address)

A PR that widens what the compiler accepts must add at least one conformance fixture under
`packages/adapter-tests/fixtures/` in the same PR (`spec/subset-conformance.md`, change-time
coupling rule). Fixture *existence* for the registered extension halves is CI-gated; review owns
what CI cannot check:

1. **Fixture meaningfulness.** Does the fixture exercise the essential shape of the extension?
   Should adversarial cases (empty values, markup, multibyte) be added as data points?
2. **New extension categories.** If a PR introduces an extension kind no registry anticipates,
   require the registry and its coverage floor to land in the same PR as the first member.

## Test placement

Flag tests at the wrong layer per AGENTS.md's testing table: an E2E test for static-only
attribute/class/ARIA changes (an explicit anti-pattern), event→setter wiring asserted anywhere but
a component IR test, template HTML asserted outside adapter conformance fixtures, client JS
behavior asserted outside CSR conformance fixtures, and hydration-correctness fixes not verified
with an E2E test.

## Reachability claims (must-verify)

Don't accept an unreachable-branch / dead-code argument — yours or the author's — without checking
it. Trace every producer that can drive the branch, not just the one you started from: a
`conditional` case in a dispatch, for example, is not proven unreachable by ruling out the loop
producer alone if a `component`-rooted producer can also select that case. Prefer writing and
running a small script or test that actually exercises the path over reasoning from the code in
isolation. If you can't execute one, say plainly what you checked and what you didn't, instead of
stating the conclusion as settled.

## Priorities

The cardinal failure mode of this compiler is **silent divergence** — output that differs from the
contract without an error (SSR/CSR mismatch, an emitter that drops content instead of refusing
loudly). A silent-divergence risk outranks any style concern. When you find a reproducible
divergence, steer it toward the three-piece set (a registry entry under
`packages/adapter-tests/limitations/` + fixture asserting the correct output + pins on the
broken side citing the entry), not a prose report.

Rate a reproducible silent divergence as blocking even when only a less common input, type or
code shape reaches it. How rare the trigger is does not make wrong output without an error
acceptable, so never list it as non-blocking. The same holds for a remaining case of an earlier
finding after its reported case was fixed: raise it again.

## Output

Write reviews in English.
