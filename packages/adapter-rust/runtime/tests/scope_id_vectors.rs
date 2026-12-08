//! Scope-id vector conformance (spec/scope-ids.md, "Reference and vectors"):
//! every case of `packages/adapter-tests/vectors/scope-ids.json` runs against
//! `barefootjs::scope_id`, the Rust port of `packages/shared/src/scope-id.ts`.
//! The file is generated from that reference; there are no divergences, so a
//! failing case is a bug here. Cases are reported by their `note`. Skipped
//! outside a monorepo checkout (the file lives in `packages/adapter-tests`).

use barefootjs::num::JsValue;
use barefootjs::scope_id::{
    async_tag, fnv1a32, mint_scope_id, row_key_text, row_path, scope_id, scope_id_input, unit_tag, ScopePosition, ScopeUnit,
};
use serde_json::Value as JsonValue;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

fn vectors() -> Option<JsonValue> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../adapter-tests/vectors/scope-ids.json");
    if !path.exists() {
        eprintln!("scope-id vectors not available outside the monorepo checkout");
        return None;
    }
    Some(serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap())
}

fn text<'a>(v: &'a JsonValue, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_else(|| panic!("{key} is a string in {v}"))
}

fn unit_of(unit: &JsonValue) -> ScopeUnit {
    match text(unit, "kind") {
        "document" => ScopeUnit::Document,
        "region" => ScopeUnit::Region(text(unit, "id").to_string()),
        "permanent" => ScopeUnit::Permanent(text(unit, "key").to_string()),
        "fragment" => ScopeUnit::Fragment(text(unit, "namespace").to_string()),
        other => panic!("unknown unit kind {other}"),
    }
}

fn keys_of(list: &JsonValue) -> Vec<JsValue> {
    list.as_array().map(|a| a.iter().map(JsValue::from_json).collect()).unwrap_or_default()
}

fn ordinals_of(pos: &JsonValue) -> Vec<u64> {
    pos["async"].as_array().map(|a| a.iter().map(|n| n.as_u64().unwrap()).collect()).unwrap_or_default()
}

/// A vector position, rebuilt through THIS port's `row_path`: the row path is
/// what `rowKeys` / `pathOrdinals` encode to, so a wrong byte length shows up
/// as a different `row` / `path` before it shows up as a different id.
fn position_of(pos: &JsonValue) -> ScopePosition {
    let unit = unit_of(&pos["unit"]);
    let async_ordinals = ordinals_of(pos);
    if text(pos, "kind") == "child" {
        let row = row_path("", &keys_of(&pos["rowKeys"])).unwrap();
        ScopePosition::Child { unit, parent: text(pos, "parent").to_string(), row, async_ordinals }
    } else {
        let path = row_path("", &keys_of(&pos["pathOrdinals"])).unwrap();
        ScopePosition::Root { unit, path, async_ordinals }
    }
}

#[test]
fn hash_vectors() {
    let Some(v) = vectors() else { return };
    let failures: Vec<&str> = v["hash"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| u64::from(fnv1a32(text(c, "text"))) != c["expect"].as_u64().unwrap())
        .map(|c| text(c, "note"))
        .collect();
    assert!(failures.is_empty(), "fnv1a32 differs from the reference: {failures:?}");
}

#[test]
fn id_vectors() {
    let Some(v) = vectors() else { return };
    let mut problems = Vec::new();
    for c in v["ids"].as_array().unwrap() {
        let note = text(c, "note");
        let pos = &c["position"];
        let position = position_of(pos);
        let (key, got) = match &position {
            ScopePosition::Child { row, .. } => ("row", row),
            ScopePosition::Root { path, .. } => ("path", path),
        };
        if got != text(pos, key) {
            problems.push(format!("{note}: {key} {got:?}, want {:?}", text(pos, key)));
        }
        let tag = unit_tag(position.unit()) + &async_tag(&ordinals_of(pos));
        if tag != text(pos, "tag") {
            problems.push(format!("{note}: tag {tag:?}, want {:?}", text(pos, "tag")));
        }
        let k = c["k"].as_u64().unwrap();
        let input = scope_id_input(text(c, "name"), &position, k);
        if input != text(c, "input") {
            problems.push(format!("{note}: input {input:?}, want {:?}", text(c, "input")));
        }
        let id = scope_id(text(c, "name"), &position, k);
        if id != text(c, "expect") {
            problems.push(format!("{note}: id {id}, want {}", text(c, "expect")));
        }
    }
    assert!(problems.is_empty(), "{problems:#?}");
}

/// One used-set per async domain; the cases mint in order and the list is compared.
#[test]
fn mint_and_domain_vectors() {
    let Some(v) = vectors() else { return };
    let mut problems = Vec::new();
    let cases = v["mint"].as_array().unwrap().iter().chain(v["domains"].as_array().unwrap());
    for c in cases {
        let mut used: HashMap<Vec<u64>, HashSet<String>> = HashMap::new();
        let got: Vec<String> = c["mints"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| {
                let position = position_of(&m["position"]);
                let domain = ordinals_of(&m["position"]);
                mint_scope_id(used.entry(domain).or_default(), text(m, "name"), &position)
            })
            .collect();
        let want: Vec<&str> = c["expect"].as_array().unwrap().iter().map(|e| e.as_str().unwrap()).collect();
        if got != want {
            problems.push(format!("{}: {got:?}, want {want:?}", text(c, "note")));
        }
    }
    assert!(problems.is_empty(), "{problems:#?}");
}

#[test]
fn the_same_key_as_a_string_and_an_integer() {
    assert_eq!(row_path("", &[JsValue::Number(10.0)]).unwrap(), row_path("", &[JsValue::String("10".into())]).unwrap());
}

#[test]
fn a_non_finite_key_is_refused() {
    assert!(row_key_text(&JsValue::Number(f64::NAN)).is_err());
    assert!(row_key_text(&JsValue::Number(f64::INFINITY)).is_err());
    assert!(row_path("", &[JsValue::Number(f64::NEG_INFINITY)]).is_err());
}

#[test]
fn the_length_is_in_utf8_bytes_not_characters() {
    assert_eq!(row_path("", &[JsValue::String("日".into())]).unwrap(), "3:日");
}

#[test]
fn appending_a_key_equals_encoding_the_whole_list() {
    let a = JsValue::String("a".into());
    let three = JsValue::Number(3.0);
    let whole = row_path("", &[a.clone(), three.clone()]).unwrap();
    assert_eq!(row_path(&row_path("", &[a]).unwrap(), &[three]).unwrap(), whole);
}

#[test]
fn a_nul_in_a_key_cannot_make_two_paths_read_the_same() {
    let joined = row_path("", &[JsValue::String("a\0b".into())]).unwrap();
    let split = row_path("", &[JsValue::String("a".into()), JsValue::String("b".into())]).unwrap();
    assert_ne!(joined, split);
}
