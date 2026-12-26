"""Markup bound into an attribute (`bf.attr_value`).

Runs every case of `packages/adapter-tests/vectors/attr-markup.json`, shared
with the other template runtimes. Skipped where the vectors file isn't
available (outside a monorepo checkout), matching the other vector harnesses.
"""

from __future__ import annotations

import json
import os
import unittest

from jinja2 import Undefined
from markupsafe import Markup

from barefootjs import BarefootJS
from barefootjs.backend_jinja import JinjaBackend

VECTORS_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "adapter-tests", "vectors", "attr-markup.json"
)

bf = BarefootJS(None, {"backend": JinjaBackend(paths=["."])})


class AttrValueTest(unittest.TestCase):
    @unittest.skipUnless(os.path.exists(VECTORS_PATH), "attr-markup vectors not available outside the monorepo checkout")
    def test_markup(self):
        with open(VECTORS_PATH, encoding="utf-8") as f:
            cases = json.load(f)["cases"]
        for case in cases:
            with self.subTest(case["note"]):
                out = bf.attr_value(Markup(case["html"]))
                self.assertIsInstance(out, Markup)
                self.assertEqual(str(out), case["expect"])

    def test_other_values_are_left_to_autoescape(self):
        for value in ('a "b" c', 3, True, None, Undefined(), bf.undefined):
            self.assertIs(bf.attr_value(value), value)

    def test_markup_in_a_spread_bag_is_escaped_once(self):
        self.assertEqual(
            str(bf.spread_attrs({"title": Markup('<i title="a b">c</i>')})),
            'title="&lt;i title=&#34;a b&#34;&gt;c&lt;/i&gt;"',
        )


if __name__ == "__main__":
    unittest.main()
