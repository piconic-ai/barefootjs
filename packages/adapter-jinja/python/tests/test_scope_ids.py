"""Scope ids in the runtime (spec/scope-ids.md): a root mints from its name and
the render's occurrence number, a child from its host's slot scope and the row
path, an instance in another unit than its host is an independent root, and
an unsendable prop is refused at the crossing. `test_scope_id_vectors.py`
holds the id arithmetic itself to the golden vectors; these tests hold the
runtime's use of it.
"""

from __future__ import annotations

import json
import unittest

from barefootjs import BarefootJS
from barefootjs.scope_id import DOCUMENT_UNIT, row_path, scope_id

REGION_MAIN = {"kind": "region", "id": "main"}
PERMANENT_DOCK = {"kind": "permanent", "key": "dock"}


class _StubBackend:
    def materialize(self, value):
        return value() if callable(value) else value

    def encode_json(self, value):
        return json.dumps(value, separators=(",", ":"), sort_keys=True)


def new_bf() -> BarefootJS:
    """A page root no host named: its template's `client_root` mints its id."""
    return BarefootJS(None, {"backend": _StubBackend()})


def root_id(name: str, k: int = 0) -> str:
    return scope_id(name, {"kind": "root", "unit": DOCUMENT_UNIT, "path": ""}, k)


def child_id(name: str, parent: str, row: str = "", unit: dict = DOCUMENT_UNIT) -> str:
    return scope_id(name, {"kind": "child", "unit": unit, "parent": parent, "row": row})


def register(bf: BarefootJS, key: str, client: bool = True, own: dict | None = None) -> None:
    """Register the component `key.capitalize()` with a host-style renderer
    over a template that starts with its scope entry and renders the root
    element."""
    name = key.capitalize()

    def renderer(props, caller):
        child = bf.child_of(caller, props)
        if client:
            child.client_root(name, own)
            return f'<b bf-s="{child.scope_attr()}" {child.hydration_attrs()}{child.props_attr()}></b>'
        child.server_root(name, own)
        return f'<i bf-s="{child.scope_attr()}" {child.hydration_attrs(False)}></i>'

    bf.register_child_renderer(key, renderer)


class RootTest(unittest.TestCase):
    def test_a_root_mints_from_its_name_with_an_empty_call_path(self):
        bf = new_bf()
        bf.client_root("Shell")
        self.assertEqual(bf.scope_attr(), root_id("Shell"))

    def test_roots_of_one_name_are_told_apart_by_render_order(self):
        used = new_bf()
        first, second = BarefootJS(None, {"backend": used.backend}), BarefootJS(None, {"backend": used.backend})
        used.share_with(first)
        used.share_with(second)
        first.client_root("Counter")
        second.client_root("Counter")
        self.assertEqual([first.scope_attr(), second.scope_attr()], [root_id("Counter", 0), root_id("Counter", 1)])

    def test_a_second_render_gives_the_same_ids(self):
        def render():
            bf = new_bf()
            for _ in range(2):
                island = BarefootJS(None, {"backend": bf.backend})
                bf.share_with(island)
                island.client_root("Counter")
            return sorted(bf._used())

        self.assertEqual(render(), render())

    def test_the_first_scope_entry_settles_the_instance(self):
        """A template whose roots differ names its scope where each root
        element is written; if two render, the second changes nothing."""
        bf = new_bf()
        bf.client_root("Dock", PERMANENT_DOCK)
        settled = bf.scope_attr()
        bf.client_root("Dock")
        self.assertEqual(bf.scope_attr(), settled)
        self.assertEqual(sorted(bf._used()), [settled.split("~")[0]])

    def test_a_scope_id_set_by_hand_is_kept(self):
        bf = new_bf()
        bf._scope_id("Widget_test")
        bf.client_root("Widget")
        self.assertEqual(bf.scope_attr(), "Widget_test")


class ChildTest(unittest.TestCase):
    def host(self) -> BarefootJS:
        bf = new_bf()
        bf.client_root("Host")
        return bf

    def test_a_slotted_child_of_a_client_host_takes_the_host_slot_scope_and_link(self):
        bf = self.host()
        register(bf, "note")
        html = bf.render_child("note", {"_bf_slot": "s0"})
        host = bf.scope_attr()
        self.assertIn(f'bf-s="{host}_s0" bf-h="{host}" bf-m="s0"', html)
        self.assertNotIn("bf-r", html)

    def test_a_row_root_mints_from_the_row_path_and_keeps_the_link(self):
        bf = self.host()
        register(bf, "note")
        htmls = []
        for key in ("a", "b"):
            bf.row_push(key)
            htmls.append(bf.render_child("note", {"_bf_slot": "s0", "_bf_own": True}))
            bf.row_pop()
        host = bf.scope_attr()
        for html, key in zip(htmls, ("a", "b")):
            self.assertIn(f'bf-s="{child_id("Note", host + "_s0", row_path("", key))}" bf-h="{host}" bf-m="s0"', html)

    def test_an_integer_key_and_its_string_are_one_row(self):
        bf = self.host()
        register(bf, "note")
        ids = []
        for key in (10, "10"):
            bf.row_push(key)
            ids.append(bf.render_child("note", {"_bf_own": True}))
            bf.row_pop()
        # Both mint the same base, so the second is the next occurrence.
        first = child_id("Note", bf.scope_attr(), row_path("", 10))
        self.assertIn(f'bf-s="{first}"', ids[0])
        self.assertNotIn(f'bf-s="{first}"', ids[1])

    def test_a_nested_loop_extends_the_row_path(self):
        bf = self.host()
        register(bf, "note")
        bf.row_push("outer")
        bf.row_push(3)
        html = bf.render_child("note", {"_bf_own": True})
        bf.row_pop()
        bf.row_pop()
        self.assertIn(f'bf-s="{child_id("Note", bf.scope_attr(), row_path("", "outer", 3))}"', html)

    def test_a_non_finite_row_key_is_refused(self):
        bf = self.host()
        with self.assertRaisesRegex(ValueError, "must be finite"):
            bf.row_push(float("nan"))

    def test_a_child_of_a_server_component_mints_below_the_scope(self):
        bf = self.host()
        register(bf, "note")
        html = bf.render_from_server("note", {"_bf_slot": "s1"})
        self.assertIn(f'bf-s="{child_id("Note", bf.scope_attr() + "_s1")}" bf-r=""', html)


class UnitTest(unittest.TestCase):
    def host(self) -> BarefootJS:
        bf = new_bf()
        bf.client_root("Shell")
        return bf

    def test_a_child_in_a_region_is_an_independent_root(self):
        bf = self.host()
        register(bf, "note")
        html = bf.render_child("note", {"label": "Ada", "_bf_slot": "s0", "_bf_unit": bf.region_unit("main")})
        host = bf.scope_attr()
        self.assertIn(f'bf-s="{child_id("Note", host + "_s0", unit=REGION_MAIN)}"', html)
        self.assertIn(f'bf-call="{host}_s0"', html)
        self.assertIn('bf-r=""', html)
        self.assertNotIn("bf-h=", html)
        self.assertNotIn("bf-m=", html)
        self.assertIn("bf-p='{&#34;label&#34;:&#34;Ada&#34;}'", html)

    def test_a_child_in_a_permanent_node_carries_its_key(self):
        bf = self.host()
        register(bf, "note")
        html = bf.render_child("note", {"_bf_slot": "s0", "_bf_unit": bf.permanent_unit("dock")})
        self.assertIn(f'bf-s="{child_id("Note", bf.scope_attr() + "_s0", unit=PERMANENT_DOCK)}"', html)

    def test_children_of_that_unit_stay_in_it(self):
        bf = self.host()
        register(bf, "note")

        def panel(props, caller):
            child = bf.child_of(caller, props)
            child.client_root("Panel")
            inner = child.render_child("note", {"_bf_slot": "s0"})
            return f'<div bf-s="{child.scope_attr()}">{inner}</div>'

        bf.register_child_renderer("panel", panel)
        html = bf.render_child("panel", {"_bf_slot": "s0", "_bf_unit": bf.region_unit("main")})
        panel_id = child_id("Panel", bf.scope_attr() + "_s0", unit=REGION_MAIN)
        # In the panel's own unit, the note adopts the panel's slot scope, with the panel as its host.
        self.assertIn(f'<b bf-s="{panel_id}_s0" bf-h="{panel_id}" bf-m="s0">', html)

    def test_a_root_element_that_opens_a_unit_makes_its_component_a_root(self):
        bf = self.host()
        register(bf, "dock", own=PERMANENT_DOCK)
        html = bf.render_child("dock", {"_bf_slot": "s0"})
        self.assertIn(f'bf-s="{child_id("Dock", bf.scope_attr() + "_s0", unit=PERMANENT_DOCK)}"', html)
        self.assertIn("bf-r", html)

    def test_a_permanent_key_that_is_empty_opens_no_unit(self):
        bf = self.host()
        self.assertIsNone(bf.permanent_unit("", None))
        self.assertIsNone(bf.permanent_unit(None, ""))
        self.assertEqual(bf.permanent_unit("", "fallback"), {"kind": "permanent", "key": "fallback"})

    def test_a_server_component_stays_in_its_hosts_unit(self):
        bf = self.host()
        register(bf, "note", client=False)
        html = bf.render_child("note", {"_bf_slot": "s0"})
        self.assertIn(f'bf-s="{bf.scope_attr()}_s0"', html)


class UnsendableTest(unittest.TestCase):
    def setUp(self):
        self.bf = new_bf()
        self.bf.client_root("Shell")
        register(self.bf, "note")

    def test_a_signal_crossing_a_unit_is_refused(self):
        with self.assertRaises(TypeError) as raised:
            self.bf.render_child(
                "note",
                {"_bf_slot": "s0", "_bf_unit": self.bf.region_unit("main"), "_bf_unsendable": {"count": "signal"}},
            )
        message = str(raised.exception)
        self.assertIn("<Note> is rendered in the region \"main\", outside the unit of 'Shell'", message)
        self.assertIn("'count' (signal)", message)

    def test_a_function_a_host_passed_is_refused(self):
        with self.assertRaisesRegex(TypeError, r"'onPick' \(function\)"):
            self.bf.render_child("note", {"_bf_slot": "s0", "_bf_unit": self.bf.region_unit("main"), "onPick": lambda: None})

    def test_the_same_props_inside_the_unit_are_fine(self):
        html = self.bf.render_child("note", {"_bf_slot": "s0", "_bf_unsendable": {"count": "signal"}})
        self.assertIn("bf-h=", html)


if __name__ == "__main__":
    unittest.main()
