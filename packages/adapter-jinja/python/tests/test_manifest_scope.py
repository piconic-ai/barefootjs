"""A child rendered through `register_components_from_manifest` and called as
the root of a loop row (`_bf_own`) mints its own `<Name>_<suffix>` scope id,
and the client hydrates it by that prefix, so the template names it by the
component (`Badge`, what `client_root` is given), not by the template path
(`ui/badge/Badge`). Each export is also reachable under the snake_case key a
compiled template calls (`toggle_group`), not only under its directory name
(`toggle-group`)."""

from __future__ import annotations

import os
import tempfile
import unittest

from barefootjs import BarefootJS, JinjaBackend

ROW = {"_bf_own": True}


def scoped(component: str) -> str:
    """The shape of a compiled template: it names its component first."""
    return f"{{{{ bf.client_root('{component}') }}}}<b bf-s=\"{{{{ bf.scope_attr() }}}}\"></b>\n"


class ManifestScopeTest(unittest.TestCase):
    def test_slotless_ui_children_are_scoped_by_export_name(self):
        with tempfile.TemporaryDirectory() as d:
            for name in ("ui/badge/Badge", "ui/toggle-group/ToggleGroup", "ui/toggle-group/ToggleGroupItem", "ui/legacy/index"):
                os.makedirs(os.path.join(d, os.path.dirname(name)), exist_ok=True)
                with open(os.path.join(d, f"{name}.jinja"), "w", encoding="utf-8") as f:
                    f.write(scoped(os.path.basename(name)))
            bf = BarefootJS(None, {"backend": JinjaBackend(paths=[d])})
            bf._scope_id("Root_test")
            bf.register_components_from_manifest({
                "ui/badge/index": {
                    "markedTemplate": "ui/badge/Badge.jinja",
                    "components": {"Badge": {"markedTemplate": "ui/badge/Badge.jinja"}},
                },
                "ui/toggle-group/index": {
                    "markedTemplate": "ui/toggle-group/ToggleGroup.jinja",
                    "components": {
                        "ToggleGroupItem": {"markedTemplate": "ui/toggle-group/ToggleGroupItem.jinja"},
                        "ToggleGroup": {"markedTemplate": "ui/toggle-group/ToggleGroup.jinja"},
                    },
                },
                "ui/legacy/index": {"markedTemplate": "ui/legacy/index.jinja"},
            })
            renderers = bf._child_renderers()
            self.assertRegex(str(renderers["badge"](dict(ROW), bf)), r'^<b bf-s="Badge_[0-9a-z]{6}"></b>', "directory key -> export")
            self.assertRegex(str(renderers["toggle-group"](dict(ROW), bf)), r'^<b bf-s="ToggleGroup_[0-9a-z]{6}"></b>', "the entry's primary export")
            self.assertRegex(str(renderers["toggle_group"](dict(ROW), bf)), r'^<b bf-s="ToggleGroup_[0-9a-z]{6}"></b>', "the key a compiled template calls")
            self.assertRegex(str(renderers["toggle_group_item"](dict(ROW), bf)), r'^<b bf-s="ToggleGroupItem_[0-9a-z]{6}"></b>', "a second export of the module")
            self.assertRegex(
                str(renderers["legacy"](dict(ROW), bf)), r'^<b bf-s="index_[0-9a-z]{6}"></b>', "a build without `components` is named by its template"
            )

    def test_held_renderers_and_cross_module_exports(self):
        # A renderer the host registered before the bulk registration (which
        # the first `island` call runs) is kept, and an export key wins over
        # another module's directory key whatever order the manifest lists them.
        with tempfile.TemporaryDirectory() as d:
            for name in ("ui/cards/Header", "ui/header/SiteHeader", "ui/toggle-group/ToggleGroup", "ui/toast/ToastProvider", "ui/toast/Toast", "ui/alert/AlertProvider", "ui/alert/Alert"):
                os.makedirs(os.path.join(d, os.path.dirname(name)), exist_ok=True)
                with open(os.path.join(d, f"{name}.jinja"), "w", encoding="utf-8") as f:
                    f.write(scoped(os.path.basename(name)))
            bf = BarefootJS(None, {"backend": JinjaBackend(paths=[d])})
            bf._scope_id("Root_test")
            bf.register_child_renderer("toggle_group", lambda props, parent: "custom")
            bf.register_child_renderer("toast", lambda props, parent: "custom toast")
            manifest = {
                "ui/cards/index": {
                    "markedTemplate": "ui/cards/Header.jinja",
                    "components": {"Header": {"markedTemplate": "ui/cards/Header.jinja"}},
                },
                "ui/header/index": {
                    "markedTemplate": "ui/header/SiteHeader.jinja",
                    "components": {"SiteHeader": {"markedTemplate": "ui/header/SiteHeader.jinja"}},
                },
                "ui/toggle-group/index": {
                    "markedTemplate": "ui/toggle-group/ToggleGroup.jinja",
                    "components": {"ToggleGroup": {"markedTemplate": "ui/toggle-group/ToggleGroup.jinja"}},
                },
                # The entry template is the provider; `toast` is both the
                # directory key and the key of the `Toast` export.
                "ui/toast/index": {
                    "markedTemplate": "ui/toast/ToastProvider.jinja",
                    "components": {
                        "ToastProvider": {"markedTemplate": "ui/toast/ToastProvider.jinja"},
                        "Toast": {"markedTemplate": "ui/toast/Toast.jinja"},
                    },
                },
                "ui/alert/index": {
                    "markedTemplate": "ui/alert/AlertProvider.jinja",
                    "components": {
                        "AlertProvider": {"markedTemplate": "ui/alert/AlertProvider.jinja"},
                        "Alert": {"markedTemplate": "ui/alert/Alert.jinja"},
                    },
                },
            }
            bf.register_components_from_manifest(manifest)
            # A second registration (the first `island` call after the host
            # ran it) keeps what the first one resolved.
            bf._attrs.pop("_manifest_children_registered", None)
            bf.register_components_from_manifest(manifest)
            renderers = bf._child_renderers()
            self.assertEqual(renderers["toast"](dict(ROW), bf), "custom toast", "a held directory key is kept")
            self.assertRegex(str(renderers["alert"](dict(ROW), bf)), r'^<b bf-s="Alert_[0-9a-z]{6}"></b>', "the export, after registering twice")
            self.assertEqual(renderers["toggle_group"](dict(ROW), bf), "custom", "a renderer the host registered is kept")
            self.assertRegex(str(renderers["header"](dict(ROW), bf)), r'^<b bf-s="Header_[0-9a-z]{6}"></b>', "the export, not ui/header/index")
            self.assertRegex(str(renderers["site_header"](dict(ROW), bf)), r'^<b bf-s="SiteHeader_[0-9a-z]{6}"></b>')


if __name__ == "__main__":
    unittest.main()
