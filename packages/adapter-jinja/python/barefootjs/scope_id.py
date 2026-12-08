"""Deterministic, position-only scope ids (spec/scope-ids.md).

Python port of `packages/shared/src/scope-id.ts`, held to
`packages/adapter-tests/vectors/scope-ids.json` by
`tests/test_scope_id_vectors.py`. A server render names every component
instance with a `bf-s` id: `Name_` + 6 base36 characters + a unit tag (+ an
async tag).

- The UNIT is what the router swaps or keeps as a whole: the document (the
  shell), the children of one `<Region>`, one permanent node, one fragment
  response. Its tag is spelled from the name the author wrote by an
  injective escape, so ids of two units never share a text.
- The 6 characters hash the instance's POSITION in its unit, never its
  props. A component a compiled parent renders (`child`) is placed by the
  parent's slot scope and its row path; a component nothing compiled placed
  (`root`) is placed by its call path.
- Within one async domain a per-render set of the id bases already used
  settles the rest (duplicate loop keys, a hash collision): the occurrence
  number `k` advances until the base is free. This runtime has no async
  domains, so a render holds one set.

A unit is a dict `{"kind": "document"}`, `{"kind": "region", "id": ...}`,
`{"kind": "permanent", "key": ...}` or `{"kind": "fragment", "namespace":
...}`. A position is a dict:

    {"kind": "child", "unit": unit, "parent": slot_scope, "row": row_path}
    {"kind": "root",  "unit": unit, "path": call_path}

each with an optional `"async"` list of boundary ordinals.
"""

from __future__ import annotations

import math
from typing import Any, Iterable, Optional

# Length of the base36 part after `Name_`. Existing selectors expect 6.
SCOPE_ID_SUFFIX_LENGTH = 6

# 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it.
_SUFFIX_SPACE = 2_176_782_336

DOCUMENT_UNIT: dict = {"kind": "document"}

# The tag sigil per unit kind. `!` is reserved for ids the browser mints.
_UNIT_SIGIL = {"region": ".", "permanent": "~", "fragment": "^"}

_BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz"


def fnv1a32(text: str) -> int:
    """FNV-1a, 32 bits, over the UTF-8 bytes of `text`."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h = ((h ^ byte) * 0x01000193) & 0xFFFFFFFF
    return h


def to_base36(n: int) -> str:
    """`n` (a non-negative integer) in lowercase base36."""
    if n == 0:
        return "0"
    digits = []
    while n:
        n, rem = divmod(n, 36)
        digits.append(_BASE36[rem])
    return "".join(reversed(digits))


def escape_unit_name(text: str) -> str:
    """Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it
    is, every other UTF-8 byte as `-` and two lowercase hex digits."""
    out = []
    for byte in text.encode("utf-8"):
        is_alnum = 48 <= byte <= 57 or 65 <= byte <= 90 or 97 <= byte <= 122
        out.append(chr(byte) if is_alnum else f"-{byte:02x}")
    return "".join(out)


def unit_tag(unit: dict) -> str:
    """The tag a unit appends to every id minted in it."""
    kind = unit["kind"]
    if kind == "document":
        return ""
    if kind == "region":
        return _UNIT_SIGIL["region"] + escape_unit_name(unit["id"])
    if kind == "permanent":
        return _UNIT_SIGIL["permanent"] + escape_unit_name(unit["key"])
    if kind == "fragment":
        return _UNIT_SIGIL["fragment"] + escape_unit_name(unit["namespace"])
    raise ValueError(f"[barefootjs] unknown scope unit kind {kind!r}")


def async_tag(ordinals: Optional[Iterable[int]] = None) -> str:
    """`:` and the boundary's ordinal in base36 for each async boundary around
    an instance, outermost first. `""` outside async boundaries."""
    out = []
    for n in ordinals or ():
        if isinstance(n, bool) or not isinstance(n, int) or n < 0:
            raise ValueError(f"[barefootjs] an async boundary ordinal must be a non-negative integer, got {n!r}")
        out.append(":" + to_base36(n))
    return "".join(out)


def row_key_text(key: Any) -> str:
    """The text a row key contributes. A string is used as it is, an integer
    in decimal (`'10'` and `10` are one key). Any other value is stringified
    the way JS `String()` does (`js_string`); ids built from such keys are
    deterministic here but not guaranteed equal across adapters. A non-finite
    number is refused."""
    if isinstance(key, str):
        return key
    if isinstance(key, bool):
        return "true" if key else "false"
    if isinstance(key, int):
        return str(key)
    if isinstance(key, float):
        if not math.isfinite(key):
            raise ValueError(f"[barefootjs] a scope row key must be finite, got {key}")
        # JS `String(3.0)` is `3`: the runtime's number formatter spells it.
        from .runtime import js_string

        return js_string(key)
    from .runtime import js_string

    return js_string(key)


def row_path(prefix: str, *keys: Any) -> str:
    """Append row keys to an encoded row path. Each key is written as
    `<utf8 bytes>:<text>`, so no key text, NUL included, can make two
    different paths read the same, and appending to a received path equals
    encoding the whole key list at once."""
    out = prefix
    for key in keys:
        text = row_key_text(key)
        out += f"{len(text.encode('utf-8'))}:{text}"
    return out


def scope_id_input(name: str, position: dict, k: int) -> str:
    """The hash input for one position and occurrence. Fields are joined by NUL."""
    tag = unit_tag(position["unit"])
    if position["kind"] == "child":
        return "\0".join(["c", tag, position["parent"], position["row"], name, str(k)])
    return "\0".join(["r", tag, position["path"], name, str(k)])


def _scope_id_base(name: str, position: dict, k: int) -> str:
    suffix = to_base36(fnv1a32(scope_id_input(name, position, k)) % _SUFFIX_SPACE).rjust(SCOPE_ID_SUFFIX_LENGTH, "0")
    return f"{name}_{suffix}"


def _scope_id_tag(position: dict) -> str:
    return unit_tag(position["unit"]) + async_tag(position.get("async"))


def scope_id(name: str, position: dict, k: int = 0) -> str:
    """The id for one position and occurrence: `Name_`, 6 base36 characters,
    the unit tag and the async tag."""
    return _scope_id_base(name, position, k) + _scope_id_tag(position)


def mint_scope_id(used: set, name: str, position: dict) -> str:
    """The id for `position` whose `Name_xxxxxx` base `used` does not hold
    yet; the base is recorded in `used`. `k` starts at 0 and advances only
    when the base is taken, so the first instance at a position always gets
    `scope_id(name, position, 0)`. Pass one set per render of one response
    (and per async domain, where a runtime has them)."""
    # Validate the tag before recording anything, so a refused position leaves `used` as it was.
    tag = _scope_id_tag(position)
    k = 0
    base = _scope_id_base(name, position, k)
    while base in used:
        k += 1
        base = _scope_id_base(name, position, k)
    used.add(base)
    return base + tag


def permanent_key_of(marker: Any, id_: Any = None) -> Optional[str]:
    """The key of a permanent node: the value of `data-bf-permanent`, else the
    node's `id`; `None` when neither is set, which the router reads as
    ordinary content."""
    if marker:
        return marker
    if id_:
        return id_
    return None


def describe_scope_unit(unit: dict) -> str:
    """The unit as a phrase in a message."""
    kind = unit["kind"]
    if kind == "document":
        return "the document"
    if kind == "region":
        return f'the region "{unit["id"]}"'
    if kind == "permanent":
        return f'the permanent node "{unit["key"]}"'
    return f'the fragment "{unit["namespace"]}"'


def ownership_ways_out(component: str) -> str:
    """The ways to keep a shape the error refuses (the table in spec/scope-ids.md)."""
    return (
        f"Create the state inside <{component}> and pass it data only; or share it with provideContext in the layout and useContext in <{component}>; "
        "or keep it in a signal created at module scope, which a client navigation does not reload."
    )


def unsendable_crossing_message(component: str, unit: str, host: Optional[str], props: Iterable[tuple]) -> str:
    """The refusal for `props` (`(name, why)` pairs) of `<component>` rendered
    in `unit` (a phrase), outside the unit of `host` (a component name; the
    phrase "the component that renders it" when unknown). The words are
    `unsendableCrossingMessage` in `packages/shared/src/unit-ownership.ts`."""
    host_text = f"'{host}'" if host else "the component that renders it"
    listed = ", ".join(f"'{name}' ({why})" for name, why in props)
    return (
        f"<{component}> is rendered in {unit}, outside the unit of {host_text}. It initializes on its own there and takes props that can be serialized; "
        f"it cannot take {listed}: a function, a signal or a memo belongs to {host_text}. {ownership_ways_out(component)}"
    )
