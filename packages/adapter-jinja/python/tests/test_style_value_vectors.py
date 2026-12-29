"""Golden style-value vectors: how a value of a `style` object is written.

Runs every case of `packages/adapter-tests/vectors/style-values.json` --
generated from the JS reference `packages/shared/src/style-value.ts` --
through `style_object` and through a spread's object-valued `style`.

Skipped where the vectors file isn't available (outside a monorepo checkout),
matching the other vector harnesses.
"""

from __future__ import annotations

import html
import json
import os
import re
import unittest

from barefootjs import BarefootJS

VECTORS_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "adapter-tests", "vectors", "style-values.json"
)


class _PureBackend:
    def mark_raw(self, s):
        return s


def _value(raw):
    return float(raw["$num"]) if isinstance(raw, dict) else raw


@unittest.skipUnless(os.path.exists(VECTORS_PATH), "style-value vectors not available")
class StyleValueVectorsTest(unittest.TestCase):
    def test_cases(self):
        with open(VECTORS_PATH, encoding="utf-8") as f:
            cases = json.load(f)["cases"]
        bf = BarefootJS(None, {"backend": _PureBackend()})
        for case in cases:
            with self.subTest(case["note"]):
                value = _value(case["value"])
                expect = case["expect"]
                self.assertEqual(
                    str(bf.style_object(case["cssName"], value)), f"{case['cssName']}:{expect}"
                )
                spread_name = re.sub(r"[A-Z]", lambda m: "-" + m.group(0).lower(), case["key"])
                self.assertEqual(
                    str(bf.spread_attrs({"style": {case["key"]: value}})),
                    f'style="{spread_name}:{expect}"',
                )

    def test_declarations(self):
        with open(VECTORS_PATH, encoding="utf-8") as f:
            cases = json.load(f)["declarations"]
        bf = BarefootJS(None, {"backend": _PureBackend()})

        def css(attr):
            return html.unescape(str(attr).removeprefix('style="').removesuffix('"'))

        for case in cases:
            with self.subTest(case["note"]):
                key, value, own = case["key"], case["value"], case["expect"]
                self.assertEqual(css(bf.spread_attrs({"style": {key: value}})), own or "")
                self.assertEqual(
                    css(bf.spread_attrs({"style": {key: value, "zIndex": 2}})),
                    "z-index:2" if own is None else f"{own};z-index:2",
                )
                if key == "content":
                    self.assertEqual(html.unescape(str(bf.style_object(key, value))), own or "")

    def test_boolean_gets_no_unit(self):
        # `bool` is an `int` subclass here.
        bf = BarefootJS(None, {"backend": _PureBackend()})
        for value, text in ((True, "true"), (False, "false")):
            self.assertEqual(str(bf.style_object("width", value)), f"width:{text}")
            self.assertEqual(str(bf.spread_attrs({"style": {"width": value}})), f'style="width:{text}"')
