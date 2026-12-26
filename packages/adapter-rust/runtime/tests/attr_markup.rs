//! Markup bound into an attribute (`bf.attr_value`): every case of
//! `packages/adapter-tests/vectors/attr-markup.json`, shared with the other
//! template runtimes. Skipped outside a monorepo checkout.

use barefootjs::runtime::escape_markup_attr;
use serde_json::Value as JsonValue;
use std::path::PathBuf;

#[test]
fn markup_is_escaped_for_an_attribute() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../adapter-tests/vectors/attr-markup.json");
    if !path.exists() {
        eprintln!("attr-markup vectors not available outside the monorepo checkout");
        return;
    }
    let doc: JsonValue = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    for case in doc["cases"].as_array().unwrap() {
        let html = case["html"].as_str().unwrap();
        assert_eq!(escape_markup_attr(html), case["expect"].as_str().unwrap(), "{}", case["note"]);
    }
}
