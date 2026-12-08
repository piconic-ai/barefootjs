//! `bf.island(name, props)` from a host template the app owns (partial
//! adoption): two instances of one component and one of another, each a
//! separate hydration root, rendered into the session's shared collectors
//! so one `bf.scripts()` emits every script once. The component templates
//! mirror what `@barefootjs/rust` emits for `LikeButton({ id, initial })`
//! and `Counter({ start = 5 })`.

use barefootjs::num::JsValue;
use barefootjs::scope_id::{scope_id, ScopePosition, ScopeUnit};
use barefootjs::{backend_minijinja, BfInstance, RenderSession};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!(
            "bf-island-test-{tag}-{}-{}",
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

const LIKE_BUTTON: &str = "{% set _bf_pre0 = bf.register_preload('/client/runtime.js') %}
{% set _bf_reg0 = bf.register_script('/client/LikeButton.js') %}
{% set likes = initial %}
{% set bf = bf.client_root('LikeButton') %}
<button class=\"like\" bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}>{% if liked %}{{ bf.string('♥') }}{% else %}{{ bf.string('♡') }}{% endif %}{{ bf.string(' ') }}{{ bf.string(likes) }}</button>
";
const COUNTER: &str = "{% set _bf_pre0 = bf.register_preload('/client/runtime.js') %}
{% set _bf_reg0 = bf.register_script('/client/Counter.js') %}
{% set count = start %}
{% set bf = bf.client_root('Counter') %}
<button class=\"counter\" bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | safe }} {{ bf.props_attr() | safe }}>{{ bf.string(count) }}</button>
";
const HOST: &str = "{% for e in entries %}<article><h2>{{ e.title }}</h2>{{ bf.island('LikeButton', {'id': e.id, 'initial': e.likes}) }}</article>
{% endfor %}{{ bf.island('Counter') }}
{{ bf.scripts() }}";

fn manifest() -> Arc<JsValue> {
    let json = r#"{
      "LikeButton": {"markedTemplate": "LikeButton.j2", "components": {"LikeButton": {"markedTemplate": "LikeButton.j2",
        "ssrDefaults": {"id": {"propName": "id"}, "initial": {"propName": "initial"}, "liked": {"value": false}}}}},
      "Counter": {"markedTemplate": "Counter.j2", "components": {"Counter": {"markedTemplate": "Counter.j2",
        "ssrDefaults": {"start": {"propName": "start", "value": 5}}}}}
    }"#;
    Arc::new(JsValue::from_json(&serde_json::from_str(json).unwrap()))
}

fn render_host(session: Arc<RenderSession>) -> String {
    let dir = TempDir::new("host");
    dir.write("LikeButton.j2", LIKE_BUTTON);
    dir.write("Counter.j2", COUNTER);
    dir.write("index.j2", HOST);
    let env = backend_minijinja::build_environment(&dir.0);
    let root = BfInstance::root(Arc::clone(&session));
    let entries = r#"{"entries": [{"id": 1, "title": "<First>", "likes": 12}, {"id": 2, "title": "Second", "likes": 3}]}"#;
    let vars = JsValue::from_json(&serde_json::from_str(entries).unwrap());
    backend_minijinja::render_named(&env, "index", root.as_mj_value(), &vars).unwrap()
}

fn scope_ids(html: &str) -> Vec<String> {
    html.split("bf-s=\"").skip(1).map(|s| s.split('"').next().unwrap().to_string()).collect()
}

#[test]
fn instances_get_their_own_scope_props_and_values() {
    let session = RenderSession::new();
    session.set_manifest(manifest());
    let html = render_host(session);

    let scopes = scope_ids(&html);
    assert_eq!(scopes.len(), 3, "{html}");
    let unique: std::collections::BTreeSet<_> = scopes.iter().collect();
    assert_eq!(unique.len(), 3, "every island has its own bf-s: {scopes:?}");
    // Each is a root of its own: the id the contract gives the Nth root of a
    // name (empty call path, occurrence number N, document unit), in render order.
    let root_id = |name: &str, k: u64| {
        let position = ScopePosition::Root { unit: ScopeUnit::Document, path: String::new(), async_ordinals: Vec::new() };
        scope_id(name, &position, k)
    };
    assert_eq!(scopes, vec![root_id("LikeButton", 0), root_id("LikeButton", 1), root_id("Counter", 0)]);

    assert!(html.contains("bf-p='{&#34;id&#34;:1,&#34;initial&#34;:12}'>♡ 12</button>"), "{html}");
    assert!(html.contains("bf-p='{&#34;id&#34;:2,&#34;initial&#34;:3}'>♡ 3</button>"), "{html}");
    assert!(html.contains("<article><h2>&lt;First&gt;</h2><button class=\"like\""), "host markup untouched: {html}");
    assert!(html.contains(" bf-r=\"\" >5</button>"), "omitted prop takes its default: {html}");
}

/// The ids follow from the page, not from chance: another render of it (a new
/// session) gives the same ones.
#[test]
fn a_second_render_of_the_page_gives_the_same_ids() {
    let render = || {
        let session = RenderSession::new();
        session.set_manifest(manifest());
        render_host(session)
    };
    assert_eq!(render(), render());
}

#[test]
fn scripts_are_collected_once() {
    let session = RenderSession::new();
    session.set_manifest(manifest());
    let html = render_host(session);
    assert_eq!(html.matches("<script type=\"module\" src=\"/client/LikeButton.js\"></script>").count(), 1, "{html}");
    assert_eq!(html.matches("<script type=\"module\" src=\"/client/Counter.js\"></script>").count(), 1, "{html}");
    assert_eq!(html.matches("href=\"/client/runtime.js\"").count(), 1, "{html}");
}

#[test]
fn unknown_component_is_an_error() {
    let dir = TempDir::new("unknown");
    dir.write("index.j2", "{{ bf.island('Nope') }}");
    let env = backend_minijinja::build_environment(&dir.0);
    let session = RenderSession::new();
    session.set_manifest(manifest());
    let root = BfInstance::root(session);
    let err = backend_minijinja::render_named(&env, "index", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap_err();
    assert!(format!("{err:#}").contains("island \"Nope\" is not a component in the build manifest"), "{err:#}");
}

#[test]
fn manifest_components_render_as_children() {
    // `Panel.tsx` exports `Panel` and `PanelItem`; the island's own
    // `render_child('panel_item', ...)` resolves without hand-registering.
    let dir = TempDir::new("siblings");
    dir.write("Panel.j2", "{% set bf = bf.client_root('Panel') %}<div bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('panel_item', {'label': 'a'}) }}</div>\n");
    dir.write("PanelItem.j2", "{% set bf = bf.client_root('PanelItem') %}<i bf-s=\"{{ bf.scope_attr() }}\">{{ label }}:{{ 'on' if on else 'off' }}</i>\n");
    dir.write("Wrapper.j2", "{% set bf = bf.client_root('Wrapper') %}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('panel_item', {'label': 'b'}) }}</p>\n");
    dir.write("Shelf.j2", "{% set bf = bf.client_root('Shelf') %}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('chip', {}) }}</p>\n");
    std::fs::create_dir_all(dir.0.join("widgets")).unwrap();
    dir.write("widgets/Chip.j2", "{% set bf = bf.client_root('Chip') %}<b bf-s=\"{{ bf.scope_attr() }}\">c</b>\n");
    dir.write("index.j2", "{{ bf.island('Panel') }}|{{ bf.island('Wrapper') }}|{{ bf.island('Shelf') }}");
    let env = backend_minijinja::build_environment(&dir.0);
    let json = r#"{"Panel": {"markedTemplate": "PanelItem.j2", "components": {
        "PanelItem": {"markedTemplate": "PanelItem.j2", "ssrDefaults": {"on": {"propName": "defaultOn", "value": false}}},
        "Panel": {"markedTemplate": "Panel.j2"}}},
        "Wrapper": {"markedTemplate": "Wrapper.j2", "components": {"Wrapper": {"markedTemplate": "Wrapper.j2"}}},
        "Shelf": {"markedTemplate": "Shelf.j2", "components": {"Shelf": {"markedTemplate": "Shelf.j2"}}},
        "widgets/Chip": {"markedTemplate": "widgets/Chip.j2", "components": {"Chip": {"markedTemplate": "widgets/Chip.j2"}}}}"#;
    let manifest = Arc::new(JsValue::from_json(&serde_json::from_str(json).unwrap()));
    let render = |session: Arc<RenderSession>| {
        let root = BfInstance::root(Arc::clone(&session));
        backend_minijinja::render_named(&env, "index", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap()
    };

    let session = RenderSession::new();
    session.set_manifest(Arc::clone(&manifest));
    let html = render(Arc::clone(&session));
    assert!(html.starts_with("<div bf-s=\"Panel_") && html.contains("<i bf-s=\"PanelItem_"), "{html}");
    let mut parts = html.split('|');
    let (panel, wrapper, shelf) = (parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap());
    // A slotless child built under a subdirectory loads `widgets/Chip` but is
    // scoped by its export name, the prefix the client hydrates by.
    assert!(shelf.starts_with("<p bf-s=\"Shelf_") && shelf.contains("<b bf-s=\"Chip_"), "a subdirectory child: {shelf}");
    assert!(panel.ends_with(">a:off</i></div>"), "{panel}");
    assert!(
        wrapper.starts_with("<p bf-s=\"Wrapper_") && wrapper.ends_with(">b:off</i></p>"),
        "a child imported from another source file: {wrapper}"
    );

    let kept = RenderSession::new();
    kept.set_manifest(Arc::clone(&manifest));
    kept.register_child_renderer(
        "panel_item".to_string(),
        barefootjs::ChildRendererSpec {
            component_name: "Kept".to_string(),
            template: "Kept".to_string(),
            ssr_defaults: JsValue::Object(BTreeMap::new()),
            rest_props_name: None,
            param_names: Vec::new(),
        },
    );
    dir.write("Kept.j2", "kept\n");
    let html = render(kept);
    assert!(html.split('|').next().unwrap().ends_with(">kept</div>"), "a renderer the session holds is kept: {html}");
}

/// An island starts unlinked: a server component names a host only below a
/// `"use client"` component (#4100). A server-only tree rendered through an
/// island writes no `bf-h` / `bf-m`, as a direct render of it writes none.
#[test]
fn a_server_only_tree_in_an_island_names_no_host() {
    let dir = TempDir::new("server-only");
    dir.write(
        "Page.j2",
        "{% set bf = bf.server_root('Page') %}<main bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}>{{ bf.render_from_server('row', {'_bf_slot': 's0'}) | safe }}</main>\n",
    );
    dir.write("Row.j2", "{% set bf = bf.server_root('Row') %}<p bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | safe }}>r</p>\n");
    dir.write("index.j2", "{{ bf.island('Page') }}");
    let env = backend_minijinja::build_environment(&dir.0);
    let json = r#"{"Page": {"markedTemplate": "Page.j2", "components": {
        "Page": {"markedTemplate": "Page.j2"}, "Row": {"markedTemplate": "Row.j2"}}}}"#;
    let session = RenderSession::new();
    session.set_manifest(Arc::new(JsValue::from_json(&serde_json::from_str(json).unwrap())));
    let root = BfInstance::root(Arc::clone(&session));

    let html =
        backend_minijinja::render_named(&env, "index", root.as_mj_value(), &JsValue::Object(BTreeMap::new())).unwrap();

    assert!(html.starts_with("<main bf-s=\"Page_"), "{html}");
    assert!(html.contains("_s0\" >r</p>"), "{html}");
    assert!(!html.contains("bf-h") && !html.contains("bf-m"), "{html}");
}
