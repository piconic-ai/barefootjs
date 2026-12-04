//! Production manifest-driven child-component registration -- Rust port of
//! `packages/adapter-jinja/python/barefootjs/runtime.py`'s
//! `register_components_from_manifest` / `_derive_stash_from_defaults`, the
//! path a production host (the `integrations/axum` example) uses to
//! register every compiled component from the `bf build` manifest
//! (`manifest.json`) in one call instead of hand-wiring
//! `register_child_renderer` per route the way `integrations/flask/app.py`
//! does.
//!
//! ## Divergence from the Python port
//!
//! Python's `register_components_from_manifest` (`runtime.py` lines
//! 621-706) only registers manifest entries shaped `ui/<name>/index`
//! (`_MANIFEST_ENTRY_RE`) -- a component-library registry convention for
//! the separate `/ui` design-system package. This port additionally
//! accepts FLAT entries (`"PostListItem"`, `"ToggleItem"`, ...), which is
//! what EVERY entry in a `bf build` manifest looks like for a plain
//! `components: [...]` config with no `ui/` subfolder (verified against a
//! real build of `integrations/flask`: `dist/templates/manifest.json` has
//! no `ui/`-prefixed keys at all -- see `packages/cli/src/lib/build.ts`'s
//! `effectiveNamesFor`). `integrations/axum`'s own manifest is entirely
//! flat (`components: ['../shared/components', '../shared/blog']`, same
//! layout as flask/gin), so a literal `ui/`-only port would register
//! nothing there -- this extension is what makes the function "the
//! production path to register every compiled component" the axum
//! integration needs. `ui/<name>/index` entries are still recognised
//! exactly like the Python port, so a `ui/` component-library registry
//! works unchanged if one is ever compiled into an integration's manifest.
//!
//! Unlike Python (which builds a bespoke renderer closure per manifest
//! entry, re-deriving scope-id chaining / rest-bag routing / ssrDefaults
//! merge inline in `make_renderer` every time), this port only needs to
//! REGISTER a [`ChildRendererSpec`] per entry: [`crate::runtime::BfInstance::
//! render_child`] already implements that whole contract generically for
//! every registered child (scope-id chaining, `_bf_slot`/`key` popping,
//! rest-bag routing, `derive_stash_from_defaults`-then-caller-props merge --
//! see its docstring), because it was built to serve `bf-render`'s
//! payload-driven children the same way. Registering a manifest entry is
//! therefore just: derive the registry key + template name from
//! `markedTemplate`, keep `ssrDefaults` RAW (the FULL `{value, propName?,
//! isRestProps?}` shape, with any STATIC `signal_init` override applied as
//! a bare replacement value), and derive `rest_props_name`/`param_names`
//! from which `ssrDefaults` entries carry `isRestProps`/`propName`.
//!
//! `ssrDefaults` is stored RAW, not flattened, and resolved PER-CALL inside
//! `render_child` against the caller's ACTUAL props (#2524). An earlier
//! version of this function flattened via [`derive_stash_from_defaults`]
//! called with an EMPTY props document AT REGISTRATION TIME -- on the
//! (false) assumption that every `propName` equals its own entry's key, so
//! resolving early against no props and resolving later against the real
//! caller props would agree. That assumption breaks for an ALIASED
//! destructured prop (`{ n: count }`, see `packages/jsx/src/ssr-defaults.ts`'s
//! `extractSsrDefaults`): the entry's own key is the LOCAL binding
//! (`count`), but `propName` is the CALLER-facing name (`n`) -- resolving
//! against an empty props document can only ever produce the static
//! fallback, silently discarding whatever the caller actually passed as
//! `n`. `param_names` has the matching fix: it carries the CALLER-facing
//! `propName`, not the entry's own (local) key, since `render_child`'s
//! rest-bag "keep" set compares against child props keyed by whatever the
//! calling template passed.

use crate::num::JsValue;
use crate::runtime::{ChildRendererSpec, RenderSession};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

/// Convert a PascalCase component name to the snake_case template/registry
/// name every compiled template's `bf.render_child('<snake>', ...)` call
/// site uses. Port of the TS emitter's naming transform (byte-identical
/// logic to `packages/adapter-rust/src/adapter/minijinja-adapter.ts`'s
/// `toTemplateName` and `packages/adapter-rust/src/test-render.ts`'s
/// `toSnakeCase`; verified against a real build's `render_child('toggle_
/// item', ...)` / `render_child('post_list_item', ...)` call sites) --
/// kept in lock-step with those two.
pub fn to_template_name(component_name: &str) -> String {
    let mut out = String::with_capacity(component_name.len() + 4);
    for (i, c) in component_name.chars().enumerate() {
        if c.is_ascii_uppercase() {
            if i > 0 {
                out.push('_');
            }
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out
}

/// Derive template-stash key/value pairs from a manifest entry's
/// `ssrDefaults` section (port of `runtime.py`'s
/// `_derive_stash_from_defaults`). Each entry is either a bare JSON value
/// (used as-is) or an object shaped `{value, propName?, isRestProps?}`:
///
///   * `isRestProps: true` -- prefer `props[<this entry's own key>]` (the
///     rest-props bag the caller may have already assembled), else the
///     static `value` fallback (normally `{}`).
///   * `propName` set -- prefer `props[propName]` when present AND not
///     `undefined` (a present `null` is JS `null` and keeps it: a
///     destructure default applies to an absent or `undefined` prop only,
///     spec/js-undefined-value.md "Decisions" (6)), else the static
///     fallback: the entry's `value` (the manifest writes one only for a
///     prop with a default), or `undefined` when it has none. For an
///     UN-aliased prop `propName` equals the entry's own key; for an
///     ALIASED destructured prop (`{ n: count }`, see
///     `packages/jsx/src/ssr-defaults.ts`'s `extractSsrDefaults`) the
///     entry's key is the LOCAL binding (`count`) but `propName` is the
///     CALLER-facing name (`n`) -- callers MUST pass the real caller props
///     (not an empty document) for this branch to do anything useful (see
///     `render_child`, which calls this per-call against the actual caller
///     props; this module's own registration path keeps `ssrDefaults` RAW
///     and defers to that per-call resolution rather than resolving early
///     against an empty `props` document -- #2524).
///   * neither set -- the static `value` (a signal/memo's default,
///     internal to the component, never sourced from `props`).
pub fn derive_stash_from_defaults(defaults: &JsValue, props: &JsValue) -> JsValue {
    let defaults_map = match defaults.as_object() {
        Some(m) => m,
        None => return JsValue::Object(BTreeMap::new()),
    };
    let props_map = props.as_object();
    let mut extra = BTreeMap::new();
    for (name, d) in defaults_map {
        let dm = match d.as_object() {
            Some(m) => m,
            None => {
                extra.insert(name.clone(), decode_undefined(d.clone()));
                continue;
            }
        };
        let fallback = || static_fallback(dm);
        if matches!(dm.get("isRestProps"), Some(JsValue::Bool(true))) {
            let v = props_map.and_then(|p| p.get(name)).cloned().unwrap_or_else(fallback);
            extra.insert(name.clone(), v);
            continue;
        }
        let prop_name = dm.get("propName").and_then(|v| v.as_str());
        let from_props = prop_name.and_then(|pn| props_map.and_then(|p| p.get(pn)));
        let v = match from_props {
            // A present prop keeps its value; host nil is JS `null`.
            Some(pv) if !pv.is_undefined() => pv.clone(),
            _ => fallback(),
        };
        extra.insert(name.clone(), v);
    }
    JsValue::Object(extra)
}

/// An `ssrDefaults` entry's seed when the caller's prop is absent or
/// `undefined`: its `value` (the prop's default), or `undefined` when the
/// prop has none (the manifest writes no `value` then). A signal / memo
/// entry always carries its `value`. Shared with
/// `runtime::BfInstance::render_child`'s `MjValue`-domain twin.
pub(crate) fn static_fallback(entry: &BTreeMap<String, JsValue>) -> JsValue {
    entry.get("value").cloned().map(decode_undefined).unwrap_or(JsValue::Undefined)
}

/// Whether a decoded JSON value is the `{"$undef": true}` sentinel, the
/// manifest's (and the golden vectors') spelling of JS `undefined`
/// (spec/js-undefined-value.md, "JSON encoding for vectors").
pub fn is_undefined_sentinel(v: &JsValue) -> bool {
    matches!(v, JsValue::Object(o) if o.len() == 1 && matches!(o.get("$undef"), Some(JsValue::Bool(true))))
}

/// `v` with every `{"$undef": true}` sentinel, at any depth, replaced by
/// [`JsValue::Undefined`]; inside an object it is a present key holding
/// `undefined`. Every other object key that begins with `$$` loses one
/// leading `$`: the manifest encoder escapes a seed's own `$`-prefixed keys
/// that way, so data shaped like the sentinel stays data.
pub fn decode_undefined(v: JsValue) -> JsValue {
    if is_undefined_sentinel(&v) {
        return JsValue::Undefined;
    }
    match v {
        JsValue::Array(a) => JsValue::Array(a.into_iter().map(decode_undefined).collect()),
        JsValue::Object(o) => JsValue::Object(o.into_iter().map(|(k, x)| (unescape_key(k), decode_undefined(x))).collect()),
        other => other,
    }
}

fn unescape_key(k: String) -> String {
    if k.starts_with("$$") { k[1..].to_string() } else { k }
}

/// Strip the manifest's `markedTemplate` value (e.g. `"templates/PostList
/// Item.j2"`) down to the bare template base name (`"PostListItem"`) --
/// mirrors `runtime.py`'s `_STRIPPED_TEMPLATE_SUFFIXES` handling, extended
/// with `.j2` (this adapter's own extension; the Python list only needed
/// `.html.ep` / `.tx` / `.jinja` for its own sibling adapters).
pub(crate) fn strip_manifest_template_path(marked: &str) -> String {
    let stripped = marked.strip_prefix("templates/").unwrap_or(marked);
    for suffix in [".j2", ".jinja", ".html.ep", ".tx"] {
        if let Some(s) = stripped.strip_suffix(suffix) {
            return s.to_string();
        }
    }
    stripped.to_string()
}

/// The manifest row for component `name`: the per-component row of a source
/// file named after it (`Counter` -> `Counter.components.Counter`), the
/// file's own row when it has no `components` map, or else the per-component
/// row of whichever source file exports it (`ToggleItem` inside
/// `Toggle.tsx`). `None` when no source file exports `name`.
pub fn island_entry<'a>(manifest: &'a JsValue, name: &str) -> Option<&'a BTreeMap<String, JsValue>> {
    let rows = manifest.as_object()?;
    if let Some(entry) = rows.get(name).and_then(|e| e.as_object()) {
        let own = entry.get("components").and_then(|c| c.as_object()).and_then(|c| c.get(name)).and_then(|e| e.as_object());
        return Some(own.unwrap_or(entry));
    }
    // `BTreeMap` iterates in key order, so the first exporter is stable.
    rows.values()
        .filter_map(|row| row.as_object()?.get("components")?.as_object()?.get(name)?.as_object())
        .next()
}

/// `ui/<name>/index` -> `<name>` (Python's `_MANIFEST_ENTRY_RE`); any other
/// manifest key with no `/` is used verbatim as the PascalCase component
/// name (this crate's flat-manifest extension -- see the module
/// docstring). A key with a `/` that isn't `ui/<name>/index`-shaped is an
/// unrecognised nested path shape and is skipped rather than guessed at.
fn component_name_for_entry(entry_name: &str) -> Option<String> {
    if let Some(rest) = entry_name.strip_prefix("ui/") {
        return rest.strip_suffix("/index").map(str::to_string);
    }
    if entry_name.contains('/') {
        return None;
    }
    Some(entry_name.to_string())
}

/// The `components` row an entry registers: the one named after the entry,
/// else the one whose template is the entry's own `markedTemplate` (a
/// `ui/<name>/index` entry is named after its directory). `None` for a build
/// without a `components` map.
fn own_component_row<'a>(
    entry: &'a BTreeMap<String, JsValue>,
    component_name: &str,
) -> Option<(String, &'a BTreeMap<String, JsValue>)> {
    let components = entry.get("components")?.as_object()?;
    if let Some(row) = components.get(component_name).and_then(|r| r.as_object()) {
        return Some((component_name.to_string(), row));
    }
    let marked = entry.get("markedTemplate")?.as_str()?;
    components.iter().find_map(|(name, row)| {
        let row = row.as_object()?;
        (row.get("markedTemplate")?.as_str()? == marked).then(|| (name.clone(), row))
    })
}

/// Walk a `bf build` manifest (`manifest.json`, decoded to [`JsValue`] via
/// [`JsValue::from_json`]) and register one [`ChildRendererSpec`] per
/// component entry into `session`, so every compiled component (anything a
/// template reaches via `bf.render_child(...)`) is reachable in a single
/// call -- the production registration path `integrations/axum`'s route
/// handlers use (see the module docstring's divergence note for why this
/// needn't re-derive `render_child`'s per-call logic the way Python's
/// closures do).
///
/// `signal_init` is an opt-in STATIC override keyed by the REGISTRY key
/// (the same snake_case name `render_child` looks up, e.g.
/// `"post_list_item"`): entries here are merged OVER the manifest-derived
/// defaults at registration time. This is the Rust-appropriate shape of
/// Python's per-call `signal_init` callback (`props -> dict`): since
/// `render_child` already applies the CALLER's per-call props on top of
/// whatever is registered here (see its docstring), a static override map
/// covers every case a registered CHILD needs. A derivation that genuinely
/// depends on the current REQUEST (not the immediate caller's props --
/// e.g. the blog's `PostList` reading `?sort=`/`?tag=` from the URL query)
/// is a ROOT-level render, not a registered child, and is handled by
/// calling [`derive_stash_from_defaults`] directly with the real
/// request-derived props instead (see `integrations/axum/src/blog.rs`).
pub fn register_components_from_manifest(
    session: &Arc<RenderSession>,
    manifest: &JsValue,
    signal_init: &HashMap<String, JsValue>,
) {
    let entries = match manifest.as_object() {
        Some(m) => m,
        None => return,
    };
    // A key registered before this call keeps its renderer, in both passes:
    // the first `island` call runs this registration on a host that may
    // already hold one, or that already ran it.
    let held: std::collections::HashSet<String> =
        session.child_renderers.lock().unwrap().keys().cloned().collect();
    let mut exports: Vec<(&String, &BTreeMap<String, JsValue>)> = Vec::new();
    for (entry_name, entry) in entries {
        if entry_name == "__barefoot__" {
            continue;
        }
        let component_name = match component_name_for_entry(entry_name) {
            Some(n) => n,
            None => continue,
        };
        let entry_obj = match entry.as_object() {
            Some(m) => m,
            None => continue,
        };
        // A `templatesPerComponent` build lists each export under
        // `components` with its own template and ssrDefaults; the top-level
        // fields belong to the file's FIRST export, which need not be the
        // one the entry is named after (`Toggle.tsx` lists `ToggleItem`
        // first). Prefer the row named after the entry.
        // A `ui/<name>/index` entry is named after its directory (`button`),
        // so its row is the one whose template is the entry's own
        // (`Button`). That row's key is the export name a slotless child is
        // scoped by, the prefix the client hydrates by.
        let (export_name, entry_obj) = match own_component_row(entry_obj, &component_name) {
            Some((name, row)) => (Some(name), row),
            None => (None, entry_obj),
        };
        let marked = entry_obj.get("markedTemplate").and_then(|v| v.as_str()).unwrap_or("");
        if marked.is_empty() {
            continue;
        }
        let template_name = strip_manifest_template_path(marked);
        let scope_name = export_name.unwrap_or_else(|| template_name.clone());
        let registry_key = to_template_name(&component_name);

        if !held.contains(&registry_key) {
            register_manifest_row(session, registry_key, template_name, scope_name, entry_obj, signal_init);
        }

        if !entry_name.starts_with("ui/") {
            continue;
        }
        if let Some(components) = entry.as_object().and_then(|e| e.get("components")).and_then(|c| c.as_object()) {
            exports.extend(components.iter().filter_map(|(name, row)| row.as_object().map(|row| (name, row))));
        }
    }

    // Each export of a `ui/<name>/index` module under the snake_case key the
    // compiled templates call (`bf.render_child('toggle_group', ...)` for
    // `ui/toggle-group/index`), with its own template, defaults and scope
    // name. Registered after every directory key and winning over them, as
    // the Perl runtime does: for `ui/toast/index` the key `toast` is Toast's
    // own row, not the module's first template, and an export `Header` of
    // `ui/cards/index` is not shadowed by `ui/header/index`.
    exports.sort_by(|a, b| a.0.cmp(b.0));
    for (name, row) in exports {
        let marked = row.get("markedTemplate").and_then(|v| v.as_str()).unwrap_or("");
        let key = to_template_name(name);
        if marked.is_empty() || held.contains(&key) {
            continue;
        }
        register_manifest_row(session, key, strip_manifest_template_path(marked), name.clone(), row, signal_init);
    }
}

/// Registers one manifest row (`markedTemplate` + `ssrDefaults`) as the child
/// renderer `render_child` finds under `registry_key`, its instances scoped
/// as `scope_name`.
fn register_manifest_row(
    session: &Arc<RenderSession>,
    registry_key: String,
    template_name: String,
    scope_name: String,
    row: &BTreeMap<String, JsValue>,
    signal_init: &HashMap<String, JsValue>,
) {
    let ssr_defaults = row.get("ssrDefaults").cloned().unwrap_or_else(|| JsValue::Object(BTreeMap::new()));

    // Apply any STATIC `signal_init` overrides by REPLACING the
    // overridden key's entry with the bare override value --
    // `resolve_child_vars`'s non-object-entry branch (`runtime.rs`) uses
    // a bare value as-is, unconditionally (ignoring caller props), so an
    // overridden key now WINS over a same-named caller prop. This is a
    // DELIBERATE FLIP from the prior contract, not a preservation of it:
    // previously this function flattened `ssr_defaults` against an EMPTY
    // props document at registration time and `render_child` applied the
    // caller's props LAST (`vars = defaults; vars.extend(props)`), so a
    // caller prop always beat a `signal_init` override. Now
    // `render_child` applies the RESOLVED extras last (`vars = props;
    // vars.extend(extra)`), so an override -- and any `propName` that
    // resolves against the real caller props -- wins instead. This
    // matches the Python/PHP/Perl ports, where `signal_init_fn`'s
    // returned `extra` (or the propName-resolved `_derive_stash_from_
    // defaults` output) is merged LAST over `props`
    // (`{**props, **extra}` / `props.merge(extra)`) rather than first.
    // Resolution against the REAL caller props now happens PER-CALL,
    // inside `render_child`, against these RAW (un-flattened) defaults
    // -- registering with an EMPTY props document at THIS point (the
    // pre-#2524-fix shape) is exactly the production bug: it flattened
    // via `derive_stash_from_defaults` before any caller was known,
    // discarding `propName` so an aliased destructured prop's
    // CALLER-facing key could never later resolve.
    let mut defaults_map = match &ssr_defaults {
        JsValue::Object(m) => m.clone(),
        _ => BTreeMap::new(),
    };
    if let Some(overrides) = signal_init.get(&registry_key) {
        if let Some(over) = overrides.as_object() {
            for (k, v) in over {
                defaults_map.insert(k.clone(), v.clone());
            }
        }
    }
    let defaults = JsValue::Object(defaults_map);

    let (rest_props_name, param_names) = rest_and_param_names(&ssr_defaults);

    session.register_child_renderer(
        registry_key,
        ChildRendererSpec {
            component_name: scope_name,
            template: template_name,
            ssr_defaults: defaults,
            rest_props_name,
            param_names,
        },
    );
}

/// The rest-bag name and the CALLER-facing declared param names (`propName`,
/// not the entry's own local key) of a manifest `ssrDefaults` map --
/// `render_child`'s rest-bag "keep" set compares against child props keyed by
/// whatever the calling template passed, not the child's local binding
/// (#2524).
fn rest_and_param_names(ssr_defaults: &JsValue) -> (Option<String>, Vec<String>) {
    let Some(m) = ssr_defaults.as_object() else {
        return (None, Vec::new());
    };
    let mut rest = None;
    let mut params = Vec::new();
    for (name, d) in m {
        let Some(dm) = d.as_object() else { continue };
        if matches!(dm.get("isRestProps"), Some(JsValue::Bool(true))) {
            rest = Some(name.clone());
        } else if let Some(prop_name) = dm.get("propName").and_then(|v| v.as_str()) {
            params.push(prop_name.to_string());
        }
    }
    (rest, params)
}

/// Register every component the build manifest lists, under the snake_case
/// key the compiled templates call, so an island's `render_child` calls
/// resolve: a component imported from another source file
/// (`Parent.tsx` -> `Child.tsx`) as well as one exported from the island's
/// own file (`ToggleItem` in `Toggle.tsx`). [`register_components_from_manifest`]
/// registers one row per source file; this adds each export's own
/// `components` row (template and ssrDefaults). A renderer the session
/// already holds under a key is kept.
pub(crate) fn register_manifest_components(session: &Arc<RenderSession>, manifest: &JsValue) {
    let Some(entries) = manifest.as_object() else {
        return;
    };
    for (entry_name, entry) in entries {
        if entry_name == "__barefoot__" {
            continue;
        }
        let Some(components) = entry.as_object().and_then(|e| e.get("components")).and_then(|c| c.as_object()) else {
            continue;
        };
        for (component, row) in components {
            let Some(row) = row.as_object() else { continue };
            let marked = row.get("markedTemplate").and_then(|v| v.as_str()).unwrap_or("");
            if marked.is_empty() {
                continue;
            }
            let registry_key = to_template_name(component);
            if session.child_renderers.lock().unwrap().contains_key(&registry_key) {
                continue;
            }
            let template_name = strip_manifest_template_path(marked);
            let ssr_defaults = row.get("ssrDefaults").cloned().unwrap_or_else(|| JsValue::Object(BTreeMap::new()));
            let (rest_props_name, param_names) = rest_and_param_names(&ssr_defaults);
            session.register_child_renderer(
                registry_key,
                ChildRendererSpec {
                    // The scope prefix of a child without a slot id: the
                    // client hydrates such a root by it, so it is the export
                    // name, not the template path (`widgets/Child`).
                    component_name: component.clone(),
                    template: template_name,
                    ssr_defaults,
                    rest_props_name,
                    param_names,
                },
            );
        }
    }
}

/// Read and decode a `bf build` manifest.json from disk into the working
/// [`JsValue`] domain -- the one bit of I/O plumbing every production host
/// needs before it can call [`register_components_from_manifest`], kept
/// here so `integrations/axum` doesn't hand-roll the same three lines
/// (`fs::read_to_string` + `serde_json::from_str` + `JsValue::from_json`).
pub fn load_manifest(path: &std::path::Path) -> std::io::Result<JsValue> {
    let text = std::fs::read_to_string(path)?;
    let parsed: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    Ok(JsValue::from_json(&parsed))
}
