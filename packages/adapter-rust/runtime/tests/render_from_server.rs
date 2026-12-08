//! `render_from_server` + `client_root`: a `"use client"` child that a
//! server component's template renders is a hydration root of its own
//! (#4100). Ported from
//! `packages/adapter-jinja/python/tests/test_render_from_server.py`.
//!
//! As in `render_child.rs`, the contract is driven through real `.j2`
//! renders. The client templates start the way compiled ones do:
//! `{% set bf = bf.client_root('<Name>') %}`.

use barefootjs::num::JsValue;
use barefootjs::runtime::ChildRendererSpec;
use barefootjs::{backend_minijinja, BfInstance, RenderSession};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!(
            "bf-render-from-server-test-{tag}-{}-{}",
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

const AVATAR: &str = "{% set bf = bf.client_root('Avatar') %}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}{{ bf.props_attr() | safe }}></b>";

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

/// `scope` is the id a pinned page root keeps (a fixture's `<Name>_test`).
fn render(dir: &TempDir, session: Arc<RenderSession>, scope: &str) -> String {
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(session).pin_scope_id(scope);
    backend_minijinja::render_entry(&env, "root", root.as_mj_value(), &empty(), &[]).unwrap()
}

/// The six base36 characters of the first `<prefix>xxxxxx` scope id in `html`.
fn suffix_after<'a>(html: &'a str, prefix: &str) -> &'a str {
    let at = html.find(prefix).unwrap_or_else(|| panic!("no `{prefix}` in {html}")) + prefix.len();
    let suffix = &html[at..at + 6];
    assert!(suffix.chars().all(|c| c.is_ascii_digit() || c.is_ascii_lowercase()), "not a scope suffix: {suffix} in {html}");
    suffix
}

#[test]
fn client_child_of_a_server_component_is_its_own_root() {
    let dir = TempDir::new("root");
    dir.write("root.j2", "{{ bf.render_from_server('avatar', {'name': 'Ada', '_bf_slot': 's0', 'key': 'k1'}) | safe }}");
    dir.write("avatar.j2", AVATAR);

    let out = render(&dir, session_with(&[("avatar", "Avatar")]), "Page_test");

    let suffix = suffix_after(&out, "bf-s=\"Avatar_");
    // Its own scope, a root, no host/slot identity, and its own props
    // without the render-only keys.
    assert_eq!(out, format!("<b bf-s=\"Avatar_{suffix}\" bf-r=\"\" bf-p='{{&#34;name&#34;:&#34;Ada&#34;}}'></b>"));
}

#[test]
fn captured_jsx_is_not_serialized() {
    let dir = TempDir::new("jsx");
    dir.write(
        "root.j2",
        "{% set cap %}<em>x</em>{% endset %}{{ bf.render_from_server('avatar', {'name': 'Ada', 'children': cap}) | safe }}",
    );
    dir.write("avatar.j2", AVATAR);

    let out = render(&dir, session_with(&[("avatar", "Avatar")]), "Page_test");

    assert!(out.contains("bf-p='{&#34;name&#34;:&#34;Ada&#34;}'"), "{out}");
}

#[test]
fn client_child_of_a_client_component_stays_a_child() {
    let dir = TempDir::new("child");
    dir.write("root.j2", "{{ bf.render_child('avatar', {'name': 'Ada', '_bf_slot': 's0'}) | safe }}");
    dir.write("avatar.j2", AVATAR);

    let out = render(&dir, session_with(&[("avatar", "Avatar")]), "Form_test");

    assert_eq!(out, "<b bf-s=\"Form_test_s0\" bf-h=\"Form_test\" bf-m=\"s0\"></b>");
}

#[test]
fn server_child_inherits_the_slot_scope_and_its_client_child_is_a_root() {
    let dir = TempDir::new("server-child");
    dir.write("root.j2", "{{ bf.render_from_server('card', {'name': 'Ada', '_bf_slot': 's3'}) | safe }}");
    dir.write(
        "card.j2",
        "{% set bf = bf.server_root('Card') %}<i bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_from_server('avatar', {'name': name, '_bf_slot': 's0'}) | safe }}</i>",
    );
    dir.write("avatar.j2", AVATAR);

    let out = render(&dir, session_with(&[("avatar", "Avatar"), ("card", "Card")]), "Page_test");

    let suffix = suffix_after(&out, "bf-s=\"Avatar_");
    assert_eq!(
        out,
        format!("<i bf-s=\"Page_test_s3\"><b bf-s=\"Avatar_{suffix}\" bf-r=\"\" bf-p='{{&#34;name&#34;:&#34;Ada&#34;}}'></b></i>")
    );
}

#[test]
fn a_root_client_component_is_unchanged() {
    let dir = TempDir::new("page-root");
    dir.write("root.j2", AVATAR);

    let out = render(&dir, session_with(&[]), "Avatar_root");

    assert_eq!(out, "<b bf-s=\"Avatar_root\" bf-r=\"\"></b>");
}

/// A host does not choose a page root's id: its template mints it from the
/// name, and a second render of the same page gives the same id. Two roots of
/// one name in one render are told apart by the order they render in.
#[test]
fn a_root_client_component_mints_its_own_id() {
    let dir = TempDir::new("page-root-mint");
    dir.write("root.j2", AVATAR);
    let env = backend_minijinja::build_environment(&dir.0);
    let page = |session: Arc<RenderSession>| {
        let root = BfInstance::root(session);
        backend_minijinja::render_entry(&env, "root", root.as_mj_value(), &empty(), &[]).unwrap()
    };

    let session = RenderSession::new();
    let first = page(Arc::clone(&session));
    let second = page(session);
    let suffix = suffix_after(&first, "bf-s=\"Avatar_");
    assert_eq!(first, format!("<b bf-s=\"Avatar_{suffix}\" bf-r=\"\"></b>"));
    assert_ne!(first, second, "a second root of one name in one render is the second occurrence");
    assert_eq!(page(RenderSession::new()), first, "a new render starts over");
}

/// The root taken from a `render_from_server` call belongs to the component
/// that call renders, not to the children it renders in turn; those chain
/// off the new root's scope.
#[test]
fn a_nested_client_child_does_not_take_the_outer_call() {
    let dir = TempDir::new("nested");
    dir.write("root.j2", "{{ bf.render_from_server('wrapper', {'title': 't', '_bf_slot': 's0'}) | safe }}");
    dir.write(
        "wrapper.j2",
        "{% set bf = bf.client_root('Wrapper') %}<div bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }}>{% for i in [1] %}{{ bf.render_child('avatar', {'name': 'in', '_bf_slot': 's1'}) | safe }}{% endfor %}</div>",
    );
    dir.write("avatar.j2", AVATAR);

    let out = render(&dir, session_with(&[("avatar", "Avatar"), ("wrapper", "Wrapper")]), "Page_test");

    let suffix = suffix_after(&out, "bf-s=\"Wrapper_");
    assert_eq!(
        out,
        format!(
            "<div bf-s=\"Wrapper_{suffix}\" bf-r=\"\"><b bf-s=\"Wrapper_{suffix}_s1\" bf-h=\"Wrapper_{suffix}\" bf-m=\"s1\"></b></div>"
        )
    );
}

const BADGE: &str = "{% set bf = bf.client_root('Badge') %}{{ bf.scope_comment() | safe }}<i></i>{{ bf.scope_comment_end() | safe }}";

/// A fragment-rooted client child of a server component writes its props
/// in the scope comment. Nothing is decoded inside an HTML comment and
/// `-->` ends it, so `<` and `>` are JSON escapes.
#[test]
fn a_fragment_rooted_root_escapes_markup_in_its_comment_json() {
    let dir = TempDir::new("comment-json");
    dir.write("root.j2", "{{ bf.render_from_server('badge', {'label': 'A|h=x|m=y-->da<b>', '_bf_slot': 's0'}) | safe }}");
    dir.write("badge.j2", BADGE);

    let out = render(&dir, session_with(&[("badge", "Badge")]), "Page_test");

    let suffix = suffix_after(&out, "<!--bf-scope:Badge_");
    assert_eq!(
        out,
        format!(
            "<!--bf-scope:Badge_{suffix}|{{\"label\":\"A|h=x|m=y--\\u003eda\\u003cb\\u003e\"}}--><i></i><!--bf-/scope:Badge_{suffix}-->"
        )
    );
}

/// A server component's template calls `scope_comment(false)` and
/// `hydration_attrs(false)`. Rendered by a server component, it names no
/// host and writes no props.
#[test]
fn a_server_child_of_a_server_component_names_no_host() {
    let dir = TempDir::new("server-in-server");
    dir.write(
        "root.j2",
        "{{ bf.render_from_server('row', {'token': 'tok_SECRET', '_bf_slot': 's0'}) | safe }}{{ bf.render_from_server('cell', {'_bf_slot': 's1'}) | safe }}",
    );
    dir.write("row.j2", "{% set bf = bf.server_root('Row') %}{{ bf.scope_comment(false) | safe }}<i></i>{{ bf.scope_comment_end() | safe }}");
    dir.write("cell.j2", "{% set bf = bf.server_root('Cell') %}<td bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}></td>");

    let out = render(&dir, session_with(&[("row", "Row"), ("cell", "Cell")]), "Page_test");

    assert_eq!(out, "<!--bf-scope:Page_test_s0--><i></i><!--bf-/scope:Page_test_s0--><td bf-s=\"Page_test_s1\" ></td>");
}

/// Rendered in a `"use client"` component's slot, it keeps the host link:
/// its id is the host's id plus the slot, so without it the hydration walk
/// would resolve it as a second instance of the host. It is still no root
/// and writes no props.
#[test]
fn a_server_child_of_a_client_component_keeps_its_host_link() {
    let dir = TempDir::new("server-in-client");
    dir.write(
        "root.j2",
        "{{ bf.render_child('row', {'token': 'tok_SECRET', '_bf_slot': 's0'}) | safe }}{{ bf.render_child('cell', {'_bf_slot': 's1'}) | safe }}",
    );
    dir.write("row.j2", "{% set bf = bf.server_root('Row') %}{{ bf.scope_comment(false) | safe }}<i></i>{{ bf.scope_comment_end() | safe }}");
    dir.write("cell.j2", "{% set bf = bf.server_root('Cell') %}<td bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}></td>");

    let out = render(&dir, session_with(&[("row", "Row"), ("cell", "Cell")]), "Panel_test");

    assert_eq!(
        out,
        "<!--bf-scope:Panel_test_s0|h=Panel_test|m=s0--><i></i><!--bf-/scope:Panel_test_s0--><td bf-s=\"Panel_test_s1\" bf-h=\"Panel_test\" bf-m=\"s1\"></td>"
    );
}

/// A server component passes on the link it has. Two levels below a
/// `"use client"` component the scope id still starts with that
/// component's id, so the grandchild names its host too, element-rooted or
/// fragment-rooted. A `"use client"` child down there is still its own root.
#[test]
fn a_server_grandchild_of_a_client_component_keeps_a_host_link() {
    let dir = TempDir::new("server-grandchild");
    dir.write("root.j2", "{{ bf.render_child('section', {'_bf_slot': 's2'}) | safe }}");
    dir.write(
        "section.j2",
        "{% set bf = bf.server_root('Section') %}<section bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}>{{ bf.render_from_server('cell', {'_bf_slot': 's0'}) | safe }}{{ bf.render_from_server('row', {'_bf_slot': 's1'}) | safe }}{{ bf.render_from_server('avatar', {'name': 'Ada', '_bf_slot': 's3'}) | safe }}</section>",
    );
    dir.write("row.j2", "{% set bf = bf.server_root('Row') %}{{ bf.scope_comment(false) | safe }}<i></i>{{ bf.scope_comment_end() | safe }}");
    dir.write("cell.j2", "{% set bf = bf.server_root('Cell') %}<td bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}></td>");
    dir.write("avatar.j2", AVATAR);

    let session = session_with(&[("section", "Section"), ("row", "Row"), ("cell", "Cell"), ("avatar", "Avatar")]);
    let out = render(&dir, session, "Panel_test");

    let suffix = suffix_after(&out, "bf-s=\"Avatar_");
    assert_eq!(
        out,
        format!(
            "<section bf-s=\"Panel_test_s2\" bf-h=\"Panel_test\" bf-m=\"s2\"><td bf-s=\"Panel_test_s2_s0\" bf-h=\"Panel_test_s2\" bf-m=\"s0\"></td><!--bf-scope:Panel_test_s2_s1|h=Panel_test_s2|m=s1--><i></i><!--bf-/scope:Panel_test_s2_s1--><b bf-s=\"Avatar_{suffix}\" bf-r=\"\" bf-p='{{&#34;name&#34;:&#34;Ada&#34;}}'></b></section>"
        )
    );
}
