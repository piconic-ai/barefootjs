"""`render_from_server` + `client_root`: a `"use client"` child that a
server component's template renders is a hydration root of its own (#4100).

The child renderer here is the shape every host registers (`child_of` places
the child from what the caller passed; the template's `client_root` /
`server_root` settles its id), so the tests show the runtime turning that
instance into a root.
"""

from __future__ import annotations

import json
import unittest

from markupsafe import Markup

from barefootjs import BarefootJS
from barefootjs.scope_id import DOCUMENT_UNIT, scope_id


class _StubBackend:
    def materialize(self, value):
        return value() if callable(value) else value

    def encode_json(self, value):
        return json.dumps(value, separators=(",", ":"), sort_keys=True)


def new_bf(scope: str = "Page_test") -> BarefootJS:
    bf = BarefootJS(None, {"backend": _StubBackend()})
    bf._scope_id(scope)
    return bf


def register(bf: BarefootJS, name: str, template) -> None:
    """Register `name` with a host-style renderer; `template(child_bf, props)`
    stands for the compiled template."""

    def renderer(props, caller):
        child = bf.child_of(caller, props)
        return template(child, props)

    bf.register_child_renderer(name, renderer)


def child_id(name: str, parent: str) -> str:
    """The id a child minted below `parent` (in the document, outside loops) gets."""
    return scope_id(name, {"kind": "child", "unit": DOCUMENT_UNIT, "parent": parent, "row": ""})


def client_template(component: str):
    def template(child, props):
        child.client_root(component)
        return f'<b bf-s="{child.scope_attr()}" {child.hydration_attrs()}{child.props_attr()}></b>'

    return template


def server_template(child, props):
    child.server_root("Card")
    return (
        f'<i bf-s="{child.scope_attr()}" {child.hydration_attrs(False)}>'
        + child.render_from_server("avatar", {"name": props["name"], "_bf_slot": "s0"})
        + "</i>"
    )


def server_fragment_template(child, props):
    child.server_root("Pair")
    return child.scope_comment(False) + "<dt>name</dt>" + child.scope_comment_end()


class RenderFromServerTest(unittest.TestCase):
    def test_client_child_of_a_server_component_is_its_own_root(self):
        bf = new_bf()
        register(bf, "avatar", client_template("Avatar"))

        html = bf.render_from_server("avatar", {"name": "Ada", "_bf_slot": "s0", "key": "k1"})

        self.assertIn(f'bf-s="{child_id("Avatar", "Page_test_s0")}"', html)
        self.assertIn('bf-r=""', html)
        self.assertNotIn("bf-h=", html)
        self.assertNotIn("bf-m=", html)
        # Its own props, without the render-only keys.
        self.assertIn("bf-p='{&#34;name&#34;:&#34;Ada&#34;}'", html)

    def test_a_caller_prop_named_scope_id_stays_in_the_payload(self):
        """`props_attr` drops a `scope_id` key a host put among a root's
        props. A root made by `client_root` holds the caller's props only."""
        bf = new_bf()
        register(bf, "avatar", client_template("Avatar"))

        html = bf.render_from_server("avatar", {"scope_id": "database-scope", "_bf_slot": "s0"})

        self.assertIn("bf-p='{&#34;scope_id&#34;:&#34;database-scope&#34;}'", html)

    def test_captured_jsx_is_not_serialized(self):
        bf = new_bf()
        register(bf, "avatar", client_template("Avatar"))

        html = bf.render_from_server(
            "avatar", {"name": "Ada", "children": Markup("<em>x</em>"), "icon": Markup("<svg/>")}
        )

        self.assertIn("bf-p='{&#34;name&#34;:&#34;Ada&#34;}'", html)

    def test_client_child_of_a_client_component_stays_a_child(self):
        bf = new_bf("Form_test")
        register(bf, "avatar", client_template("Avatar"))

        html = bf.render_child("avatar", {"name": "Ada", "_bf_slot": "s0"})

        self.assertIn('bf-s="Form_test_s0"', html)
        self.assertIn('bf-h="Form_test"', html)
        self.assertIn('bf-m="s0"', html)
        self.assertNotIn("bf-r=", html)
        self.assertNotIn("bf-p=", html)

    def test_server_child_inherits_the_slot_scope_and_its_client_child_is_a_root(self):
        bf = new_bf()
        register(bf, "avatar", client_template("Avatar"))
        register(bf, "card", server_template)

        html = bf.render_from_server("card", {"name": "Ada", "_bf_slot": "s3"})

        self.assertIn('<i bf-s="Page_test_s3" >', html)
        self.assertIn(f'<b bf-s="{child_id("Avatar", "Page_test_s3_s0")}" bf-r=""', html)
        self.assertIn("bf-p='{&#34;name&#34;:&#34;Ada&#34;}'", html)

    def test_server_child_of_a_client_component_keeps_its_host_link(self):
        """Its id is the host's id plus the slot, so without `bf-h` the
        hydration walk would resolve it as a second instance of the host."""
        bf = new_bf("Panel_test")
        register(bf, "avatar", client_template("Avatar"))
        register(bf, "card", server_template)
        register(bf, "pair", server_fragment_template)

        html = bf.render_child("card", {"name": "Ada", "_bf_slot": "s3"})
        self.assertIn('<i bf-s="Panel_test_s3" bf-h="Panel_test" bf-m="s3">', html)
        self.assertNotIn('Panel_test_s3" bf-h="Panel_test" bf-m="s3" bf-r', html)

        fragment = bf.render_child("pair", {"token": "tok_SECRET", "_bf_slot": "s4"})
        self.assertTrue(fragment.startswith("<!--bf-scope:Panel_test_s4|h=Panel_test|m=s4-->"), fragment)

    def test_server_grandchild_of_a_client_component_keeps_a_host_link(self):
        """A server component passes on the link it has: two levels below a
        client component the scope id still starts with that component's
        id. A `"use client"` child down there is still its own root."""
        bf = new_bf("Panel_test")
        register(bf, "avatar", client_template("Avatar"))
        register(bf, "card", server_template)
        register(bf, "pair", server_fragment_template)

        def section_template(child, props):
            child.server_root("Section")
            return (
                f'<section bf-s="{child.scope_attr()}" {child.hydration_attrs(False)}>'
                + child.render_from_server("card", {"name": "Ada", "_bf_slot": "s0"})
                + child.render_from_server("pair", {"_bf_slot": "s1"})
                + "</section>"
            )

        register(bf, "section", section_template)

        html = bf.render_child("section", {"_bf_slot": "s2"})

        self.assertIn('<section bf-s="Panel_test_s2" bf-h="Panel_test" bf-m="s2">', html)
        self.assertIn('<i bf-s="Panel_test_s2_s0" bf-h="Panel_test_s2" bf-m="s0">', html)
        self.assertIn("<!--bf-scope:Panel_test_s2_s1|h=Panel_test_s2|m=s1-->", html)
        self.assertIn(f'<b bf-s="{child_id("Avatar", "Panel_test_s2_s0_s0")}" bf-r="" bf-p=', html)
        self.assertEqual(html.count("bf-r"), 1)

    def test_server_child_of_a_server_component_names_no_host(self):
        bf = new_bf()
        register(bf, "pair", server_fragment_template)

        fragment = bf.render_from_server("pair", {"token": "tok_SECRET", "_bf_slot": "s4"})

        self.assertTrue(fragment.startswith("<!--bf-scope:Page_test_s4-->"), fragment)

    def test_a_root_client_component_is_unchanged(self):
        bf = new_bf("Avatar_root")
        bf._props({"name": "Ada"})

        self.assertEqual(bf.client_root("Avatar"), "")
        self.assertEqual(bf.scope_attr(), "Avatar_root")

    def test_a_nested_client_child_does_not_take_the_outer_call(self):
        """The root taken from a `render_from_server` call belongs to the
        component that call renders, not to the children it renders in
        turn."""
        bf = new_bf()

        def wrapper(child, props):
            child.client_root("Wrapper")
            inner = child.render_child("avatar", {"name": "in", "_bf_slot": "s1"})
            return f'<div bf-s="{child.scope_attr()}" {child.hydration_attrs()}{child.props_attr()}>{inner}</div>'

        register(bf, "avatar", client_template("Avatar"))
        register(bf, "wrapper", wrapper)

        html = bf.render_from_server("wrapper", {"title": "t", "_bf_slot": "s0"})

        wrapper_id = child_id("Wrapper", "Page_test_s0")
        self.assertIn(f'<div bf-s="{wrapper_id}" bf-r=""', html)
        self.assertIn(f'<b bf-s="{wrapper_id}_s1" bf-h="{wrapper_id}" bf-m="s1"></b>', html)


if __name__ == "__main__":
    unittest.main()
