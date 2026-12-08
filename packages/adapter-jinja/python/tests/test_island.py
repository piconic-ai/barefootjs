"""`bf.island(name, props)` from a host template the app owns (partial
adoption): two instances of one component and one of another, each a
separate hydration root, with one `bf.scripts()` collecting every script
once. The component templates mirror what `@barefootjs/jinja` emits for
`LikeButton({ id, initial })` and `Counter({ start = 5 })`.
"""

from __future__ import annotations

import os
import re
import tempfile
import unittest

from markupsafe import Markup

from barefootjs import BarefootJS, JinjaBackend

LIKE_BUTTON = """{{ bf.client_root('LikeButton') }}{% set _bf_pre0 = bf.register_preload('/client/runtime.js') %}
{% set _bf_reg0 = bf.register_script('/client/LikeButton.js') %}
{% set likes = initial %}
<button class="like" bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}>{% if liked %}{{ bf.string('♥') }}{% else %}{{ bf.string('♡') }}{% endif %}{{ bf.string(' ') }}{{ bf.string(likes) }}</button>
"""
COUNTER = """{{ bf.client_root('Counter') }}{% set _bf_pre0 = bf.register_preload('/client/runtime.js') %}
{% set _bf_reg0 = bf.register_script('/client/Counter.js') %}
{% set count = start %}
<button class="counter" bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}>{{ bf.string(count) }}</button>
"""
HOST = """{% for e in entries %}<article><h2>{{ e.title }}</h2>{{ bf.island('LikeButton', {'id': e.id, 'initial': e.likes}) }}</article>
{% endfor %}{{ bf.island('Counter') }}
{{ bf.scripts() | safe }}
"""


def _manifest():
    defaults = {
        "LikeButton": {"id": {"propName": "id"}, "initial": {"propName": "initial"}, "liked": {"value": False}},
        "Counter": {"start": {"propName": "start", "value": 5}},
    }
    return {
        name: {
            "markedTemplate": f"{name}.jinja",
            "ssrDefaults": d,
            "components": {name: {"markedTemplate": f"{name}.jinja", "ssrDefaults": d}},
        }
        for name, d in defaults.items()
    }


class IslandTest(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        for name, body in (("LikeButton", LIKE_BUTTON), ("Counter", COUNTER), ("index", HOST)):
            with open(os.path.join(self._dir.name, f"{name}.jinja"), "w", encoding="utf-8") as f:
                f.write(body)
        self.backend = JinjaBackend(paths=[self._dir.name])

    def tearDown(self):
        self._dir.cleanup()

    def render_page(self, manifest=None):
        bf = BarefootJS(None, {"backend": self.backend, "manifest": manifest or _manifest()})
        entries = [{"id": 1, "title": "<First>", "likes": 12}, {"id": 2, "title": "Second", "likes": 3}]
        return self.backend.render_named("index", bf, {"entries": entries})

    def test_instances_get_their_own_scope_props_and_values(self):
        html = self.render_page()
        scopes = re.findall(r'bf-s="([^"]+)"', html)
        self.assertEqual(len(scopes), 3)
        self.assertEqual(len(set(scopes)), 3, "every island has its own bf-s")
        self.assertRegex(scopes[0], r"^LikeButton_[0-9a-z]{6}$")
        self.assertIn("bf-p='{&#34;id&#34;:1,&#34;initial&#34;:12}'>♡ 12</button>", html)
        self.assertIn("bf-p='{&#34;id&#34;:2,&#34;initial&#34;:3}'>♡ 3</button>", html)
        self.assertRegex(html, r'class="counter" bf-s="Counter_[0-9a-z]{6}" bf-r=""\s*>5</button>')
        self.assertIn("<article><h2>&lt;First&gt;</h2><button", html, "host markup untouched")

    def test_scripts_are_collected_once(self):
        html = self.render_page()
        self.assertEqual(re.findall(r'<script type="module" src="([^"]+)"', html), ["/client/LikeButton.js", "/client/Counter.js"])
        self.assertEqual(re.findall(r'modulepreload" crossorigin href="([^"]+)"', html), ["/client/runtime.js"])

    def test_returns_markup_kwargs_form_and_callable_manifest(self):
        bf = BarefootJS(None, {"backend": self.backend, "manifest": _manifest})
        out = bf.island("Counter", start=2)
        self.assertIsInstance(out, Markup)
        self.assertTrue(out.endswith(">2</button>"))

    def test_unknown_component_raises(self):
        bf = BarefootJS(None, {"backend": self.backend, "manifest": _manifest()})
        with self.assertRaisesRegex(LookupError, 'island "Nope" is not a component in the build manifest'):
            bf.island("Nope")

    def test_manifest_components_render_as_children(self):
        # `Panel.tsx` exports `Panel` and `PanelItem`; the island's own
        # `render_child('panel_item', ...)` resolves without hand-registering.
        for name, body in (
            ("Panel", "{{ bf.client_root('Panel') }}<div bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('panel_item', {'label': 'a', '_bf_own': true}) | safe }}</div>\n"),
            ("Wrapper", "{{ bf.client_root('Wrapper') }}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('like_button', {'initial': 0, '_bf_own': true}) | safe }}</p>\n"),
            ("PanelItem", "{{ bf.client_root('PanelItem') }}<i bf-s=\"{{ bf.scope_attr() }}\">{{ label }}:{{ on }}</i>\n"),
            ("Shelf", "{{ bf.client_root('Shelf') }}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('badge', {'_bf_own': true}) | safe }}</p>\n"),
            ("widgets/Badge", "{{ bf.client_root('Badge') }}<b bf-s=\"{{ bf.scope_attr() }}\">b</b>\n"),
        ):
            os.makedirs(os.path.dirname(os.path.join(self._dir.name, name)), exist_ok=True)
            with open(os.path.join(self._dir.name, f"{name}.jinja"), "w", encoding="utf-8") as f:
                f.write(body)
        manifest = {
            **_manifest(),
            "Panel": {
                "markedTemplate": "PanelItem.jinja",
                "components": {
                    "PanelItem": {"markedTemplate": "PanelItem.jinja", "ssrDefaults": {"on": {"propName": "defaultOn", "value": False}}},
                    "Panel": {"markedTemplate": "Panel.jinja"},
                },
            },
            "Wrapper": {"markedTemplate": "Wrapper.jinja"},
            "Shelf": {"markedTemplate": "Shelf.jinja"},
            "widgets/Badge": {"markedTemplate": "widgets/Badge.jinja", "components": {"Badge": {"markedTemplate": "widgets/Badge.jinja"}}},
        }
        bf = BarefootJS(None, {"backend": self.backend, "manifest": manifest})
        self.assertRegex(
            bf.island("Wrapper"), r'^<p bf-s="Wrapper_[0-9a-z]{6}"><button class="like" bf-s="LikeButton_[0-9a-z]{6}"\s*>♡ 0</button></p>$', "a child imported from another source file"
        )
        # A slotless child from a subdirectory loads `widgets/Badge` but is
        # scoped by its export name, the prefix the client hydrates by.
        self.assertRegex(bf.island("Shelf"), r'^<p bf-s="Shelf_[0-9a-z]{6}"><b bf-s="Badge_[0-9a-z]{6}">b</b></p>$')
        kept = BarefootJS(None, {"backend": self.backend, "manifest": manifest})
        kept.register_child_renderer("panel_item", lambda props, caller=None: "kept")

        self.assertRegex(bf.island("Panel"), r'^<div bf-s="Panel_[0-9a-z]{6}"><i bf-s="PanelItem_[0-9a-z]{6}">a:False</i></div>$')
        self.assertIn("like_button", bf._child_renderers(), "a component from another source file is registered too")
        self.assertRegex(kept.island("Panel"), r">kept</div>$", "a renderer the request holds is kept")

    def test_a_server_only_tree_in_an_island_names_no_host(self):
        """An island starts unlinked: a server component names a host only
        below a `"use client"` component (#4100)."""
        for name, body in (
            ("Page", "{{ bf.server_root('Page') }}<main bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}>{{ bf.render_from_server('row', {'_bf_slot': 's0'}) | safe }}</main>\n"),
            ("Row", "{{ bf.server_root('Row') }}<p bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}>r</p>\n"),
        ):
            with open(os.path.join(self._dir.name, f"{name}.jinja"), "w", encoding="utf-8") as f:
                f.write(body)
        manifest = {
            **_manifest(),
            "Page": {
                "markedTemplate": "Page.jinja",
                "components": {"Page": {"markedTemplate": "Page.jinja"}, "Row": {"markedTemplate": "Row.jinja"}},
            },
        }
        bf = BarefootJS(None, {"backend": self.backend, "manifest": manifest})

        html = bf.island("Page")

        self.assertRegex(html, r'^<main bf-s="Page_[0-9a-z]{6}" ><p bf-s="Page_[0-9a-z]{6}_s0" >r</p></main>$')


if __name__ == "__main__":
    unittest.main()
