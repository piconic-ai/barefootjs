"""Golden scope-id vectors (spec/scope-ids.md).

Runs every section of `packages/adapter-tests/vectors/scope-ids.json` --
generated from the JS reference `packages/shared/src/scope-id.ts` -- against
`barefootjs.scope_id`: the hash, the id for each position kind, unit and async
domain (through this runtime's own `row_path`), and the occurrence rule
within and across domains. Cases are reported by their `note`.

Skipped where the vectors file isn't available (outside a monorepo checkout),
matching the other vector harnesses.
"""

from __future__ import annotations

import json
import os
import unittest

from barefootjs.scope_id import (
    async_tag,
    fnv1a32,
    mint_scope_id,
    row_path,
    scope_id,
    scope_id_input,
    unit_tag,
)

VECTORS_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "adapter-tests", "vectors", "scope-ids.json"
)


def _load():
    with open(VECTORS_PATH, encoding="utf-8") as f:
        return json.load(f)


def _position(raw: dict) -> dict:
    """The position of a vector case, built through this runtime's `row_path`:
    the case's own `path` / `row` / `tag` are then what it must reproduce."""
    position = {"kind": raw["kind"], "unit": raw["unit"]}
    if raw["kind"] == "child":
        position["parent"] = raw["parent"]
        position["row"] = row_path("", *raw["rowKeys"])
    else:
        position["path"] = row_path("", *raw["pathOrdinals"])
    if "async" in raw:
        position["async"] = raw["async"]
    return position


@unittest.skipUnless(os.path.exists(VECTORS_PATH), "scope-id vectors not available outside the monorepo checkout")
class ScopeIdVectorsTest(unittest.TestCase):
    def test_hash(self):
        for case in _load()["hash"]:
            with self.subTest(case["note"]):
                self.assertEqual(fnv1a32(case["text"]), case["expect"])

    def test_ids(self):
        for case in _load()["ids"]:
            with self.subTest(case["note"]):
                raw = case["position"]
                position = _position(raw)
                key = "row" if raw["kind"] == "child" else "path"
                self.assertEqual(position[key], raw[key], "the encoded path")
                tag = unit_tag(raw["unit"]) + async_tag(raw.get("async"))
                self.assertEqual(tag, raw["tag"], "the tags")
                self.assertEqual(scope_id_input(case["name"], position, case["k"]), case["input"], "the hash input")
                self.assertEqual(scope_id(case["name"], position, case["k"]), case["expect"])

    def _mint_all(self, section: str):
        for case in _load()[section]:
            with self.subTest(case["note"]):
                # One used-set per async domain: a domain is its ordinals.
                domains: dict = {}
                minted = []
                for mint in case["mints"]:
                    position = _position(mint["position"])
                    used = domains.setdefault(tuple(position.get("async", ())), set())
                    minted.append(mint_scope_id(used, mint["name"], position))
                self.assertEqual(minted, case["expect"])

    def test_mint(self):
        self._mint_all("mint")

    def test_domains(self):
        self._mint_all("domains")


class RowPathTest(unittest.TestCase):
    def test_appending_equals_encoding_the_whole_list(self):
        self.assertEqual(row_path(row_path("", "a"), 3), row_path("", "a", 3))

    def test_an_integer_key_and_its_string_are_one_key(self):
        self.assertEqual(row_path("", 10), row_path("", "10"))

    def test_the_length_is_in_utf8_bytes(self):
        self.assertEqual(row_path("", "é"), "2:é")

    def test_a_float_with_an_integer_value_reads_as_the_integer(self):
        self.assertEqual(row_path("", 3.0), "1:3")

    def test_a_non_finite_number_is_refused(self):
        for value in (float("inf"), float("nan")):
            with self.assertRaisesRegex(ValueError, "must be finite"):
                row_path("", value)


if __name__ == "__main__":
    unittest.main()
