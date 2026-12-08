//! Deterministic, position-only scope ids (spec/scope-ids.md).
//!
//! Rust port of `packages/shared/src/scope-id.ts`, held to
//! `packages/adapter-tests/vectors/scope-ids.json` by
//! `tests/scope_id_vectors.rs`. A server render names every component
//! instance with a `bf-s` id: `Name_` + 6 base36 characters + a unit tag (+ an
//! async tag).
//!
//! - The UNIT is what the router swaps or keeps as a whole: the document (the
//!   shell), the children of one `<Region>`, one permanent node, one fragment
//!   response. Its tag is spelled from the name the author wrote by an
//!   injective escape, so ids of two units never share a text.
//! - The 6 characters hash the instance's POSITION in its unit, never its
//!   props. A component a compiled parent renders ([`ScopePosition::Child`])
//!   is placed by the parent's slot scope and its row path; a component
//!   nothing compiled placed ([`ScopePosition::Root`]) is placed by its call
//!   path.
//! - Within one async domain a per-render set of the id bases already used
//!   settles the rest (duplicate loop keys, a hash collision): the occurrence
//!   number `k` advances until the base is free. This runtime has no async
//!   domains, so a render holds one set (`RenderSession`); `async_ordinals`
//!   exist so the vectors, which cover them, run unchanged.

use crate::num::JsValue;
use crate::runtime::js_string;
use std::collections::HashSet;

/// Length of the base36 part after `Name_`. Existing selectors expect 6.
pub const SCOPE_ID_SUFFIX_LENGTH: usize = 6;

/// 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it.
const SUFFIX_SPACE: u64 = 2_176_782_336;

const BASE36: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";

/// What the router swaps or keeps as a whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScopeUnit {
    /// Everything outside the other units (the shell).
    Document,
    /// The children of one `<Region id>`.
    Region(String),
    /// One `data-bf-permanent` node, the element included.
    Permanent(String),
    /// One response rendered to be inserted into another document.
    Fragment(String),
}

/// Where an instance is rendered: its unit and either the slot scope of the
/// compiled parent that rendered it plus its row path (`Child`), or the call
/// path from the unit's start (`Root`). Each carries the ordinals of the
/// async boundaries around it, outermost first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScopePosition {
    Child { unit: ScopeUnit, parent: String, row: String, async_ordinals: Vec<u64> },
    Root { unit: ScopeUnit, path: String, async_ordinals: Vec<u64> },
}

impl ScopePosition {
    pub fn unit(&self) -> &ScopeUnit {
        match self {
            ScopePosition::Child { unit, .. } | ScopePosition::Root { unit, .. } => unit,
        }
    }

    fn async_ordinals(&self) -> &[u64] {
        match self {
            ScopePosition::Child { async_ordinals, .. } | ScopePosition::Root { async_ordinals, .. } => async_ordinals,
        }
    }
}

/// FNV-1a, 32 bits, over the UTF-8 bytes of `text`.
pub fn fnv1a32(text: &str) -> u32 {
    let mut hash: u32 = 0x811C_9DC5;
    for byte in text.bytes() {
        hash = (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193);
    }
    hash
}

/// `n` in lowercase base36.
pub fn to_base36(mut n: u64) -> String {
    if n == 0 {
        return "0".to_string();
    }
    let mut digits = Vec::new();
    while n > 0 {
        digits.push(BASE36[(n % 36) as usize]);
        n /= 36;
    }
    digits.reverse();
    String::from_utf8(digits).expect("base36 digits are ASCII")
}

/// Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it is,
/// every other UTF-8 byte as `-` and two lowercase hex digits.
pub fn escape_unit_name(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("-{byte:02x}"));
        }
    }
    out
}

/// The tag a unit appends to every id minted in it.
pub fn unit_tag(unit: &ScopeUnit) -> String {
    match unit {
        ScopeUnit::Document => String::new(),
        ScopeUnit::Region(id) => format!(".{}", escape_unit_name(id)),
        ScopeUnit::Permanent(key) => format!("~{}", escape_unit_name(key)),
        ScopeUnit::Fragment(namespace) => format!("^{}", escape_unit_name(namespace)),
    }
}

/// `:` and the boundary's ordinal in base36 for each async boundary around an
/// instance, outermost first. Empty outside async boundaries.
pub fn async_tag(ordinals: &[u64]) -> String {
    ordinals.iter().map(|n| format!(":{}", to_base36(*n))).collect()
}

/// The text a row key contributes: a string as it is, an integer in decimal
/// (`'10'` and `10` are one key), any other value as JS `String()` does
/// (`null` is `"null"`, `undefined` is `"undefined"`, as the reference writes
/// them; the display helper `js_string` would make both empty).
/// Ids built from such keys are deterministic here but not guaranteed equal
/// across adapters. A non-finite number is refused.
pub fn row_key_text(key: &JsValue) -> Result<String, String> {
    if let JsValue::Number(n) = key {
        if !n.is_finite() {
            return Err(format!("[barefootjs] a scope row key must be finite, got {}", js_string(key)));
        }
    }
    Ok(crate::evaluator::to_string(key))
}

/// Append one key to an encoded row path: `<utf8 bytes>:<text>`, so no key
/// text, NUL included, can make two different paths read the same, and
/// appending to a received path equals encoding the whole key list at once.
pub fn row_path_push(path: &mut String, key_text: &str) {
    path.push_str(&key_text.len().to_string());
    path.push(':');
    path.push_str(key_text);
}

/// An encoded row path of `keys` appended to `prefix`.
pub fn row_path(prefix: &str, keys: &[JsValue]) -> Result<String, String> {
    let mut out = prefix.to_string();
    for key in keys {
        row_path_push(&mut out, &row_key_text(key)?);
    }
    Ok(out)
}

/// The hash input for one position and occurrence. Fields are joined by NUL.
pub fn scope_id_input(name: &str, position: &ScopePosition, k: u64) -> String {
    let tag = unit_tag(position.unit());
    match position {
        ScopePosition::Child { parent, row, .. } => ["c", tag.as_str(), parent, row, name, &k.to_string()].join("\0"),
        ScopePosition::Root { path, .. } => ["r", tag.as_str(), path, name, &k.to_string()].join("\0"),
    }
}

fn scope_id_base(name: &str, position: &ScopePosition, k: u64) -> String {
    let hash = u64::from(fnv1a32(&scope_id_input(name, position, k))) % SUFFIX_SPACE;
    let suffix = to_base36(hash);
    format!("{name}_{suffix:0>width$}", width = SCOPE_ID_SUFFIX_LENGTH)
}

fn scope_id_tag(position: &ScopePosition) -> String {
    unit_tag(position.unit()) + &async_tag(position.async_ordinals())
}

/// The id for one position and occurrence: `Name_`, 6 base36 characters, the
/// unit tag and the async tag.
pub fn scope_id(name: &str, position: &ScopePosition, k: u64) -> String {
    scope_id_base(name, position, k) + &scope_id_tag(position)
}

/// The id for `position` whose `Name_xxxxxx` base `used` does not hold yet;
/// the base is recorded in `used`. `k` starts at 0 and advances only when the
/// base is taken, so the first instance at a position always gets
/// `scope_id(name, position, 0)`. Pass one set per render of one response
/// (and per async domain, where a runtime has them).
pub fn mint_scope_id(used: &mut HashSet<String>, name: &str, position: &ScopePosition) -> String {
    let mut k = 0;
    let mut base = scope_id_base(name, position, k);
    while used.contains(&base) {
        k += 1;
        base = scope_id_base(name, position, k);
    }
    used.insert(base.clone());
    base + &scope_id_tag(position)
}

/// The key of a permanent node: the value of `data-bf-permanent`, else the
/// node's `id`; `None` when neither is set, which the router reads as
/// ordinary content.
pub fn permanent_key_of(marker: &str, id: &str) -> Option<String> {
    if !marker.is_empty() {
        Some(marker.to_string())
    } else if !id.is_empty() {
        Some(id.to_string())
    } else {
        None
    }
}

/// The unit as a phrase in a message.
pub fn describe_scope_unit(unit: &ScopeUnit) -> String {
    match unit {
        ScopeUnit::Document => "the document".to_string(),
        ScopeUnit::Region(id) => format!("the region \"{id}\""),
        ScopeUnit::Permanent(key) => format!("the permanent node \"{key}\""),
        ScopeUnit::Fragment(namespace) => format!("the fragment \"{namespace}\""),
    }
}

/// The ways to keep a shape the error refuses (the table in spec/scope-ids.md).
pub fn ownership_ways_out(component: &str) -> String {
    format!(
        "Create the state inside <{component}> and pass it data only; or share it with provideContext in the layout and useContext in <{component}>; \
         or keep it in a signal created at module scope, which a client navigation does not reload."
    )
}

/// The refusal for `props` (`(name, why)` pairs) of `<component>` rendered in
/// `unit` (a phrase), outside the unit of `host` (a component name; the phrase
/// "the component that renders it" when unknown). The words are
/// `unsendableCrossingMessage` in `packages/shared/src/unit-ownership.ts`.
pub fn unsendable_crossing_message(component: &str, unit: &str, host: Option<&str>, props: &[(String, String)]) -> String {
    let host_text = host.map_or_else(|| "the component that renders it".to_string(), |h| format!("'{h}'"));
    let listed = props.iter().map(|(name, why)| format!("'{name}' ({why})")).collect::<Vec<_>>().join(", ");
    format!(
        "<{component}> is rendered in {unit}, outside the unit of {host_text}. It initializes on its own there and takes props that can be serialized; \
         it cannot take {listed}: a function, a signal or a memo belongs to {host_text}. {}",
        ownership_ways_out(component)
    )
}
