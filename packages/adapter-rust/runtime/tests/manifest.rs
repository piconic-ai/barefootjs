//! Tests for `manifest::register_components_from_manifest` /
//! `derive_stash_from_defaults` -- the production manifest-registration
//! path `integrations/axum` uses (port of `packages/adapter-jinja/python/
//! tests`' coverage for `runtime.py`'s `register_components_from_manifest`
//! / `_derive_stash_from_defaults`, adjusted for this crate's
//! registration-only shape -- see `src/manifest.rs`'s module docstring).

use barefootjs::manifest::{derive_stash_from_defaults, register_components_from_manifest, to_template_name};
use barefootjs::num::JsValue;
use barefootjs::{backend_minijinja, BfInstance, RenderSession};
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::Arc;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!(
            "bf-manifest-test-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }
    fn write(&self, name: &str, content: &str) {
        std::fs::write(self.0.join(name), content).unwrap();
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

fn obj(pairs: Vec<(&str, JsValue)>) -> JsValue {
    JsValue::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

#[test]
fn to_template_name_matches_ts_to_snake_case() {
    assert_eq!(to_template_name("ToggleItem"), "toggle_item");
    assert_eq!(to_template_name("PostListItem"), "post_list_item");
    assert_eq!(to_template_name("AIChatInteractive"), "a_i_chat_interactive");
    assert_eq!(to_template_name("Counter"), "counter");
}

#[test]
fn derive_stash_prefers_prop_over_static_value() {
    let defaults = obj(vec![
        ("count", obj(vec![("value", JsValue::Number(0.0))])),
        ("initial", obj(vec![("propName", JsValue::String("initial".into())), ("value", JsValue::Null)])),
    ]);
    // No matching prop: static fallback for both.
    let empty = JsValue::Object(BTreeMap::new());
    let out = derive_stash_from_defaults(&defaults, &empty);
    assert_eq!(out.as_object().unwrap().get("count"), Some(&JsValue::Number(0.0)));
    assert_eq!(out.as_object().unwrap().get("initial"), Some(&JsValue::Null));

    // Caller passed `initial`: propName-linked entry picks it up; unrelated
    // `count` entry (no propName) stays on its static default.
    let props = obj(vec![("initial", JsValue::Number(5.0))]);
    let out = derive_stash_from_defaults(&defaults, &props);
    assert_eq!(out.as_object().unwrap().get("initial"), Some(&JsValue::Number(5.0)));
    assert_eq!(out.as_object().unwrap().get("count"), Some(&JsValue::Number(0.0)));
}

#[test]
fn derive_stash_rest_props_prefers_props_own_key() {
    let defaults = obj(vec![("rest", obj(vec![("isRestProps", JsValue::Bool(true)), ("value", obj(vec![]))]))]);
    let props = obj(vec![("rest", obj(vec![("class", JsValue::String("x".into()))]))]);
    let out = derive_stash_from_defaults(&defaults, &props);
    let rest = out.as_object().unwrap().get("rest").unwrap().as_object().unwrap();
    assert_eq!(rest.get("class"), Some(&JsValue::String("x".into())));
}

/// The seed (spec/js-undefined-value.md, "Decisions" (6)): a destructure
/// default applies to an absent or `undefined` prop only; an explicit
/// `Null` is JS `null` and keeps its value.
#[test]
fn derive_stash_default_applies_to_absent_or_undefined_only() {
    let defaults = obj(vec![("v", obj(vec![("propName", JsValue::String("v".into())), ("value", JsValue::String("D".into()))]))]);
    let seed = |props: JsValue| derive_stash_from_defaults(&defaults, &props);
    assert_eq!(seed(obj(vec![])), obj(vec![("v", JsValue::String("D".into()))]));
    assert_eq!(seed(obj(vec![("v", JsValue::Undefined)])), obj(vec![("v", JsValue::String("D".into()))]));
    assert_eq!(seed(obj(vec![("v", JsValue::Null)])), obj(vec![("v", JsValue::Null)]));
    assert_eq!(seed(obj(vec![("v", JsValue::Number(0.0))])), obj(vec![("v", JsValue::Number(0.0))]));
}

/// `extractSsrDefaults` writes no `value` for a prop without a default
/// (rollout step U1); such a prop, absent or `undefined`, seeds
/// `JsValue::Undefined`, and a present `Null` stays `Null`.
#[test]
fn derive_stash_prop_without_a_default_seeds_undefined() {
    let defaults = obj(vec![("n", obj(vec![("propName", JsValue::String("n".into()))]))]);
    let seed = |props: JsValue| derive_stash_from_defaults(&defaults, &props);
    assert_eq!(seed(obj(vec![])), obj(vec![("n", JsValue::Undefined)]));
    assert_eq!(seed(obj(vec![("n", JsValue::Undefined)])), obj(vec![("n", JsValue::Undefined)]));
    assert_eq!(seed(obj(vec![("n", JsValue::Null)])), obj(vec![("n", JsValue::Null)]));
    assert_eq!(seed(obj(vec![("n", JsValue::Number(3.0))])), obj(vec![("n", JsValue::Number(3.0))]));
}

/// `{ n: count = 1 }` seeds `count` from the caller's `n`; a signal entry
/// keeps its `value`, and a rest entry prefers the caller's bag.
#[test]
fn derive_stash_renamed_signal_and_rest_entries() {
    let renamed = obj(vec![("count", obj(vec![("propName", JsValue::String("n".into())), ("value", JsValue::Number(1.0))]))]);
    assert_eq!(derive_stash_from_defaults(&renamed, &obj(vec![])), obj(vec![("count", JsValue::Number(1.0))]));
    assert_eq!(derive_stash_from_defaults(&renamed, &obj(vec![("n", JsValue::Null)])), obj(vec![("count", JsValue::Null)]));
    let defaults = obj(vec![
        ("count", obj(vec![("value", JsValue::Number(0.0))])),
        ("rest", obj(vec![("isRestProps", JsValue::Bool(true)), ("value", obj(vec![]))])),
    ]);
    assert_eq!(derive_stash_from_defaults(&defaults, &obj(vec![])), obj(vec![("count", JsValue::Number(0.0)), ("rest", obj(vec![]))]));
    let bag = obj(vec![("a", JsValue::Number(1.0))]);
    assert_eq!(derive_stash_from_defaults(&defaults, &obj(vec![("rest", bag.clone())])), obj(vec![("count", JsValue::Number(0.0)), ("rest", bag)]));
}

#[test]
fn derive_stash_bare_value_entry_passes_through() {
    // A non-object entry (bare JSON value) is used as-is -- mirrors
    // Python's `if not isinstance(d, dict): extra[name] = d`.
    let defaults = obj(vec![("flag", JsValue::Bool(true))]);
    let out = derive_stash_from_defaults(&defaults, &JsValue::Object(BTreeMap::new()));
    assert_eq!(out.as_object().unwrap().get("flag"), Some(&JsValue::Bool(true)));
}

/// End-to-end: register a flat manifest (the shape every `integrations/*`
/// example actually produces) and confirm a real template's
/// `bf.render_child('post_list_item', ...)` resolves through it, with the
/// child's own ssrDefaults seeding an unset field.
#[test]
fn register_from_flat_manifest_wires_render_child() {
    let dir = TempDir::new("flat");
    dir.write(
        "post_list.j2",
        "{{ bf.render_child('post_list_item', {'title': 'Hello'}) | safe }}",
    );
    dir.write("PostListItem.j2", "{{ title }}/{{ bf.string(pinned) }}");

    let manifest = obj(vec![
        ("__barefoot__", obj(vec![("markedTemplate", JsValue::String(String::new()))])),
        (
            "PostListItem",
            obj(vec![
                ("markedTemplate", JsValue::String("templates/PostListItem.j2".into())),
                ("ssrDefaults", obj(vec![("pinned", obj(vec![("value", JsValue::Bool(false))]))])),
            ]),
        ),
    ]);

    let session = RenderSession::new();
    register_components_from_manifest(&session, &manifest, &HashMap::new());

    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "post_list", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    assert_eq!(html.trim(), "Hello/false");
}

/// A `signal_init` override for a registry key wins over the manifest's
/// own static ssrDefaults value.
#[test]
fn register_from_flat_manifest_applies_signal_init_override() {
    let dir = TempDir::new("override");
    dir.write("root.j2", "{{ bf.render_child('widget', {}) | safe }}");
    dir.write("Widget.j2", "{{ bf.string(level) }}");

    let manifest = obj(vec![(
        "Widget",
        obj(vec![
            ("markedTemplate", JsValue::String("templates/Widget.j2".into())),
            ("ssrDefaults", obj(vec![("level", obj(vec![("value", JsValue::Number(1.0))]))])),
        ]),
    )]);

    let mut signal_init = HashMap::new();
    signal_init.insert("widget".to_string(), obj(vec![("level", JsValue::Number(9.0))]));

    let session = RenderSession::new();
    register_components_from_manifest(&session, &manifest, &signal_init);

    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    assert_eq!(html.trim(), "9");
}

/// A `signal_init` override wins over a CALLER-SUPPLIED prop of the same
/// name, not just the manifest's static default (#2524 precedence flip --
/// see `manifest.rs`'s registration-site comment). Pre-#2524 this function
/// flattened `ssr_defaults` at registration time and `render_child` applied
/// the caller's props LAST, so a caller-supplied `level` would have beaten
/// the override; now `render_child` applies the resolved `signal_init`
/// override LAST, matching the Python/PHP/Perl ports' `{**props, **extra}`
/// / `props.merge(extra)` merge order.
#[test]
fn register_from_flat_manifest_override_wins_over_caller_prop() {
    let dir = TempDir::new("override-vs-caller");
    dir.write("root.j2", "{{ bf.render_child('widget', {'level': 3}) | safe }}");
    dir.write("Widget.j2", "{{ bf.string(level) }}");

    let manifest = obj(vec![(
        "Widget",
        obj(vec![
            ("markedTemplate", JsValue::String("templates/Widget.j2".into())),
            ("ssrDefaults", obj(vec![("level", obj(vec![("value", JsValue::Number(1.0))]))])),
        ]),
    )]);

    let mut signal_init = HashMap::new();
    signal_init.insert("widget".to_string(), obj(vec![("level", JsValue::Number(9.0))]));

    let session = RenderSession::new();
    register_components_from_manifest(&session, &manifest, &signal_init);

    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    // The caller passed `level: 3`, but the `signal_init` override (9) wins.
    assert_eq!(html.trim(), "9");
}

/// `ui/<name>/index`-shaped entries (the component-library registry
/// convention Python's port targets) still register correctly.
#[test]
fn register_from_ui_prefixed_manifest_entry() {
    let dir = TempDir::new("ui");
    dir.write("root.j2", "{{ bf.render_child('button', {}) | safe }}");
    dir.write("Button.j2", "btn");

    let manifest = obj(vec![(
        "ui/button/index",
        obj(vec![("markedTemplate", JsValue::String("templates/Button.j2".into()))]),
    )]);

    let session = RenderSession::new();
    register_components_from_manifest(&session, &manifest, &HashMap::new());

    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    assert_eq!(html.trim(), "btn");
}

/// A slotless child (a loop row's root) mints its own `<Name>_<suffix>`
/// scope id, and the client hydrates it by that prefix. The child's template
/// names the id (`bf.server_root('Badge')`, the export name it was compiled
/// as), so a `ui/<name>/index` entry's child is scoped by it whichever key or
/// template path the registry reached it by; a build without `components`
/// renders its entry template the same way.
#[test]
fn slotless_ui_children_are_scoped_by_export_name() {
    let dir = TempDir::new("ui-scope");
    for d in ["ui/badge", "ui/toggle-group", "ui/legacy"] {
        std::fs::create_dir_all(dir.0.join(d)).unwrap();
    }
    for (t, name) in [
        ("ui/badge/Badge", "Badge"),
        ("ui/toggle-group/ToggleGroup", "ToggleGroup"),
        ("ui/toggle-group/ToggleGroupItem", "ToggleGroupItem"),
        ("ui/legacy/index", "Legacy"),
    ] {
        dir.write(&format!("{t}.j2"), &format!("{{% set bf = bf.server_root('{name}') %}}<b bf-s=\"{{{{ bf.scope_attr() }}}}\"></b>"));
    }
    dir.write(
        "root.j2",
        "{{ bf.render_child('badge', {}) | safe }}|{{ bf.render_child('legacy', {}) | safe }}\
         |{{ bf.render_child('toggle_group', {}) | safe }}|{{ bf.render_child('toggle_group_item', {}) | safe }}",
    );

    let row = |t: &str| obj(vec![("markedTemplate", JsValue::String(format!("templates/{t}.j2")))]);
    let manifest = obj(vec![
        (
            "ui/badge/index",
            obj(vec![
                ("markedTemplate", JsValue::String("templates/ui/badge/Badge.j2".into())),
                ("components", obj(vec![("Badge", row("ui/badge/Badge"))])),
            ]),
        ),
        (
            "ui/toggle-group/index",
            obj(vec![
                ("markedTemplate", JsValue::String("templates/ui/toggle-group/ToggleGroup.j2".into())),
                (
                    "components",
                    obj(vec![
                        ("ToggleGroupItem", row("ui/toggle-group/ToggleGroupItem")),
                        ("ToggleGroup", row("ui/toggle-group/ToggleGroup")),
                    ]),
                ),
            ]),
        ),
        ("ui/legacy/index", obj(vec![("markedTemplate", JsValue::String("templates/ui/legacy/index.j2".into()))])),
    ]);

    let session = RenderSession::new();
    register_components_from_manifest(&session, &manifest, &HashMap::new());
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    let parts: Vec<&str> = html.trim().split('|').collect();
    let [badge, legacy, group, item] = parts[..] else { panic!("four renders: {html}") };
    assert!(badge.starts_with("<b bf-s=\"Badge_"), "directory key -> export: {badge}");
    assert!(legacy.starts_with("<b bf-s=\"Legacy_"), "a build without components renders too: {legacy}");
    // The keys a compiled template calls each export of the module by.
    assert!(group.starts_with("<b bf-s=\"ToggleGroup_"), "toggle_group: {group}");
    assert!(item.starts_with("<b bf-s=\"ToggleGroupItem_"), "toggle_group_item: {item}");
}

/// A renderer the host registered before the bulk registration (which the
/// first `island` call runs) is kept, and an export key wins over another
/// module's directory key: `ui/header/index` sorts after `ui/cards/index`, so
/// registering export keys entry by entry would let the directory key
/// `header` shadow the export `Header` of `ui/cards/index`.
#[test]
fn held_renderers_are_kept_and_export_keys_win_across_modules() {
    let dir = TempDir::new("ui-held");
    for d in ["ui/cards", "ui/header", "ui/toggle-group", "ui/toast", "ui/alert"] {
        std::fs::create_dir_all(dir.0.join(d)).unwrap();
    }
    for t in [
        "ui/cards/Header",
        "ui/header/SiteHeader",
        "ui/toggle-group/ToggleGroup",
        "ui/toast/ToastProvider",
        "ui/toast/Toast",
        "ui/alert/AlertProvider",
        "ui/alert/Alert",
    ] {
        let name = t.rsplit('/').next().unwrap();
        dir.write(&format!("{t}.j2"), &format!("{{% set bf = bf.server_root('{name}') %}}<b bf-s=\"{{{{ bf.scope_attr() }}}}\"></b>"));
    }
    dir.write("custom.j2", "custom");
    dir.write(
        "root.j2",
        "{{ bf.render_child('toggle_group', {}) | safe }}|{{ bf.render_child('header', {}) | safe }}\
         |{{ bf.render_child('site_header', {}) | safe }}|{{ bf.render_child('toast', {}) | safe }}\
         |{{ bf.render_child('alert', {}) | safe }}",
    );

    let module = |file: &str, export: &str| {
        let row = obj(vec![("markedTemplate", JsValue::String(format!("templates/{file}.j2")))]);
        obj(vec![
            ("markedTemplate", JsValue::String(format!("templates/{file}.j2"))),
            ("components", obj(vec![(export, row)])),
        ])
    };
    let provider_module = |dir: &str, export: &str| {
        let row = |name: &str| obj(vec![("markedTemplate", JsValue::String(format!("templates/{dir}/{name}.j2")))]);
        obj(vec![
            ("markedTemplate", JsValue::String(format!("templates/{dir}/{export}Provider.j2"))),
            ("components", obj(vec![(&format!("{export}Provider"), row(&format!("{export}Provider"))), (export, row(export))])),
        ])
    };
    let manifest = obj(vec![
        ("ui/cards/index", module("ui/cards/Header", "Header")),
        ("ui/header/index", module("ui/header/SiteHeader", "SiteHeader")),
        ("ui/toggle-group/index", module("ui/toggle-group/ToggleGroup", "ToggleGroup")),
        // The entry template is the provider; `toast` is both the directory
        // key and the key of the `Toast` export.
        ("ui/toast/index", provider_module("ui/toast", "Toast")),
        ("ui/alert/index", provider_module("ui/alert", "Alert")),
    ]);

    let session = RenderSession::new();
    let custom = || barefootjs::ChildRendererSpec {
        component_name: "Custom".to_string(),
        template: "custom".to_string(),
        ssr_defaults: JsValue::Object(BTreeMap::new()),
        rest_props_name: None,
        param_names: Vec::new(),
    };
    session.register_child_renderer("toggle_group".to_string(), custom());
    session.register_child_renderer("toast".to_string(), custom());
    // A second registration (the first `island` call after the host ran it)
    // keeps what the first one resolved.
    register_components_from_manifest(&session, &manifest, &HashMap::new());
    register_components_from_manifest(&session, &manifest, &HashMap::new());
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session)).pin_scope_id("test");
    let html = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();
    let parts: Vec<&str> = html.trim().split('|').collect();
    let [group, header, site, toast, alert] = parts[..] else { panic!("five renders: {html}") };
    assert_eq!(group, "custom", "a renderer the host registered is kept");
    assert_eq!(toast, "custom", "a held directory key is kept");
    assert!(alert.starts_with("<b bf-s=\"Alert_"), "the export, after registering twice: {alert}");
    assert!(header.starts_with("<b bf-s=\"Header_"), "the export, not ui/header/index: {header}");
    assert!(site.starts_with("<b bf-s=\"SiteHeader_"), "site_header: {site}");
}
