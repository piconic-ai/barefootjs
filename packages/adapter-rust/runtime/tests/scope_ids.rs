//! Scope ids as the runtime places them (spec/scope-ids.md): what a compiled
//! call tells the runtime (the placement argument: `slot`, `own`, `unit`,
//! `unsendable`; callback marks, `row_push` / `row_pop`) and what an instance does with it
//! (`client_root` / `server_root` / `root_unit`). The ids are compared with the
//! ones `barefootjs::scope_id` computes for the position, which
//! `tests/scope_id_vectors.rs` holds to the reference; the adapter's own
//! conformance suite holds whole components to Hono's raw ids.

use barefootjs::num::JsValue;
use barefootjs::runtime::ChildRendererSpec;
use barefootjs::scope_id::{row_key_text, scope_id, ScopePosition, ScopeUnit};
use barefootjs::{backend_minijinja, BfInstance, RenderSession};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!(
            "bf-scope-ids-test-{tag}-{}-{}",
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

fn empty() -> JsValue {
    JsValue::Object(BTreeMap::new())
}

fn session_with(names: &[(&str, &str)]) -> Arc<RenderSession> {
    let session = RenderSession::new();
    for (key, component) in names {
        session.register_child_renderer(
            key.to_string(),
            ChildRendererSpec {
                component_name: component.to_string(),
                template: key.to_string(),
                ssr_defaults: empty(),
                rest_props_name: None,
                param_names: vec![],
            },
        );
    }
    session
}

fn try_render(dir: &TempDir, session: Arc<RenderSession>) -> Result<String, minijinja::Error> {
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(session).pin_scope_id("Page_test");
    backend_minijinja::render_entry(&env, "root", root.as_mj_value(), &empty(), &[])
}

fn render(dir: &TempDir, session: Arc<RenderSession>) -> String {
    try_render(dir, session).unwrap()
}

fn child_id(name: &str, unit: ScopeUnit, parent: &str, row: &str, k: u64) -> String {
    scope_id(name, &ScopePosition::Child { unit, parent: parent.to_string(), row: row.to_string(), async_ordinals: Vec::new() }, k)
}

const ITEM: &str = "{% set bf = bf.server_root('Item') %}[{{ bf.scope_attr() }}]";

/// The rows of a loop tell their instances apart by the row's key, nested
/// loops by the keys of both, and a repeated key by the occurrence number.
#[test]
fn row_keys_make_the_path_and_a_repeated_key_advances_the_occurrence() {
    let dir = TempDir::new("rows");
    dir.write(
        "root.j2",
        "{% for g in groups %}{% set _r = bf.row_push(g.id) %}\
         {% for it in g.items %}{% set _r2 = bf.row_push(it) %}{{ bf.render_child('item', {}, {'own': true}) | safe }}{% set _r3 = bf.row_pop() %}{% endfor %}\
         {% set _r4 = bf.row_pop() %}{% endfor %}",
    );
    dir.write("item.j2", ITEM);
    // Two groups, the second with a repeated item key.
    let session = session_with(&[("item", "Item")]);
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(session).pin_scope_id("Page_test");
    let vars = JsValue::from_json(&serde_json::json!({"groups": [{"id": "a", "items": [1, 2]}, {"id": "b", "items": [1, 1]}]}));
    let out = backend_minijinja::render_named(&env, "root", root.as_mj_value(), &vars).unwrap();

    let id = |row: &str, k: u64| child_id("Item", ScopeUnit::Document, "Page_test", row, k);
    let path = |keys: &[&str]| keys.iter().map(|k| format!("{}:{k}", k.len())).collect::<String>();
    let want = [
        id(&path(&["a", "1"]), 0),
        id(&path(&["a", "2"]), 0),
        id(&path(&["b", "1"]), 0),
        id(&path(&["b", "1"]), 1),
    ]
    .iter()
    .map(|id| format!("[{id}]"))
    .collect::<String>();
    assert_eq!(out, want);
}

/// A client child written inside a region of its host renders in another unit
/// than its host: an independent root with no host link, a root marker, its
/// own props and the call site it was written at.
#[test]
fn a_client_child_in_a_region_is_an_independent_root() {
    let dir = TempDir::new("region");
    dir.write("root.j2", "{{ bf.render_child('inner', {'label': 'x'}, {'slot': 's0', 'unit': bf.region_unit('r1')}) | safe }}");
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}></b>");

    let out = render(&dir, session_with(&[("inner", "Inner")]));

    let id = child_id("Inner", ScopeUnit::Region("r1".into()), "Page_test_s0", "", 0);
    assert_eq!(out, format!("<b bf-s=\"{id}\" bf-call=\"Page_test_s0\" bf-r=\"\"  bf-p='{{&#34;label&#34;:&#34;x&#34;}}'></b>"));
}

/// The same call in a unit the host is in keeps its host link.
#[test]
fn a_client_child_in_the_hosts_own_unit_keeps_the_link() {
    let dir = TempDir::new("same-unit");
    dir.write("root.j2", "{{ bf.render_child('inner', {}, {'slot': 's0'}) | safe }}");
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}></b>");

    let out = render(&dir, session_with(&[("inner", "Inner")]));

    assert_eq!(out, "<b bf-s=\"Page_test_s0\" bf-h=\"Page_test\" bf-m=\"s0\"></b>");
}

#[test]
fn a_permanent_unit_is_named_by_its_key_and_an_empty_key_names_none() {
    let dir = TempDir::new("permanent");
    dir.write(
        "root.j2",
        "{{ bf.render_child('inner', {}, {'slot': 's0', 'unit': bf.permanent_unit('k1')}) | safe }}|\
         {{ bf.render_child('inner', {}, {'slot': 's1', 'unit': (bf.permanent_unit('', none) or bf.region_unit('r2'))}) | safe }}|\
         {{ bf.render_child('inner', {}, {'slot': 's2', 'unit': bf.permanent_unit('')}) | safe }}",
    );
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}></b>");

    let out = render(&dir, session_with(&[("inner", "Inner")]));

    let permanent = child_id("Inner", ScopeUnit::Permanent("k1".into()), "Page_test_s0", "", 0);
    let region = child_id("Inner", ScopeUnit::Region("r2".into()), "Page_test_s1", "", 0);
    assert_eq!(
        out,
        format!(
            "<b bf-s=\"{permanent}\" bf-call=\"Page_test_s0\" bf-r=\"\"></b>|<b bf-s=\"{region}\" bf-call=\"Page_test_s1\" bf-r=\"\"></b>|<b bf-s=\"Page_test_s2\" bf-h=\"Page_test\" bf-m=\"s2\"></b>"
        )
    );
}

/// A server component called inside a unit of its host takes the host's
/// position only in the host's unit; it never becomes a hydration root.
#[test]
fn a_server_child_across_a_unit_mints_below_the_slot_scope() {
    let dir = TempDir::new("server-region");
    dir.write("root.j2", "{{ bf.render_child('cell', {}, {'slot': 's0', 'unit': bf.region_unit('r1')}) | safe }}");
    dir.write("cell.j2", "{% set bf = bf.server_root('Cell') %}<td bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}></td>");

    let out = render(&dir, session_with(&[("cell", "Cell")]));

    let id = child_id("Cell", ScopeUnit::Region("r1".into()), "Page_test_s0", "", 0);
    assert_eq!(out, format!("<td bf-s=\"{id}\" ></td>"));
}

/// A signal cannot be given to a root that initializes itself: the render
/// fails and names the component, the prop and the unit.
#[test]
fn an_unsendable_prop_across_a_unit_refuses_the_render() {
    let dir = TempDir::new("unsendable");
    dir.write(
        "root.j2",
        "{{ bf.render_child('inner', {'count': 1}, {'slot': 's0', 'unit': bf.region_unit('r1'), 'unsendable': {'count': 'signal'}}) | safe }}",
    );
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\"></b>");

    let err = try_render(&dir, session_with(&[("inner", "Inner")])).unwrap_err();

    let message = format!("{err:#}");
    assert!(message.contains("[barefootjs]"), "{message}");
    assert!(message.contains("Inner") && message.contains("count") && message.contains("r1"), "{message}");
}

/// The same prop on a call that stays in its host's unit is plain data.
#[test]
fn an_unsendable_prop_in_the_hosts_own_unit_is_not_refused() {
    let dir = TempDir::new("unsendable-same");
    dir.write("root.j2", "{{ bf.render_child('inner', {'count': 1}, {'slot': 's0', 'unsendable': {'count': 'signal'}}) | safe }}");
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\"></b>");

    assert_eq!(render(&dir, session_with(&[("inner", "Inner")])), "<b bf-s=\"Page_test_s0\"></b>");
}

/// A function the caller wrote crosses nowhere. The mark sits in the ordered
/// prop fold: a later spread that supplies the prop replaces it, an earlier one
/// does not.
#[test]
fn a_written_callback_is_refused_across_a_unit_unless_a_later_spread_replaces_it() {
    let dir = TempDir::new("callback");
    let call = |props: &str| format!("{{{{ bf.render_child('inner', {props}, {{'slot': 's0', 'unit': bf.region_unit('r1')}}) | safe }}}}");
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\"></b>");

    dir.write("root.j2", &call("{'onPick': bf.callback_mark()}"));
    let err = try_render(&dir, session_with(&[("inner", "Inner")])).unwrap_err();
    let message = format!("{err:#}");
    assert!(message.contains("onPick") && message.contains("Inner"), "{message}");

    // A spread after the mark supplies the prop: it is data now.
    dir.write("root.j2", &call("dict({'onPick': bf.callback_mark()}, **{'onPick': 'x'})"));
    assert!(try_render(&dir, session_with(&[("inner", "Inner")])).is_ok());

    // A spread before the mark does not hide it.
    dir.write("root.j2", &call("dict({'onPick': 'x'}, **{'onPick': bf.callback_mark()})"));
    assert!(try_render(&dir, session_with(&[("inner", "Inner")])).is_err());
}

/// A mark stays among the props, so a wrapper that spreads them onward hands
/// it to the callee that crosses a unit.
#[test]
fn a_callback_mark_forwarded_by_a_wrapper_is_refused_where_the_unit_is_crossed() {
    let dir = TempDir::new("callback-forwarded");
    dir.write("root.j2", "{{ bf.render_child('wrap', {'onPick': bf.callback_mark()}, {'slot': 's0'}) | safe }}");
    dir.write(
        "wrap.j2",
        "{% set bf = bf.server_root('Wrap') %}{{ bf.render_child('inner', ({'onPick': onPick} if bf.passed('onPick', onPick is defined) else {}), {'slot': 's1', 'unit': bf.region_unit('r1')}) | safe }}",
    );
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\"></b>");

    let err = try_render(&dir, session_with(&[("wrap", "Wrap"), ("inner", "Inner")])).unwrap_err();
    assert!(format!("{err:#}").contains("onPick"), "{err:#}");
}

/// A prop a component author names like a placement key is only a prop.
#[test]
fn a_prop_named_like_a_placement_key_is_a_prop() {
    let dir = TempDir::new("prop-named-own");
    dir.write("root.j2", "{{ bf.render_child('inner', {'own': 'keep', 'unit': 'u'}, {'slot': 's0'}) | safe }}");
    dir.write("inner.j2", "{% set bf = bf.client_root('Inner') %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}>{{ own }}{{ unit }}</b>");

    let out = render(&dir, session_with(&[("inner", "Inner")]));

    assert!(out.starts_with("<b bf-s=\"Page_test_s0\"") && out.ends_with(">keepu</b>"), "{out}");
}

/// A row key is the text JS `String()` gives it: `null` and `undefined` are not
/// the empty string, and not each other.
#[test]
fn null_and_undefined_row_keys_are_the_text_js_gives_them() {
    assert_eq!(row_key_text(&JsValue::Null).unwrap(), "null");
    assert_eq!(row_key_text(&JsValue::Undefined).unwrap(), "undefined");
    assert_eq!(row_key_text(&JsValue::String(String::new())).unwrap(), "");
}

/// A component whose root branches open different units names the one that
/// renders; the id of the context's unit stays reserved, so the next root of
/// the name continues from the occurrence number after it.
#[test]
fn a_root_that_names_its_unit_where_it_renders_reserves_the_context_unit_id() {
    let dir = TempDir::new("root-unit");
    dir.write("root.j2", "{{ bf.render_child('inner', {}, {'slot': 's0'}) | safe }}|{{ bf.render_child('inner', {}, {'slot': 's1'}) | safe }}");
    dir.write(
        "inner.j2",
        "{% set bf = bf.client_root('Inner') %}{% set bf = bf.root_unit(bf.region_unit('r1')) %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}></b>",
    );

    let out = render(&dir, session_with(&[("inner", "Inner")]));

    let first = child_id("Inner", ScopeUnit::Region("r1".into()), "Page_test_s0", "", 0);
    let second = child_id("Inner", ScopeUnit::Region("r1".into()), "Page_test_s1", "", 0);
    assert_eq!(out, format!("<b bf-s=\"{first}\" bf-call=\"Page_test_s0\" bf-r=\"\"></b>|<b bf-s=\"{second}\" bf-call=\"Page_test_s1\" bf-r=\"\"></b>"));
}

/// Two roots of one name in one render are the first and second occurrence; a
/// new render starts again.
#[test]
fn mint_root_follows_render_order_and_a_new_session_starts_over() {
    let session = RenderSession::new();
    let a = session.mint_root("Counter");
    let b = session.mint_root("Counter");
    let other = session.mint_root("Gauge");
    assert_ne!(a, b);
    assert!(a.starts_with("Counter_") && other.starts_with("Gauge_"));
    assert_eq!(RenderSession::new().mint_root("Counter"), a);
}
