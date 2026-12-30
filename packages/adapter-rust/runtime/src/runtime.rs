//! Port of `packages/adapter-jinja/python/barefootjs/runtime.py` (itself a
//! port of `packages/adapter-perl/lib/BarefootJS.pm`).
//!
//! Engine- and framework-agnostic server runtime for BarefootJS marked
//! templates. This module is the server-side runtime the marked templates
//! call into at render time as the `bf` object: `{{ bf.scope_attr() }}`,
//! `{{ bf.json(data) }}`, `{{ bf.spread_attrs(bag) }}`. The template-facing
//! `bf` is a [`minijinja::value::Object`] ([`BfInstance`]) whose
//! `call_method` dispatches every snake_case helper below by name --
//! method names are kept VERBATIM from the Python/Perl runtimes since the
//! minijinja adapter's TS emitter generates calls to these exact names.
//!
//! ## Divergences from the Python port (all intentional, documented at the
//! call site below)
//!
//!   * `index_of` / `last_index_of` compare elements with [`num::strict_eq`]
//!     (kind-aware JS `===`) rather than the Python port's native `==`.
//!     Python's module docstring documents native `==` as "mostly"
//!     JS-strict-equality-equivalent but with an acknowledged, unexercised
//!     gap (Python `bool` is an `int` subclass, so `True == 1`, unlike JS
//!     `true === 1`). Routing through `strict_eq` closes that gap entirely
//!     rather than reproducing it -- this is a fidelity IMPROVEMENT, not a
//!     new divergence from JS.
//!   * `register_components_from_manifest` / `_derive_stash_from_defaults`
//!     are NOT ported: they implement Python's alternate manifest-driven
//!     child-registration path, which the `bf-render` conformance binary
//!     does not use (child renderers here are registered directly from the
//!     payload's `children[]` array -- see `bin/bf-render.rs` -- mirroring
//!     `packages/adapter-jinja/src/test-render.ts`'s `buildChildRenderers`,
//!     which seeds `_vars` via a plain `{**_defaults, **child_props}` merge,
//!     not the manifest entry's richer `{value, propName, isRestProps}`
//!     shape). There is no code path in this crate that would ever call
//!     the ported function, so it is omitted rather than carried as dead
//!     code.
//!   * `spread_attrs`'s boolean-attribute detection matches on
//!     [`crate::num::JsValue::Bool`] directly -- Rust's real `enum`, like
//!     Python's real `bool` type, needs no sentinel-ref dance (the
//!     Perl-only concern the Python port's docstring notes).
//!   * `truthy` and `mod` (added in the Python port beyond the Perl
//!     runtime, per the Python-adapter plan) are ported here too, for the
//!     same reason: JS truthiness / JS `%` are needed uniformly by the
//!     minijinja TS emitter's lowering policy for conditions and any `%`
//!     operator it emits.

use crate::backend_minijinja;
use crate::date;
use crate::evaluator;
use crate::num::{self, JsValue};
use crate::scope_id::{
    describe_scope_unit, mint_scope_id, permanent_key_of, row_key_text, row_path_push, unit_tag, unsendable_crossing_message,
    ScopePosition, ScopeUnit,
};
use minijinja::value::{from_args, Enumerator, Kwargs, Object, ObjectRepr, Value as MjValue, ValueKind};
use minijinja::{Error, ErrorKind, State};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::{Arc, Mutex};

const UNDEFINED_JS: JsValue = JsValue::Undefined;

/// The `i`th helper argument. An omitted one is JS `undefined`, so every
/// optional argument's default (`is_undefined`) applies to it exactly as it
/// does to a passed `undefined`; an explicit `null` is coerced like any other
/// value (spec/js-undefined-value.md, §4 "Runtime helper code to audit").
fn arg(args: &[JsValue], i: usize) -> &JsValue {
    args.get(i).unwrap_or(&UNDEFINED_JS)
}

/// JS `ToIntegerOrInfinity` for a position, index or count argument: NaN
/// (`undefined`, a non-numeric string) is 0, truncation toward zero, and the
/// infinities clamp to the `i64` range so a caller's range check treats them
/// as out of range. `null` is 0 (ToNumber).
fn to_integer_or_infinity(v: &JsValue) -> i64 {
    let n = evaluator::to_number(v);
    if n.is_nan() {
        return 0;
    }
    // `as` saturates at the `i64` bounds (and the infinities with them).
    n.trunc() as i64
}

/// `Array.prototype.at`'s index: ToIntegerOrInfinity, counted from the end
/// when negative; `None` when it falls outside `[0, length)`.
fn relative_index(i: &JsValue, length: usize) -> Option<usize> {
    let length = length as i64;
    let idx = to_integer_or_infinity(i);
    let idx = if idx < 0 { idx.saturating_add(length) } else { idx };
    (0..length).contains(&idx).then_some(idx as usize)
}

/// A `slice` bound: counted from the end when negative, clamped to
/// `[0, length]`.
fn clamp_relative(idx: i64, length: i64) -> i64 {
    let idx = if idx < 0 { idx.saturating_add(length) } else { idx };
    idx.clamp(0, length)
}

/// JS `ToUint32` (`split`'s limit): NaN and the infinities are 0.
fn to_uint32(v: &JsValue) -> u32 {
    let n = evaluator::to_number(v);
    if !n.is_finite() {
        return 0;
    }
    n.trunc().rem_euclid(4_294_967_296.0) as u32
}

// ---------------------------------------------------------------------------
// Keyword mangling (Python/Jinja adapter plan, "Reserved words" divergence
// policy). `mangle_ident` MUST be kept in lock-step with the TS emitter's
// `packages/adapter-rust/src/adapter/lib/minijinja-naming.ts` `RESERVED_WORDS`
// (itself a copy of `packages/adapter-jinja/src/adapter/lib/jinja-naming.ts`'s
// set -- see the design doc's "RESERVED_WORDS" note: identical set, no
// minijinja-specific re-derivation).
// ---------------------------------------------------------------------------

const RESERVED_WORDS: &[&str] = &[
    "if", "else", "for", "in", "is", "not", "and", "or", "none", "true", "false", "import", "from", "class", "def",
    "pass", "del", "return", "lambda", "global", "with", "as", "raise", "try", "except", "finally", "while", "break",
    "continue", "elif", "yield", "assert", "nonlocal",
];

/// Mangle a JS identifier (prop name, signal getter, loop param, ...) into a
/// minijinja/Jinja-safe variable name: reserved words get a trailing `_`
/// suffix, everything else passes through unchanged. Applied at every point
/// a props dict is turned into template variables (`render_named`,
/// `render_child` prop passing).
pub fn mangle_ident(name: &str) -> String {
    // The engine binds its own `loop` inside `{% for %}`; a JS `loop` takes
    // the compiler-internal `__bf_loop` (#3404), mirroring `minijinjaIdent`.
    if name == "loop" {
        return "__bf_loop".to_string();
    }
    if RESERVED_WORDS.contains(&name) {
        format!("{name}_")
    } else {
        name.to_string()
    }
}

// ---------------------------------------------------------------------------
// JS-equivalent value stringification / coercion -- free functions, reused
// by the array/string helpers below.
// ---------------------------------------------------------------------------

/// JS `String(v)` mirror, with the SAME `null`/`undefined` divergence the
/// Perl/Python runtimes document: [`JsValue::Null`] and
/// [`JsValue::Undefined`] render as the empty string (not `"null"` /
/// `"undefined"`) so an unset prop doesn't surface as a literal word in
/// user-facing HTML. This is the display helper a text or attribute sink
/// uses; contrast with `evaluator::to_string`, which is JS-faithful (`null`
/// -> `"null"`, `undefined` -> `"undefined"`) -- see that function's
/// docstring.
pub fn js_string(v: &JsValue) -> String {
    match v {
        JsValue::Undefined | JsValue::Null => String::new(),
        JsValue::Bool(b) => if *b { "true" } else { "false" }.to_string(),
        JsValue::Number(n) => num::format_js_number(*n),
        JsValue::String(s) => s.clone(),
        // JS `Array.prototype.toString` == `.join(',')`; never exercised by
        // the golden vectors (they stay scalar-domain) but a reasonable,
        // JS-faithful fallback rather than a Rust `Debug` dump.
        JsValue::Array(items) => items
            .iter()
            .map(js_string)
            .collect::<Vec<_>>()
            .join(","),
        JsValue::Object(_) => "[object Object]".to_string(),
        // No JS `Date.prototype.toString()` port (that format -- e.g. "Fri
        // Jul 20 1969 20:17:40 GMT+0000" -- is out of this catalogue's
        // scope, #2274); `toISOString` is the one Date->string shape the
        // spec defines, so a bare `bf.string(date)` uses it too.
        JsValue::Date(ms) => date::format_iso8601(*ms),
    }
}

/// JS `Number(v)` mirror, with the SAME deliberate divergence the Perl/
/// Python runtimes document: `null`/`undefined` and non-numeric strings
/// (INCLUDING the empty string) yield real `NaN` (not 0), so an unset prop
/// / parse failure can't silently zero downstream arithmetic.
pub fn js_number(v: &JsValue) -> f64 {
    match v {
        JsValue::Undefined | JsValue::Null => f64::NAN,
        JsValue::Bool(b) => if *b { 1.0 } else { 0.0 },
        JsValue::Number(n) => *n,
        JsValue::String(s) => if num::looks_like_number(s) { num::parse_number_literal(s) } else { f64::NAN },
        JsValue::Array(_) | JsValue::Object(_) => f64::NAN,
        // `Number(date)` mirrors JS `Date`'s default `valueOf` coercion:
        // the epoch-ms count itself.
        JsValue::Date(ms) => *ms as f64,
    }
}

/// JS primitive helpers (`spec/js-primitive-semantics.md`, "Operation
/// table"): ToNumber, ToString, an index read, `===`, the relational
/// operators, binary `+` and unary `-`. Each delegates to the callback
/// evaluator's primitive of the same operation, so a template helper call
/// and a callback body share one implementation. Unlike `js_number` and
/// `js_string` (display helpers: null -> NaN / ""), null reads as JS null
/// here (0 / "null") and undefined as JS undefined (NaN / "undefined").
pub fn js_to_number(v: &JsValue) -> f64 {
    evaluator::to_number(v)
}

pub fn js_to_string(v: &JsValue) -> String {
    evaluator::to_string(v)
}

pub fn js_get(recv: &JsValue, key: &JsValue) -> JsValue {
    evaluator::read_index(recv, key)
}

pub fn js_strict_eq(l: &JsValue, r: &JsValue) -> bool {
    num::strict_eq(l, r)
}

/// `op` is one of `<`, `<=`, `>`, `>=`.
pub fn js_relational(op: &str, l: &JsValue, r: &JsValue) -> bool {
    evaluator::relational(op, l, r)
}

pub fn js_plus(l: &JsValue, r: &JsValue) -> JsValue {
    evaluator::binary("+", l, r)
}

pub fn js_neg(v: &JsValue) -> JsValue {
    evaluator::unary("-", v)
}

/// `Number.prototype.toFixed(digits)`: an omitted or `undefined` digit
/// count is 0, as ToIntegerOrInfinity makes `null` too.
pub fn to_fixed(v: &JsValue, digits: &JsValue) -> String {
    num::to_fixed(js_number(v), to_integer_or_infinity(digits).clamp(0, 100) as i32)
}

/// JS binary `-` / `*`: ToNumber of both operands (`undefined` is NaN,
/// `null` is 0).
pub fn js_sub(l: &JsValue, r: &JsValue) -> JsValue {
    evaluator::binary("-", l, r)
}

pub fn js_mul(l: &JsValue, r: &JsValue) -> JsValue {
    evaluator::binary("*", l, r)
}

/// JS truthiness: `[]` / `{}` are truthy; only `null`/`undefined`, `false`,
/// `0`, `''`, and `NaN` are falsy.
pub fn js_truthy(v: &JsValue) -> bool {
    match v {
        JsValue::Undefined | JsValue::Null => false,
        JsValue::Bool(b) => *b,
        JsValue::Number(n) => !n.is_nan() && *n != 0.0, // not NaN, not zero
        JsValue::String(s) => !s.is_empty(),          // incl. the JS-truthy "0"
        JsValue::Array(_) | JsValue::Object(_) => true,
        JsValue::Date(_) => true, // a JS Date object is always truthy
    }
}

pub fn js_bool_str(v: bool) -> &'static str {
    if v { "true" } else { "false" }
}

/// String receivers arriving as an array/object coerce to `''`; anything
/// else (including `null` / `undefined`) goes through [`js_string`]. Shared
/// by every string-method helper below.
fn scalar_or_empty(v: &JsValue) -> String {
    match v {
        JsValue::Array(_) | JsValue::Object(_) => String::new(),
        other => js_string(other),
    }
}

fn char_len(s: &str) -> usize {
    s.chars().count()
}

// JS `String.prototype.length` counts UTF-16 CODE UNITS, not Rust's
// codepoint-counting `chars().count()` (#2255, used by `char_len` above for
// the char-indexed slice/pad helpers). A codepoint outside the Basic
// Multilingual Plane (astral, U+10000-U+10FFFF — e.g. '👍') is a surrogate
// PAIR in UTF-16, so it counts as 2, not 1; '日本語' is 3 either way
// (BMP-only). Used only by `length` below — `char_len`'s callers need a
// codepoint OFFSET for slicing, not this count.
fn utf16_len(s: &str) -> usize {
    s.chars().map(|c| if c as u32 > 0xFFFF { 2 } else { 1 }).sum()
}

fn char_slice_from(s: &str, n: usize) -> String {
    s.chars().skip(n).collect()
}

fn char_slice_to(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// `[start, end)` range slice by Unicode scalar value (`char`), not
/// byte offset -- shared by `slice`'s string branch. Matches JS except
/// for astral-plane input, the same divergence boundary `char_len` /
/// `char_slice_from` / `char_slice_to` already accept.
fn char_slice_range(s: &str, start: usize, end: usize) -> String {
    if start >= end {
        return String::new();
    }
    s.chars().skip(start).take(end - start).collect()
}

/// Clamp JS `.slice(start, end?)` bounds against a receiver of
/// `length` elements -- shared by `slice`'s array and string branches
/// below. Both bounds are ToIntegerOrInfinity'd (`null` is 0); an omitted
/// or `undefined` end is the length.
fn clamp_slice_range(length: i64, start: &JsValue, end: &JsValue) -> (i64, i64) {
    let s = clamp_relative(to_integer_or_infinity(start), length);
    let e = if end.is_undefined() { length } else { clamp_relative(to_integer_or_infinity(end), length) };
    (s, e)
}

// ---------------------------------------------------------------------------
// spread_attrs support (JSX intrinsic-element spread, #1407).
// ---------------------------------------------------------------------------

const SVG_CAMEL_CASE_ATTRS: &[&str] = &[
    "allowReorder", "attributeName", "attributeType", "autoReverse", "baseFrequency", "baseProfile", "calcMode",
    "clipPathUnits", "contentScriptType", "contentStyleType", "diffuseConstant", "edgeMode",
    "externalResourcesRequired", "filterRes", "filterUnits", "glyphRef", "gradientTransform", "gradientUnits",
    "kernelMatrix", "kernelUnitLength", "keyPoints", "keySplines", "keyTimes", "lengthAdjust", "limitingConeAngle",
    "markerHeight", "markerUnits", "markerWidth", "maskContentUnits", "maskUnits", "numOctaves", "pathLength",
    "patternContentUnits", "patternTransform", "patternUnits", "pointsAtX", "pointsAtY", "pointsAtZ",
    "preserveAlpha", "preserveAspectRatio", "primitiveUnits", "refX", "refY", "repeatCount", "repeatDur",
    "requiredExtensions", "requiredFeatures", "specularConstant", "specularExponent", "spreadMethod",
    "startOffset", "stdDeviation", "stitchTiles", "surfaceScale", "systemLanguage", "tableValues", "targetX",
    "targetY", "textLength", "viewBox", "viewTarget", "xChannelSelector", "yChannelSelector", "zoomAndPan",
];

fn to_kebab_case(key: &str) -> String {
    let mut out = String::with_capacity(key.len() + 4);
    for c in key.chars() {
        if c.is_ascii_uppercase() {
            out.push('-');
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out
}

fn to_attr_name(key: &str) -> String {
    if key == "className" {
        return "class".to_string();
    }
    if key == "htmlFor" {
        return "for".to_string();
    }
    if SVG_CAMEL_CASE_ATTRS.contains(&key) {
        return key.to_string();
    }
    // camelCase -> kebab-case, with a leading `-` for an initial uppercase
    // letter (JS-reference parity, even though that case produces an
    // HTML-invalid attribute name -- same documented behaviour as the Go /
    // Perl adapters' `toAttrName` / `_to_attr_name`).
    to_kebab_case(key)
}

const FORM_SAFE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789*-._ ";

/// `application/x-www-form-urlencoded` serialisation, matching the
/// browser's `URLSearchParams`.
fn form_escape_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        if FORM_SAFE.contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out.replace(' ', "+")
}

fn form_escape(v: &JsValue) -> String {
    form_escape_str(&js_string(v))
}

/// HTML attribute-value escape for SSR string emission -- covers `&`, `<`,
/// `>`, `"`, `'` using `&#34;` / `&#39;` for quotes (matches Go's
/// `template.HTMLEscapeString` semantics byte-for-byte, so SSR output stays
/// identical across adapters). NOT the same escaper as the custom minijinja
/// formatter's plain-interpolation escaper (`&quot;` for `"`) -- see
/// `backend_minijinja.rs`'s formatter docstring for why the two differ.
fn html_escape(v: &JsValue) -> String {
    escape_html_chars(&js_string(v))
}

fn escape_html_chars(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&#34;").replace('\'', "&#39;")
}

fn is_void_element(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "area" | "base" | "br" | "col" | "embed" | "hr" | "img" | "input" | "link" | "meta" | "param" | "source" | "track" | "wbr"
    )
}

/// Whether the text after a `&` completes a character reference.
fn completes_character_reference(rest: &str) -> bool {
    // Stop at the first byte no reference can hold, so a run of bare `&` is
    // not rescanned to the end of the text each time.
    let Some(end) = rest.bytes().position(|b| !(b.is_ascii_alphanumeric() || b == b'#')) else { return false };
    if rest.as_bytes()[end] != b';' {
        return false;
    }
    let body = &rest[..end];
    let all = |digits: &str, test: fn(&u8) -> bool| !digits.is_empty() && digits.bytes().all(|b| test(&b));
    match body.strip_prefix('#') {
        Some(number) => match number.strip_prefix(['x', 'X']) {
            Some(hex) => all(hex, u8::is_ascii_hexdigit),
            None => all(number, u8::is_ascii_digit),
        },
        None => body.starts_with(|c: char| c.is_ascii_alphabetic()) && all(body, u8::is_ascii_alphanumeric),
    }
}

/// A text run of rendered markup, escaped for an attribute value. Inside an
/// element every special is escaped; outside any element the text is already
/// escaped, so its character references are kept.
fn push_attr_text(out: &mut String, text: &str, inside_element: bool) {
    if inside_element {
        out.push_str(&escape_html_chars(text));
        return;
    }
    for (i, c) in text.char_indices() {
        match c {
            '&' if completes_character_reference(&text[i + 1..]) => out.push('&'),
            _ => out.push_str(&escape_html_chars(c.encode_utf8(&mut [0; 4]))),
        }
    }
}

/// Rendered markup as the text of an attribute value. `<`, `>`, `"` and `'`
/// are always escaped. `&` is escaped inside a tag and inside an element, so
/// the value reads back as the markup itself; text outside any element is
/// already escaped, so it is not encoded twice. Shared cases:
/// `adapter-tests/vectors/attr-markup.json`.
pub fn escape_markup_attr(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut depth = 0usize;
    let mut text_start = 0;
    let mut search = 0;
    while let Some(open) = html[search..].find('<').map(|i| search + i) {
        let Some(close) = html[open + 1..].find(['<', '>']).map(|i| open + 1 + i) else { break };
        if !html[close..].starts_with('>') {
            search = close;
            continue;
        }
        let tag = &html[open..=close];
        push_attr_text(&mut out, &html[text_start..open], depth > 0);
        if tag.starts_with("</") {
            depth = depth.saturating_sub(1);
        } else if tag[1..].starts_with(|c: char| c.is_ascii_alphabetic()) {
            let name = tag[1..].split(|c: char| c.is_whitespace() || c == '/' || c == '>').next().unwrap_or("");
            if !tag.ends_with("/>") && !is_void_element(name) {
                depth += 1;
            }
        }
        out.push_str(&escape_html_chars(tag));
        text_start = close + 1;
        search = close + 1;
    }
    push_attr_text(&mut out, &html[text_start..], depth > 0);
    out
}

// The style-value rule, a port of packages/shared/src/style-value.ts, held to
// it by adapter-tests/vectors/style-values.json: a number gets `px` as Hono
// writes it, unless the property is a custom property, matches Hono's unitless
// pattern, or is one React treats as unitless (vendor-prefixed included).
const REACT_UNITLESS_STYLE: &[&str] = &[
    "animation-iteration-count", "aspect-ratio", "border-image-outset", "border-image-slice",
    "border-image-width", "box-flex", "box-flex-group", "box-ordinal-group", "column-count",
    "columns", "flex", "flex-grow", "flex-positive", "flex-shrink", "flex-negative",
    "flex-order", "grid-area", "grid-row", "grid-row-end", "grid-row-span", "grid-row-start",
    "grid-column", "grid-column-end", "grid-column-span", "grid-column-start", "font-weight",
    "line-clamp", "line-height", "opacity", "order", "orphans", "scale", "tab-size", "widows",
    "z-index", "zoom", "fill-opacity", "flood-opacity", "stop-opacity", "stroke-dasharray",
    "stroke-dashoffset", "stroke-miterlimit", "stroke-opacity", "stroke-width",
];

/// Hono's unitless pattern, spelled out: `regex` has no lookahead for its
/// `grid-(?!.*gap)` branch.
fn matches_hono_unitless(name: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "a", "border-im", "column-c", "columns", "font-w", "li", "or", "sca", "st", "ta", "wido", "z",
    ];
    name.ends_with("ty")
        || PREFIXES.iter().any(|p| name.starts_with(p))
        || name == "flex"
        || name.strip_prefix("flex-").is_some_and(|rest| !rest.is_empty() && !rest.starts_with('b'))
        || name.strip_prefix("grid-").is_some_and(|rest| {
            !rest.contains("gap") && !rest.is_empty() && (!rest.starts_with('a') || rest.starts_with("ar"))
        })
}

fn is_unitless_style_property(name: &str) -> bool {
    if name.starts_with("--") || matches_hono_unitless(name) {
        return true;
    }
    let dashless = name.strip_prefix('-').unwrap_or(name);
    let unprefixed = ["webkit-", "web-kit-", "moz-", "ms-", "o-"]
        .iter()
        .find_map(|prefix| dashless.strip_prefix(prefix))
        .unwrap_or(name);
    REACT_UNITLESS_STYLE.contains(&unprefixed)
}

/// The CSS text of the style value `value` on the property `name`. Only a
/// number gets a unit; a string is never changed.
fn style_value_text(name: &str, value: &JsValue) -> String {
    let text = js_string(value);
    if matches!(value, JsValue::Number(_)) && !is_unitless_style_property(name) {
        return format!("{text}px");
    }
    text
}

/// A port of Hono's `isValidStylePropertyName` (`hono/jsx/utils`).
fn is_valid_style_property_name(name: &str) -> bool {
    !name.is_empty() && !name.chars().any(|c| matches!(c,
        '\0'..=' ' | '"' | '\'' | '(' | ')' | ':' | ';' | '\\' | '/' | '[' | ']' | '{' | '}' |
        '\u{007F}'..='\u{00A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' |
        '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}'
    ))
}

fn style_to_css(v: &JsValue) -> Option<String> {
    match v {
        JsValue::Undefined | JsValue::Null => None,
        JsValue::Object(map) => {
            let mut parts = Vec::new();
            for (key, val) in map {
                if val.is_nullish() {
                    continue;
                }
                let prop = to_kebab_case(key);
                let text = style_value_text(&prop, val);
                // A map is data: a declaration Hono would leave out is left out.
                if is_valid_style_property_name(&prop) && !has_unsafe_style_value(&text) {
                    parts.push(format!("{prop}:{text}"));
                }
            }
            if parts.is_empty() { None } else { Some(parts.join(";")) }
        }
        other => {
            let s = js_string(other);
            if s.is_empty() { None } else { Some(s) }
        }
    }
}

/// Structural scan for characters that could break a value out of a CSS
/// declaration -- ported byte-for-byte from Hono's own `hasUnsafeStyleValue`
/// (`hono/jsx/utils.ts`), the ORACLE this adapter's dynamic `style={{...}}`
/// values must match (#2261). NOT real CSSOM property validation. Every
/// character this scan tests is ASCII, so scanning by byte agrees with
/// Hono's UTF-16-code-unit scan for every input -- a multibyte UTF-8
/// sequence has no byte in the ASCII range, so it can never spuriously
/// match one of these single-byte comparisons.
fn has_unsafe_style_value(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut quote: u8 = 0;
    let mut block_stack: Vec<u8> = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let c = bytes[i];
        if c == b'\\' {
            if i == bytes.len() - 1 {
                return true;
            }
            i += 1;
        } else if quote != 0 {
            if c == b'\n' || c == b'\x0c' || c == b'\r' {
                return true;
            }
            if c == quote {
                quote = 0;
            }
        } else if c == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            match value[i + 2..].find("*/") {
                Some(end) => i = i + 2 + end + 1,
                None => return true,
            }
        } else if c == b'"' || c == b'\'' {
            quote = c;
        } else if c == b'(' {
            block_stack.push(b')');
        } else if c == b'[' {
            block_stack.push(b']');
        } else if c == b'{' || c == b'}' {
            return true;
        } else if c == b')' || c == b']' {
            if block_stack.last() != Some(&c) {
                return true;
            }
            block_stack.pop();
        } else if c == b';' && block_stack.is_empty() {
            return true;
        }
        i += 1;
    }
    quote != 0 || !block_stack.is_empty()
}

/// Builds the CSS string for a `style={{...}}` JSX object-literal attribute
/// (#2261). `pairs` alternates CSS key (always compile-time-known), then
/// value. A value that fails `has_unsafe_style_value` (after JS-`String()`-
/// style stringification) is DROPPED -- the whole `key:value` pair is
/// omitted -- matching Hono's oracle exactly. The joined string is STILL
/// HTML-escaped (mirroring Hono's `escapeToBuffer`) since a structurally
/// "safe" value can still carry a literal `"`/`'`/`&`.
fn style_object(pairs: &[JsValue]) -> String {
    let mut parts = Vec::new();
    let mut i = 0;
    while i + 1 < pairs.len() {
        let key = js_string(&pairs[i]);
        let value = style_value_text(&key, &pairs[i + 1]);
        if !has_unsafe_style_value(&value) {
            parts.push(format!("{}:{}", escape_html_chars(&key), escape_html_chars(&value)));
        }
        i += 2;
    }
    parts.join(";")
}

fn is_on_handler_skip(key: &str) -> bool {
    // Skip when key starts `on` and the third character is its own
    // uppercase form (matches `runtime.py`'s exact predicate, which is
    // broader than the JS-reference `/^on[A-Z]/`: it ALSO swallows digits
    // and `_` because `'0'.upper() == '0'` and `'_'.upper() == '_'` -- see
    // `packages/adapter-jinja/python/tests/test_spread_attrs.py`'s
    // `on0`/`on_custom` cases, which pin this exact behaviour).
    if !key.starts_with("on") {
        return false;
    }
    match key[2..].chars().next() {
        Some(c) => c.to_uppercase().collect::<String>() == c.to_string(),
        None => false,
    }
}

// Caller keys are data: reject JS whitespace and delimiters so a key
// cannot close an attribute or open another one.
fn is_safe_attr_name(name: &str) -> bool {
    !name.is_empty() && !name.chars().any(|c| matches!(c,
        '"' | '\'' | '<' | '>' | '/' | '=' | '\u{0009}'..='\u{000D}' | ' ' |
        '\u{00A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' |
        '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}'
    ))
}

pub fn spread_attrs(bag: &JsValue) -> String {
    let map = match bag.as_object() {
        Some(m) => m,
        None => return String::new(),
    };
    let mut parts = Vec::new();
    for (key, val) in map {
        if is_on_handler_skip(key) {
            continue;
        }
        if key == "children" {
            continue;
        }
        let name = to_attr_name(key);
        if !is_safe_attr_name(&name) {
            continue;
        }
        if val.is_nullish() {
            continue;
        }
        if let JsValue::Bool(b) = val {
            if *b {
                parts.push(name);
            }
            continue;
        }
        if key == "style" {
            if let Some(css) = style_to_css(val) {
                parts.push(format!("style=\"{}\"", html_escape(&JsValue::String(css))));
            }
            continue;
        }
        parts.push(format!("{name}=\"{}\"", html_escape(val)));
    }
    parts.join(" ")
}

// ---------------------------------------------------------------------------
// sort / reduce structured catalogues (#1448 Tier B/C).
// ---------------------------------------------------------------------------

fn is_numeric_like(v: &JsValue) -> bool {
    match v {
        JsValue::Undefined | JsValue::Null | JsValue::Bool(_) => false,
        JsValue::Number(_) => true,
        JsValue::String(s) => num::looks_like_number(s),
        JsValue::Array(_) | JsValue::Object(_) | JsValue::Date(_) => false,
    }
}

fn numeric_value(v: &JsValue) -> f64 {
    match v {
        JsValue::Undefined | JsValue::Null | JsValue::Array(_) | JsValue::Object(_) | JsValue::Date(_) => 0.0,
        JsValue::Bool(b) => if *b { 1.0 } else { 0.0 },
        JsValue::Number(n) => *n,
        JsValue::String(s) => if num::looks_like_number(s) { num::parse_number_literal(s) } else { 0.0 },
    }
}

/// Compare two projected sort keys, ascending orientation; the caller
/// reverses for `desc`. `"auto"` compares numerically when both keys look
/// like numbers, else lexically (matches Go/Perl's `bf_sort`). `null`
/// coalesces to `''` / `0` so the order stays total. A numeric compare over
/// an `undefined` key is `a - b` = NaN, which the sort reads as "equal".
fn compare_sort_key(a: &JsValue, b: &JsValue, compare_type: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    match compare_type {
        "string" => js_string(a).cmp(&js_string(b)),
        "auto" => {
            if is_numeric_like(a) && is_numeric_like(b) {
                numeric_value(a).partial_cmp(&numeric_value(b)).unwrap_or(Ordering::Equal)
            } else {
                js_string(a).cmp(&js_string(b))
            }
        }
        _ if a.is_undefined() || b.is_undefined() => Ordering::Equal,
        _ => numeric_value(a).partial_cmp(&numeric_value(b)).unwrap_or(Ordering::Equal),
    }
}

struct SortKeySpec {
    key_kind: String,
    key: String,
    compare_type: String,
    direction: String,
}

pub fn sort(recv: &JsValue, opts: &JsValue) -> JsValue {
    let items = match recv.as_array() {
        Some(a) => a,
        None => return JsValue::Array(Vec::new()),
    };
    // JS moves every `undefined` element to the end without handing it to
    // the comparator.
    let (items, tail): (Vec<JsValue>, Vec<JsValue>) = items.iter().cloned().partition(|v| !v.is_undefined());
    let keys = opts.as_object().and_then(|m| m.get("keys")).and_then(|v| v.as_array()).unwrap_or(&[]);
    let spec: Vec<SortKeySpec> = keys
        .iter()
        .map(|k| {
            let m = k.as_object();
            SortKeySpec {
                key_kind: m.and_then(|m| m.get("key_kind")).and_then(|v| v.as_str()).unwrap_or("self").to_string(),
                key: m.and_then(|m| m.get("key")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
                compare_type: m.and_then(|m| m.get("compare_type")).and_then(|v| v.as_str()).unwrap_or("numeric").to_string(),
                direction: m.and_then(|m| m.get("direction")).and_then(|v| v.as_str()).unwrap_or("asc").to_string(),
            }
        })
        .collect();
    if spec.is_empty() {
        return JsValue::Array(recv.as_array().unwrap_or(&[]).to_vec());
    }

    let project = |item: &JsValue, s: &SortKeySpec| -> JsValue {
        if s.key_kind == "field" {
            evaluator::read_property(item, &s.key)
        } else {
            item.clone()
        }
    };

    let mut out = items;
    out.sort_by(|a, b| {
        for s in &spec {
            let mut c = compare_sort_key(&project(a, s), &project(b, s), &s.compare_type);
            if s.direction == "desc" {
                c = c.reverse();
            }
            if c != std::cmp::Ordering::Equal {
                return c;
            }
        }
        std::cmp::Ordering::Equal
    });
    out.extend(tail);
    JsValue::Array(out)
}

/// Fold via the arithmetic-fold catalogue (#1448 Tier C). Mirrors
/// `Array.prototype.reduce` / `.reduceRight` for the shapes
/// `(acc, x) => acc <op> x` / `(acc, x) => acc <op> x.field`.
pub fn reduce(recv: &JsValue, opts: &JsValue) -> JsValue {
    let om = opts.as_object();
    let op = om.and_then(|m| m.get("op")).and_then(|v| v.as_str()).unwrap_or("+");
    let key_kind = om.and_then(|m| m.get("key_kind")).and_then(|v| v.as_str()).unwrap_or("self");
    let key = om.and_then(|m| m.get("key")).and_then(|v| v.as_str()).unwrap_or("");
    let rtype = om.and_then(|m| m.get("type")).and_then(|v| v.as_str()).unwrap_or("numeric");
    let direction = om.and_then(|m| m.get("direction")).and_then(|v| v.as_str()).unwrap_or("left");

    let mut items: Vec<JsValue> = recv.as_array().map(|a| a.to_vec()).unwrap_or_default();
    if direction == "right" {
        items.reverse();
    }
    let project = |item: &JsValue| -> JsValue {
        if key_kind == "field" {
            evaluator::read_property(item, key)
        } else {
            item.clone()
        }
    };

    if rtype == "string" {
        let mut acc = match om.and_then(|m| m.get("init")) {
            Some(JsValue::Null | JsValue::Undefined) | None => String::new(),
            Some(other) => js_string(other),
        };
        for item in &items {
            acc.push_str(&js_string(&project(item)));
        }
        return JsValue::String(acc);
    }

    let mut acc: f64 = match om.and_then(|m| m.get("init")) {
        Some(JsValue::Null | JsValue::Undefined) | None => 0.0,
        Some(JsValue::Number(n)) => *n,
        Some(other) => js_number(other),
    };
    for item in &items {
        let val = project(item);
        let n = if is_numeric_like(&val) { numeric_value(&val) } else { 0.0 };
        acc = if op == "*" { acc * n } else { acc + n };
    }
    JsValue::Number(acc)
}

pub fn flat(items: &[JsValue], depth: i64) -> Vec<JsValue> {
    let mut out = Vec::new();
    for el in items {
        if depth != 0 {
            if let JsValue::Array(inner) = el {
                let next = if depth > 0 { depth - 1 } else { depth };
                out.extend(flat(inner, next));
                continue;
            }
        }
        out.push(el.clone());
    }
    out
}

/// `.flat(depth)` where `depth` is a genuinely DYNAMIC runtime value (#2094)
/// -- e.g. a prop, rather than a compile-time literal integer / `Infinity`.
/// Coerces `depth` via JS `ToIntegerOrInfinity` (truncate toward zero;
/// NaN/non-numeric -> 0; -Infinity -> 0; +Infinity or a huge finite value ->
/// flatten fully) and delegates to [`flat`].
///
/// Deliberately a SEPARATE entry point from [`flat`], not a smarter overload
/// of it: `flat`'s `depth` is a compile-time int baked directly into the
/// template source, where `-1` is a SENTINEL meaning "the source literally
/// wrote `Infinity`". A genuinely dynamic depth that happens to evaluate to
/// `-1` at render time means the OPPOSITE in real JS (`[1,[2]].flat(-1)`
/// never recurses -- same as `.flat(0)`). Since both call sites would
/// otherwise hand the SAME literal-looking argument to one shared function,
/// that function could not tell which case it's in -- so it must be two
/// functions. Mirrors Go's `FlatDynamicDepth` / `coerceFlatDepth`
/// (`packages/adapter-go-template/runtime/bf.go`).
pub fn flat_dynamic(items: &[JsValue], depth: &JsValue) -> Vec<JsValue> {
    flat(items, coerce_flat_depth(depth))
}

/// JS `ToIntegerOrInfinity` on a dynamic `.flat(depth)` argument, mapped
/// onto [`flat`]'s int contract (`-1` = flatten fully). Reuses
/// [`crate::evaluator::to_number`] for the `ToNumber` step (already
/// JS-faithful, including string-literal coercion of `"Infinity"` /
/// `"NaN"` via `num::looks_like_number` / `num::parse_number_literal`).
fn coerce_flat_depth(depth: &JsValue) -> i64 {
    let f = evaluator::to_number(depth);
    if f.is_nan() {
        return 0;
    }
    if f.is_infinite() {
        return if f > 0.0 { -1 } else { 0 };
    }
    let trunc = f.trunc();
    if trunc < 0.0 {
        return 0;
    }
    if trunc > 1_000_000.0 {
        return -1;
    }
    trunc as i64
}

pub fn flat_map(recv: &JsValue, key_kind: &str, key: &str) -> JsValue {
    let items = match recv.as_array() {
        Some(a) => a,
        None => return JsValue::Array(Vec::new()),
    };
    let projected: Vec<JsValue> = items
        .iter()
        .map(|el| if key_kind == "field" { evaluator::read_property(el, key) } else { el.clone() })
        .collect();
    JsValue::Array(flat(&projected, 1))
}

pub fn flat_map_tuple(recv: &JsValue, specs: &[(String, String)]) -> JsValue {
    let items = match recv.as_array() {
        Some(a) => a,
        None => return JsValue::Array(Vec::new()),
    };
    let mut out = Vec::new();
    for el in items {
        for (kind, key) in specs {
            if kind == "field" {
                out.push(evaluator::read_property(el, key));
            } else {
                out.push(el.clone());
            }
        }
    }
    JsValue::Array(out)
}

/// `s` as JS sees it: its UTF-16 code units. JS string positions
/// (`indexOf`, `at`, `startsWith`'s position, ...) count these, so an
/// astral character such as '😀' is two units (#3613).
fn utf16_units(s: &str) -> Vec<u16> {
    s.encode_utf16().collect()
}

/// Whether `needle` occurs in `hay` at unit offset `at`.
fn utf16_has_at(hay: &[u16], needle: &[u16], at: i64) -> bool {
    if at < 0 || at as usize + needle.len() > hay.len() {
        return false;
    }
    &hay[at as usize..at as usize + needle.len()] == needle
}

/// `Array.prototype.indexOf` / `.lastIndexOf` (`reverse`), dispatching on
/// the receiver: a string is `String.prototype.indexOf` / `.lastIndexOf`,
/// counted in UTF-16 code units like JS (#3613) -- `'日本語'.indexOf('本')`
/// is 1 and `'a😀b'.indexOf('b')` is 3; the needle is JS ToString'd
/// (`undefined` searches for `"undefined"`). Anything else goes through
/// `array_index_of`.
pub fn index_of(recv: &JsValue, elem: &JsValue, reverse: bool) -> i64 {
    let JsValue::String(s) = recv else {
        return array_index_of(recv, elem, reverse);
    };
    let hay = utf16_units(s);
    let needle = utf16_units(&evaluator::to_string(elem));
    let last = hay.len() as i64 - needle.len() as i64;
    if last < 0 {
        return -1;
    }
    let idxs: Vec<i64> = if reverse { (0..=last).rev().collect() } else { (0..=last).collect() };
    idxs.into_iter().find(|&i| utf16_has_at(&hay, &needle, i)).unwrap_or(-1)
}

pub fn array_index_of(recv: &JsValue, elem: &JsValue, reverse: bool) -> i64 {
    let items = match recv.as_array() {
        Some(a) => a,
        None => return -1,
    };
    // Strict equality tells the nils apart: `null` matches only `null`,
    // `undefined` only `undefined`.
    let idxs: Vec<usize> = if reverse { (0..items.len()).rev().collect() } else { (0..items.len()).collect() };
    idxs.into_iter().find(|&i| num::strict_eq(&items[i], elem)).map(|i| i as i64).unwrap_or(-1)
}

/// `padStart` / `padEnd`: an omitted or `undefined` pad string is a space;
/// any other one is ToString'd (`null` pads with `"null"`). The target
/// length is ToIntegerOrInfinity'd.
pub fn pad(s: &str, target: &JsValue, pad_v: &JsValue, at_start: bool) -> String {
    let p = if pad_v.is_undefined() { " ".to_string() } else { evaluator::to_string(pad_v) };
    if p.is_empty() {
        return s.to_string();
    }
    let length = char_len(s);
    let t = to_integer_or_infinity(target).clamp(0, i64::from(u32::MAX)) as usize;
    if length >= t {
        return s.to_string();
    }
    let need = t - length;
    let p_len = char_len(&p);
    let reps = need / p_len + 1;
    let fill = char_slice_to(&p.repeat(reps), need);
    if at_start { format!("{fill}{s}") } else { format!("{s}{fill}") }
}

// ---------------------------------------------------------------------------
// Rust-only predicate-taking array helpers (#1448 Tier A). NOT exposed via
// `call_method` -- unlike the structured `sort`/`reduce`/`flat_map`
// catalogues (constructible from a plain dict/string literal in template
// syntax), these take an arbitrary predicate, which neither Jinja2 nor
// minijinja templates can construct (no lambda literal in expression
// position). The compiled adapter routes ALL predicate-driven filtering
// through the `_eval` JSON-string-seam family below instead. These exist
// purely as a reusable Rust API for the golden-vector test harness
// (`tests/helper_vectors.rs`), mirroring `runtime.py`'s `filter`/`every`/
// `some`/`find`/`find_index`/`find_last`/`find_last_index`, which take a
// Python `Callable` for the exact same reason (only reachable from Python
// test code, never from a compiled template).
// ---------------------------------------------------------------------------

pub fn filter(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> JsValue {
    match recv.as_array() {
        Some(items) => JsValue::Array(items.iter().filter(|x| pred(x)).cloned().collect()),
        None => JsValue::Array(Vec::new()),
    }
}

pub fn every(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> bool {
    match recv.as_array() {
        Some(items) => items.iter().all(pred),
        None => true,
    }
}

pub fn some(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> bool {
    match recv.as_array() {
        Some(items) => items.iter().any(pred),
        None => false,
    }
}

pub fn find(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> JsValue {
    match recv.as_array() {
        Some(items) => items.iter().find(|x| pred(x)).cloned().unwrap_or(JsValue::Undefined),
        None => JsValue::Undefined,
    }
}

pub fn find_index(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> i64 {
    match recv.as_array() {
        Some(items) => items.iter().position(pred).map(|i| i as i64).unwrap_or(-1),
        None => -1,
    }
}

pub fn find_last(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> JsValue {
    match recv.as_array() {
        Some(items) => items.iter().rev().find(|x| pred(x)).cloned().unwrap_or(JsValue::Undefined),
        None => JsValue::Undefined,
    }
}

pub fn find_last_index(recv: &JsValue, pred: impl Fn(&JsValue) -> bool) -> i64 {
    match recv.as_array() {
        Some(items) => {
            for i in (0..items.len()).rev() {
                if pred(&items[i]) {
                    return i as i64;
                }
            }
            -1
        }
        None => -1,
    }
}

// ---------------------------------------------------------------------------
// RenderSession: session-scoped equivalent of Python's module globals
// (`_CONTEXT_STACKS`) plus the mutable per-render registries Perl/Python
// keep as dual-accessor instance state (`_scripts`, `_script_seen`,
// `_child_renderers`). `Arc<Mutex<...>>` per field (not one big mutex) so
// unrelated concerns don't contend; thread-safe for parallel `cargo test`.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct ChildRendererSpec {
    /// PascalCase component name the registry resolved this renderer by. A
    /// compiled template names its own scope id (`bf.client_root('<Name>')`),
    /// so this is informational for a host reading the registry.
    pub component_name: String,
    /// snake_case `.j2` template base name.
    pub template: String,
    /// Static ssrDefaults, RAW -- the FULL `{value, propName?, isRestProps?}`
    /// wrapper shape (or a bare value for a propName-less entry), exactly as
    /// `extractSsrDefaults` emits it. Resolved PER-CALL against the real
    /// caller props by [`crate::manifest::derive_stash_from_defaults`] inside
    /// `render_child` below -- NOT flattened at registration time (that was
    /// the #2524 production bug: flattening early, before the caller's props
    /// are known, discards `propName` and so can never resolve an aliased
    /// destructured prop's CALLER-facing key onto its local template var).
    /// Kept as `JsValue` (not `MjValue`) because `derive_stash_from_defaults`
    /// operates in the JSON-shaped `JsValue` domain; converted to `MjValue`
    /// only for the resolved OUTPUT (see `render_child`'s docstring on why
    /// child props otherwise stay `Value` end-to-end).
    pub ssr_defaults: JsValue,
    pub rest_props_name: Option<String>,
    pub param_names: Vec<String>,
}

#[derive(Debug)]
pub struct RenderSession {
    pub scripts: Mutex<Vec<String>>,
    pub script_seen: Mutex<HashSet<String>>,
    /// `<link rel="modulepreload">` hints, kept as their own list/dedup-set
    /// pair mirroring `scripts`/`script_seen` exactly -- see
    /// `register_preload`'s docstring. A preload URL and a script URL are
    /// never the same concern (preloads are the entry's TRANSITIVE deps,
    /// never the entry itself), so there is no cross-dedup between the two
    /// sets.
    pub preloads: Mutex<Vec<String>>,
    pub preload_seen: Mutex<HashSet<String>>,
    pub child_renderers: Mutex<HashMap<String, ChildRendererSpec>>,
    pub context_stacks: Mutex<HashMap<String, Vec<JsValue>>>,
    /// SSR-portal elements (#3119) -- an `ssrPortalOwnerScope`-flagged
    /// element's already-rendered markup, collected during render and
    /// emitted at the [`BfInstance::portals`] outlet instead of at its
    /// source position. Same "one `Mutex<Vec<String>>`, shared via the
    /// session's `Arc`" shape as `scripts` above -- every `BfInstance`
    /// clone in this render tree (root and every `render_child`
    /// descendant, at any depth) holds the SAME `Arc`, so a portal-owning
    /// element registered several levels deep is visible to the root's
    /// `portals()` call with no separate propagation step needed, exactly
    /// like `register_preload`'s docstring explains for `preloads`.
    pub portal_elements: Mutex<Vec<String>>,
    /// The build manifest `bf.island(...)` resolves component names and
    /// `ssrDefaults` against (see [`RenderSession::set_manifest`]), and
    /// whether its child renderers are registered on this session yet.
    manifest: Mutex<Option<Arc<JsValue>>>,
    manifest_children_registered: Mutex<bool>,
    /// The request's raw query string, seeded into each island as its
    /// `searchParams` reader (see [`RenderSession::set_request_query`]).
    request_query: Mutex<String>,
    /// The `Name_xxxxxx` id bases this render has minted (spec/scope-ids.md,
    /// "Occurrence number"): one set per render of one response, shared by
    /// every instance of it through the session's `Arc`. A new session starts
    /// empty, so a render never sees another's mints.
    used: Mutex<HashSet<String>>,
}

impl RenderSession {
    pub fn new() -> Arc<RenderSession> {
        Arc::new(RenderSession {
            scripts: Mutex::new(Vec::new()),
            script_seen: Mutex::new(HashSet::new()),
            preloads: Mutex::new(Vec::new()),
            preload_seen: Mutex::new(HashSet::new()),
            child_renderers: Mutex::new(HashMap::new()),
            context_stacks: Mutex::new(HashMap::new()),
            portal_elements: Mutex::new(Vec::new()),
            manifest: Mutex::new(None),
            manifest_children_registered: Mutex::new(false),
            request_query: Mutex::new(String::new()),
            used: Mutex::new(HashSet::new()),
        })
    }

    /// Give this request's islands the build manifest (`load_manifest`'s
    /// result, shared across requests through the `Arc`), so
    /// `bf.island(name, props)` resolves `name` to its template and seeds
    /// its `ssrDefaults`.
    pub fn set_manifest(&self, manifest: Arc<JsValue>) {
        *self.manifest.lock().unwrap() = Some(manifest);
    }

    /// The request's raw query string, which `bf.island(...)` seeds as each
    /// island's `searchParams` reader.
    pub fn set_request_query(&self, query: impl Into<String>) {
        *self.request_query.lock().unwrap() = query.into();
    }

    pub fn register_child_renderer(&self, key: String, spec: ChildRendererSpec) {
        self.child_renderers.lock().unwrap().insert(key, spec);
    }

    /// Read back the FULL accumulated SSR-portal element list for this
    /// session (#3119) -- portal elements are session-level state (shared
    /// by every island rendered against it, exactly like `scripts` above),
    /// so this can be called directly on the `Arc<RenderSession>` a route
    /// handler already holds, with no `BfInstance` needed (unlike
    /// `scripts_html`'s `BfInstance::root(...).scripts()` workaround in
    /// `render.rs`, added before this method existed).
    pub fn portals(&self) -> String {
        self.portal_elements.lock().unwrap().join("\n")
    }

    /// Mint the scope id of a ROOT instance in the document unit: a component
    /// nothing compiled placed (spec/scope-ids.md "Positions"). The id is
    /// `Name_` + 6 base36 characters of the hash of the name, the empty call
    /// path and the occurrence number; the session's used-set advances the
    /// occurrence number, so roots of one name get their ids in the order they
    /// are minted, which is render order. Two renders of one page therefore
    /// give the same ids, and a new session starts again from an empty set.
    ///
    /// A compiled component's template does this itself (`bf.client_root`),
    /// so a host that renders through templates never calls it. It is for a
    /// host that writes a root's markup by hand, and it replaces the removed
    /// `next_rand_hex6`, which no id can be derived from.
    pub fn mint_root(&self, name: &str) -> String {
        let position = ScopePosition::Root { unit: ScopeUnit::Document, path: String::new(), async_ordinals: Vec::new() };
        mint_scope_id(&mut self.used.lock().unwrap(), name, &position)
    }
}

// ---------------------------------------------------------------------------
// BfInstance: the template-facing `bf` object.
// ---------------------------------------------------------------------------

/// What the compiled call that rendered an instance told the runtime about
/// where it sits (`BfInstance::child_of`): the host's scope and the slot the
/// call is mounted at, the row path of the loops around the call, the unit
/// the call is written in and the unit of the component that wrote it, and
/// the props that cannot reach an independent root. The instance's own
/// template then settles its scope id from this (`client_root`).
#[derive(Debug, Clone)]
struct CallRecv {
    /// The slot the call is mounted at in its host; `None` for a call with no slot.
    slot: Option<String>,
    /// The host's scope id.
    host_scope: String,
    /// What a child that takes its host's position is placed by: the host's
    /// scope id with the slot appended (`Host_ab12cd_s1`), else the host's own.
    scope: String,
    /// The call is the root of a loop row: it mints its own id below `scope`.
    row_root: bool,
    /// The row path of the loops around the call since the host minted.
    row: String,
    /// The unit the call is written in or opens: where the child renders.
    unit: ScopeUnit,
    /// The unit of the component whose template made the call.
    caller_unit: ScopeUnit,
    /// A server component's template made the call (`render_from_server`).
    from_server: bool,
    /// The props the compiler found cannot cross a unit, with the reason.
    unsendable: Vec<(String, String)>,
    /// The props the caller wrote as a function: the call put a `CallbackMark`
    /// where it wrote each, and the ordered prop fold left it in force.
    callbacks: Vec<String>,
    /// The props whose value is a function a host handed the template.
    host_functions: Vec<String>,
}

/// How an instance entered its scope: the component name and kind, and the
/// instance as it was before, so `BfInstance::root_unit` can settle it again
/// in another unit from the same call.
#[derive(Debug, Clone)]
struct ScopeEntry {
    name: String,
    interactive: bool,
    before: Box<BfInstance>,
}

#[derive(Debug, Clone)]
pub struct BfInstance {
    pub session: Arc<RenderSession>,
    /// The instance's `bf-s`. Empty until its template enters its scope
    /// (`bf.client_root` / `bf.server_root`), which mints it from where it
    /// renders (spec/scope-ids.md); never set by a host.
    pub scope_id: String,
    pub is_child: bool,
    pub bf_parent: Option<String>,
    pub bf_mount: Option<String>,
    pub props: Option<JsValue>,
    pub data_key: Option<JsValue>,
    /// The keys this instance's caller passed, recorded by `render_child`
    /// for a child; `None` for a root, whose caller's keys are `props`'s.
    /// See [`BfInstance::passed`].
    pub caller_keys: Option<BTreeSet<String>>,
    /// The props of the call that rendered this instance (`render_child` /
    /// `render_from_server`), as the instance's `bf-p` carries them when it
    /// is an independent root: the caller's values, without captured JSX.
    /// `None` for an instance no call rendered. See [`BfInstance::client_root`].
    pub island_props: Option<Arc<BTreeMap<String, MjValue>>>,
    /// Whether a server component rendered on this instance names its
    /// host. True below a `"use client"` component, at any depth: a client
    /// component's template (`render_child`) links what it renders, and a
    /// server component's (`render_from_server`) passes on its own link.
    /// See [`BfInstance::hydration_attrs`].
    pub linked: bool,
    /// What the compiled call told this instance; `None` for a root, which
    /// nothing compiled placed (a page's own component, an island).
    recv: Option<Arc<CallRecv>>,
    /// The unit this instance renders in: its root element's own, else the
    /// one it was called in. Its children compare theirs with it.
    unit: ScopeUnit,
    /// The row path this instance passes to the calls it makes: the one it
    /// received when it took its host's scope, else empty.
    row_base: String,
    /// The texts of the keys of the loop rows being rendered, outermost first
    /// (`row_push` / `row_pop`). Shared by every clone of one instance.
    row_keys: Arc<Mutex<Vec<String>>>,
    /// `bf-call` of an independent root: the id its host would have given it.
    call_site: Option<String>,
    /// Set once the template entered its scope.
    entry: Option<Arc<ScopeEntry>>,
}

impl BfInstance {
    /// The instance a host renders a page's own component with: the `bf` of
    /// its template. It has no scope id yet; the component's template mints
    /// it as its first statement (`bf.client_root`), from the component's name
    /// and an empty call path, and the session's used-set tells two roots of
    /// one name apart in render order (spec/scope-ids.md "Positions"). There
    /// is no host input for an id: the runtime always mints.
    pub fn root(session: Arc<RenderSession>) -> BfInstance {
        BfInstance {
            session,
            scope_id: String::new(),
            is_child: false,
            bf_parent: None,
            bf_mount: None,
            props: None,
            data_key: None,
            caller_keys: None,
            island_props: None,
            linked: false,
            recv: None,
            unit: ScopeUnit::Document,
            row_base: String::new(),
            row_keys: Arc::new(Mutex::new(Vec::new())),
            call_site: None,
            entry: None,
        }
    }

    /// A root with the scope id a test pins. Conformance fixtures that spell
    /// their root `<Name>_test` render through this; a production host has no
    /// use for it (the runtime always mints), and `bf-render` is its only caller.
    #[doc(hidden)]
    pub fn pin_scope_id(mut self, scope_id: impl Into<String>) -> BfInstance {
        self.scope_id = scope_id.into();
        self
    }

    /// Whether this component's caller passed the prop `name`, even as
    /// `none`: JS's `name in props`, which a template can't ask of its vars
    /// (every declared prop is seeded, so an omitted one reads as its
    /// default or `undefined`, as a present `undefined` one does). A
    /// `{...props}` spread onto a child carries a param only when this is
    /// true. The keys are those `render_child` recorded for a child and
    /// `props` for the root; with neither recorded (a root rendered without
    /// props), `fallback`, the template's own `is defined` test, decides.
    fn passed(&self, name: &str, fallback: bool) -> bool {
        if let Some(keys) = &self.caller_keys {
            return keys.contains(name);
        }
        match self.props.as_ref().and_then(|p| p.as_object()) {
            Some(map) => map.contains_key(name),
            None => fallback,
        }
    }

    pub fn as_mj_value(&self) -> MjValue {
        MjValue::from_object(self.clone())
    }

    fn scope_attr(&self) -> String {
        self.scope_id.clone()
    }

    /// A server component's template passes `hydratable = false`: it is
    /// never a root (no `bf-r`), and it names its host only below a
    /// `"use client"` component, at any depth. Its scope id then starts
    /// with that component's id, and `bf-h` is what keeps the hydration
    /// walk from resolving it as a second instance of that component.
    /// With no client component above it, it has no host (#4100).
    fn hydration_attrs(&self, hydratable: bool) -> String {
        let mut parts = Vec::new();
        let (host, mount) = self.host_link(hydratable);
        if let Some(host) = host {
            parts.push(format!("bf-h=\"{}\"", host.replace('"', "&quot;")));
        }
        if let Some(mount) = mount {
            parts.push(format!("bf-m=\"{}\"", mount.replace('"', "&quot;")));
        }
        // An independent root names the call site its host would have given it.
        if let Some(site) = self.call_site.as_ref().filter(|site| hydratable && !site.is_empty()) {
            parts.push(format!("bf-call=\"{}\"", site.replace('"', "&quot;")));
        }
        if hydratable && !self.is_child {
            parts.push("bf-r=\"\"".to_string());
        }
        parts.join(" ")
    }

    /// The `(host, slot)` this render names. None for a server component
    /// (`hydratable = false`) with no `"use client"` component above it:
    /// its scope id does not start with a client component's.
    fn host_link(&self, hydratable: bool) -> (Option<&String>, Option<&String>) {
        if !hydratable && !self.linked {
            return (None, None);
        }
        (self.bf_parent.as_ref(), self.bf_mount.as_ref())
    }

    fn data_key_attr(&self) -> String {
        match &self.data_key {
            None => String::new(),
            Some(k) if k.is_nullish() => String::new(),
            Some(k) => {
                let k_str = js_string(k).replace('&', "&amp;").replace('"', "&quot;");
                format!(" data-key=\"{k_str}\"")
            }
        }
    }

    fn props_is_empty(&self) -> bool {
        match &self.props {
            None => true,
            Some(p) => p.as_object().map(|m| m.is_empty()).unwrap_or(false),
        }
    }

    fn props_attr(&self) -> String {
        if self.props_is_empty() {
            return String::new();
        }
        // The JSON must be attribute-escaped: a raw `'` inside a string value
        // (e.g. a blog paragraph) terminates the single-quoted attribute and
        // truncates the hydration payload. The browser entity-decodes the
        // attribute value, so the client's JSON.parse sees the original text.
        let j = escape_html_chars(&backend_minijinja::encode_json(self.props.as_ref().unwrap()));
        format!(" bf-p='{j}'")
    }

    /// See spec/compiler.md "Slot identity" for the comment-scope wire
    /// format. A server component's template passes `hydratable = false`:
    /// its comment never carries props, and it names its host only below
    /// a `"use client"` component (see `hydration_attrs`). `<`
    /// and `>` in the JSON are written as `\u003c` / `\u003e`: nothing is
    /// decoded inside an HTML comment, and a value holding `-->` would end
    /// it.
    fn scope_comment(&self, hydratable: bool) -> String {
        let mut host_segment = String::new();
        let (host, mount) = self.host_link(hydratable);
        if let Some(host) = host {
            host_segment = format!("|h={}|m={}", host, mount.cloned().unwrap_or_default());
        }
        let mut props_json = String::new();
        if hydratable && !self.props_is_empty() {
            let json = backend_minijinja::encode_json(self.props.as_ref().unwrap());
            props_json = format!("|{}", json.replace('<', "\\u003c").replace('>', "\\u003e"));
        }
        format!("<!--bf-scope:{}{host_segment}{props_json}-->", self.scope_id)
    }

    /// Paired end marker for `scope_comment`, emitted after the fragment's
    /// last top-level node. No host/props segments -- the client only needs
    /// the scope id to close the boundary (#2289).
    fn scope_comment_end(&self) -> String {
        format!("<!--bf-/scope:{}-->", self.scope_id)
    }

    fn provide_context(&self, name: &str, value: JsValue) {
        self.session.context_stacks.lock().unwrap().entry(name.to_string()).or_default().push(value);
    }

    fn revoke_context(&self, name: &str) {
        if let Some(stack) = self.session.context_stacks.lock().unwrap().get_mut(name) {
            stack.pop();
        }
    }

    fn use_context(&self, name: &str, default: JsValue) -> JsValue {
        self.session.context_stacks.lock().unwrap().get(name).and_then(|s| s.last()).cloned().unwrap_or(default)
    }

    fn register_script(&self, path: &str) {
        let mut seen = self.session.script_seen.lock().unwrap();
        if seen.contains(path) {
            return;
        }
        seen.insert(path.to_string());
        self.session.scripts.lock().unwrap().push(path.to_string());
    }

    /// Register a `<link rel="modulepreload">` hint (a component's resolved
    /// TRANSITIVE-chunk preload URL, per `AdapterGenerateOptions.
    /// preloadAssets`) into the SAME session every `BfInstance` clone in
    /// this render tree shares (`Arc<RenderSession>` -- see the struct
    /// docstring), exactly mirroring `register_script` above. Because every
    /// clone (root, and every child minted by `render_child`) holds the
    /// SAME `Arc`, a preload registered three levels deep is visible to the
    /// root's `scripts()` call with no separate propagation step needed --
    /// unlike the PHP/Python ports, which mutate per-instance state and
    /// must explicitly re-seed each child's collector from the parent's.
    fn register_preload(&self, path: &str) {
        let mut seen = self.session.preload_seen.lock().unwrap();
        if seen.contains(path) {
            return;
        }
        seen.insert(path.to_string());
        self.session.preloads.lock().unwrap().push(path.to_string());
    }

    /// `pub` (beyond the `"scripts"` `call_method` dispatch below) so a
    /// production host can read back the accumulated `<link>`/`<script>`
    /// tags AFTER rendering, to splice into its own page layout (mirrors
    /// Python integrations' `bf.scripts()` call in their layout helper, e.g.
    /// `integrations/flask/app.py`'s `layout(..., scripts=bf.scripts())`).
    ///
    /// Preload hints are emitted FIRST, ahead of every `<script
    /// type="module">` tag -- a hint that arrives after the script it
    /// describes is useless. Preloads carry no execution-order constraint
    /// the way scripts do (they are just hints, not code that runs), so
    /// registration order is emitted as-is.
    pub fn scripts(&self) -> String {
        let preload_tags = self
            .session
            .preloads
            .lock()
            .unwrap()
            .iter()
            .map(|p| format!("<link rel=\"modulepreload\" crossorigin href=\"{p}\">"))
            .collect::<Vec<_>>();
        let script_tags = self
            .session
            .scripts
            .lock()
            .unwrap()
            .iter()
            .map(|p| format!("<script type=\"module\" src=\"{p}\"></script>"))
            .collect::<Vec<_>>();
        preload_tags.into_iter().chain(script_tags).collect::<Vec<_>>().join("\n")
    }

    /// Collects an `ssrPortalOwnerScope`-flagged element's already-
    /// rendered, fully-evaluated markup so it can be emitted at
    /// [`BfInstance::portals`]'s outlet near `</body>` instead of at its
    /// source position (#3119). `content` already carries its own `bf-po`
    /// attribute (stamped directly on its own tag by the compiler,
    /// matching exactly what the client `createPortal(el, document.body,
    /// { ownerScope })` stamps onto the SAME element at hydrate time), so
    /// unlike a hypothetical "wrap arbitrary children" collector this
    /// appends `content` UNWRAPPED -- no extra `bf-pi`/`bf-po` container
    /// element, which would diverge from what the client stamps directly
    /// onto the element itself.
    fn register_portal_element(&self, content: &str) {
        self.session.portal_elements.lock().unwrap().push(content.to_string());
    }

    /// Emits every collected SSR-portal element, in registration order.
    /// Place `{{ bf.portals() | safe }}` once near `</body>` in the app's
    /// own layout -- mirrors [`Self::scripts`] above (same "collect during
    /// render, emit at a single outlet" shape) and the Hono reference
    /// adapter's `<BfPortals />`.
    pub fn portals(&self) -> String {
        self.session.portals()
    }

    /// Renderer contract (#1897): invoked from a template as
    /// `bf.render_child(name, {...})` (dict-literal form -- Jinja/minijinja
    /// can't splat a dict into positional/kwargs args) or
    /// `bf.render_child(name)` for a childless invocation. Keyword mangling
    /// happens HERE, before rest-bag routing / `key` popping --
    /// mirrors `runtime.py`'s `render_child` docstring: this is the ONE
    /// place a caller's raw prop keys become template-variable-safe names.
    ///
    /// `props` (and everything derived from it -- the rest bag, the merged
    /// `vars` handed to the child template) stays `minijinja::Value`
    /// end-to-end, all the way through to `render_named_from_state_values`.
    /// This mirrors the Python runtime, where `render_child` passes its
    /// `dict` straight through untouched: a JSX children capture
    /// (`{% set cap %}...{% endset %}`) is a SAFE `Value`, and routing it
    /// through the `JsValue` domain (which has no safe/unsafe distinction)
    /// would silently strip that flag, double-escaping the child's HTML.
    /// The lone exception is `data_key` (`key` prop), converted to
    /// `JsValue` right at the point it's extracted -- `data_key_attr`
    /// genuinely needs `js_string` JS-stringification semantics for a
    /// scalar attribute value, not safe-value semantics.
    pub fn render_child(&self, state: &State, name: &str, props: BTreeMap<String, MjValue>) -> Result<String, Error> {
        self.render_child_as(state, name, props, None, false)
    }

    /// `render_child` as the template of a component without `"use client"`
    /// calls it (#4100). Such a component never runs in the browser, so
    /// nothing will hydrate the child on its behalf: a `"use client"` child
    /// becomes a hydration root of its own, carrying the props of this call
    /// (see [`BfInstance::client_root`]). A child that is itself a server
    /// component renders as with `render_child`.
    pub fn render_from_server(&self, state: &State, name: &str, props: BTreeMap<String, MjValue>) -> Result<String, Error> {
        self.render_child_as(state, name, props, None, true)
    }

    // -----------------------------------------------------------------
    // Scope ids (spec/scope-ids.md)
    // -----------------------------------------------------------------
    //
    // Every compiled template starts with `client_root` (a `"use client"`
    // component) or `server_root` (a component without the directive), which
    // settle the instance's scope id from where it renders and return the
    // instance the rest of the template renders with (the template rebinds
    // `bf` to it):
    //
    //   * a CHILD (`child_of`: a compiled parent called it): the id the parent
    //     gave it when that id belongs to the instance's own unit, else an id
    //     minted from the parent's slot scope, the row path of the loops
    //     around the call, and the name;
    //   * a ROOT (nothing compiled placed it: the page's own component, an
    //     `island`): minted from its name and an EMPTY call path. A template
    //     runtime cannot track the sibling ordinals a hand-written tree has, so
    //     (spec "Positions") roots of one name are told apart by the
    //     occurrence number alone, which follows render order. Template
    //     rendering is synchronous, so render order is source order.
    //
    // There is no host input for a scope id: the runtime always mints.

    /// The instance a `"use client"` component's template renders with; the
    /// template rebinds `bf` to it first thing, after its seeds. `own` is the
    /// unit its root element opens (`region_unit` / `permanent_unit`), if any.
    ///
    /// An instance that renders in another unit than the component that
    /// called it (a child written inside a `<Region>` or a permanent node of
    /// its host, or whose root opens one), or that a server component's
    /// template renders, is an independent root: it initializes itself, so it
    /// carries no host link, a root marker, its own `bf-p` (the props of the
    /// call, as the caller passed them) and, when its host is another client
    /// component, `bf-call` naming the call site. A function, a signal or a
    /// memo among its props is an error ([`BfInstance::render_child`] says
    /// which can reach here). Rendered any other way (a page root, an island,
    /// a child of a `"use client"` component in its host's unit) it only gets
    /// its id.
    pub fn client_root(&self, name: &str, own: Option<ScopeUnit>) -> Result<BfInstance, Error> {
        if self.entry.is_some() {
            return Ok(self.clone());
        }
        self.enter(name, true, own)
    }

    /// `client_root` for the template of a component without `"use client"`:
    /// such a component takes its host's scope instead of minting its own,
    /// unless it renders in another unit than its host (its root element opens
    /// one) or nothing placed it. Never a hydration root.
    pub fn server_root(&self, name: &str, own: Option<ScopeUnit>) -> Result<BfInstance, Error> {
        if self.entry.is_some() {
            return Ok(self.clone());
        }
        self.enter(name, false, own)
    }

    /// The same instance named again in `own`, for a component whose root
    /// branches open different units (`IRMetadata.scopeUnits.rootVaries`): the
    /// root element that renders names its unit. The id named for the
    /// context's unit stays reserved in the session's used-set and is not
    /// emitted, even when the root names the very unit the context is in (the
    /// reference mints twice there too, so the id emitted is the second
    /// occurrence). A `None` (a key that came out empty) keeps the instance as it is.
    pub fn root_unit(&self, own: Option<ScopeUnit>) -> Result<BfInstance, Error> {
        let (Some(own), Some(entry)) = (own, &self.entry) else {
            return Ok(self.clone());
        };
        let mut again = (*entry.before).clone();
        again.row_keys = Arc::clone(&self.row_keys);
        again.enter(&entry.name, entry.interactive, Some(own))
    }

    fn mint(&self, name: &str, position: ScopePosition) -> String {
        mint_scope_id(&mut self.session.used.lock().unwrap(), name, &position)
    }

    /// Settle this instance's unit and scope id; the instance it returns also
    /// carries what an independent root writes (no host link, its own props,
    /// `bf-call`).
    fn enter(&self, name: &str, interactive: bool, own: Option<ScopeUnit>) -> Result<BfInstance, Error> {
        let mut inst = self.clone();
        let unit = own.or_else(|| self.recv.as_ref().map(|r| r.unit.clone())).unwrap_or(ScopeUnit::Document);
        inst.unit = unit.clone();
        inst.entry = Some(Arc::new(ScopeEntry { name: name.to_string(), interactive, before: Box::new(self.clone()) }));
        let Some(recv) = self.recv.clone() else {
            // Nothing compiled placed it. A scope id a test pinned stays;
            // otherwise the runtime mints a root.
            if inst.scope_id.is_empty() {
                inst.scope_id = self.mint(name, ScopePosition::Root { unit, path: String::new(), async_ordinals: Vec::new() });
            }
            return Ok(inst);
        };
        let crossed = unit_tag(&recv.caller_unit) != unit_tag(&unit);
        // A call with a slot is mounted there: a `"use client"` host
        // initializes it (`initChild`), so it is hosted unless it crosses a
        // unit, is the root of a loop row of its own, or its host is a server
        // component, which runs no init (`render_from_server`).
        let adopts = !crossed && recv.slot.is_some() && (!interactive || (!recv.row_root && !recv.from_server));
        let independent = interactive && (crossed || recv.from_server);
        if adopts {
            inst.scope_id = recv.scope.clone();
            inst.row_base = recv.row.clone();
        } else {
            let position = ScopePosition::Child { unit: unit.clone(), parent: recv.scope.clone(), row: recv.row.clone(), async_ordinals: Vec::new() };
            inst.scope_id = self.mint(name, position);
            inst.row_base = String::new();
        }
        inst.is_child = !independent;
        let linked_to_host = recv.slot.is_some() && !crossed && !independent;
        inst.bf_parent = linked_to_host.then(|| recv.host_scope.clone());
        inst.bf_mount = recv.slot.clone().filter(|_| linked_to_host);
        inst.call_site = None;
        if !independent {
            return Ok(inst);
        }
        // The props of the call, as the caller passed them.
        if let Some(props) = &self.island_props {
            inst.props = Some(island_props_to_js(props));
        }
        inst.linked = false;
        if crossed {
            inst.call_site = Some(recv.scope.clone());
            refuse_unsendable(name, &unit, &recv)?;
        }
        Ok(inst)
    }

    /// Called at the start of a loop row that renders a component call: `key`
    /// (the row's key, else its index) joins the row path of the calls inside.
    /// A key that is not a string or an integer is stringified as JS
    /// `String()` does; a non-finite number is refused.
    fn row_push(&self, key: &JsValue) -> Result<(), Error> {
        let text = row_key_text(key).map_err(|msg| Error::new(ErrorKind::InvalidOperation, msg))?;
        self.row_keys.lock().unwrap().push(text);
        Ok(())
    }

    /// Called at the end of the row `row_push` began.
    fn row_pop(&self) {
        self.row_keys.lock().unwrap().pop();
    }

    /// The row path of the loops around the code being rendered: the path the
    /// instance received when it took its host's scope, extended by the key of
    /// each row being rendered.
    fn row_path(&self) -> String {
        let mut path = self.row_base.clone();
        for key in self.row_keys.lock().unwrap().iter() {
            row_path_push(&mut path, key);
        }
        path
    }

    fn render_child_as(
        &self,
        state: &State,
        name: &str,
        props: BTreeMap<String, MjValue>,
        placement: Option<&MjValue>,
        from_server: bool,
    ) -> Result<String, Error> {
        let spec = {
            let renderers = self.session.child_renderers.lock().unwrap();
            renderers.get(name).cloned()
        }
        .ok_or_else(|| Error::new(ErrorKind::InvalidOperation, format!("No renderer registered for child component '{name}'")))?;

        // What the compiled call says about where it sits: its placement
        // argument, and the callback marks among its props.
        let call = take_call_keys(&props, placement);

        let caller_keys: BTreeSet<String> = props.keys().cloned().collect();
        let island_props = Some(island_props_of(&props));
        let mut map: BTreeMap<String, MjValue> = props.into_iter().map(|(k, v)| (mangle_ident(&k), v)).collect();

        // Rest-bag routing -- mirrors
        // packages/adapter-jinja/src/test-render.ts buildChildRenderers
        // (lines 331-413): a child that destructures a rest bag gets every
        // prop the child didn't explicitly declare routed into it.
        if let Some(rest_name) = &spec.rest_props_name {
            let rest_key = mangle_ident(rest_name);
            let mut keep: HashSet<String> = spec.param_names.iter().map(|p| mangle_ident(p)).collect();
            keep.insert(rest_key.clone());
            keep.insert("children".to_string());
            keep.insert(mangle_ident("key"));

            let mut rest_bag: BTreeMap<String, MjValue> = match map.remove(&rest_key) {
                Some(v) => mj_map_to_btreemap(&v),
                None => BTreeMap::new(),
            };
            let extra_keys: Vec<String> = map.keys().filter(|k| !keep.contains(*k)).cloned().collect();
            for k in extra_keys {
                if let Some(v) = map.remove(&k) {
                    rest_bag.insert(k, v);
                }
            }
            map.insert(rest_key, MjValue::from(rest_bag));
        }

        // JSX `key` (a reserved prop) -> data-key on the child's scope root
        // for keyed-loop reconciliation. `data_key_attr` needs JS
        // stringification semantics (`js_string`), not safe-value
        // semantics, so this is the one deliberate `JsValue` conversion
        // point in this method -- see the docstring above.
        let data_key = map.remove(&mangle_ident("key")).map(|v| mj_to_js(&v));

        let host_scope = self.scope_id.clone();
        let slot = call.slot.clone();
        let recv = CallRecv {
            scope: slot.as_ref().map_or_else(|| host_scope.clone(), |slot| format!("{host_scope}_{slot}")),
            slot,
            host_scope,
            row_root: call.row_root,
            row: self.row_path(),
            unit: call.unit.unwrap_or_else(|| self.unit.clone()),
            caller_unit: self.unit.clone(),
            from_server,
            unsendable: call.unsendable,
            callbacks: call.callbacks,
            host_functions: call.host_functions,
        };

        // The child's id is settled by its own template (`client_root` /
        // `server_root`), from `recv`.
        let child = BfInstance {
            session: Arc::clone(&self.session),
            scope_id: String::new(),
            is_child: true,
            bf_parent: None,
            bf_mount: None,
            props: None,
            data_key,
            caller_keys: Some(caller_keys),
            island_props,
            linked: !from_server || self.linked,
            recv: Some(Arc::new(recv)),
            unit: ScopeUnit::Document,
            row_base: String::new(),
            row_keys: Arc::new(Mutex::new(Vec::new())),
            call_site: None,
            entry: None,
        };

        // Seed template vars through `resolve_child_vars`, resolving each
        // entry's `propName` against the REAL (already-mangled) caller props
        // -- mirrors the Ruby/Python/PHP/Perl runtime ports'
        // `derive_vars_from_defaults` / `_derive_stash_from_defaults` (#2524
        // SSR half: a flat `{**_defaults, **child_props}` merge never
        // resolves an aliased destructured prop's CALLER-facing key (`n`)
        // onto its local template var (`count`) -- `spec.ssr_defaults` is
        // the FULL `{value, propName?, isRestProps?}` shape, not flattened,
        // so this resolution has something to read). Caller props still win
        // for any key resolution did NOT touch (an extraneous, undeclared
        // prop); `extra` wins for the keys it DOES resolve -- the same
        // `props.merge(extra)` order every other language port uses.
        //
        // Deliberately NOT `crate::manifest::derive_stash_from_defaults`
        // (the `JsValue`-only free function): that would round-trip every
        // caller prop through `mj_to_js`/`js_to_mj`, which has no safe/
        // unsafe distinction and silently strips a SAFE `Value`'s flag (a
        // JSX children capture, `bf.string(...)`'d markup) -- exactly the
        // "children lost their safe flag" bug this method's docstring
        // above warns about. `resolve_child_vars` stays in the `MjValue`
        // domain for every caller-supplied value; only the STATIC fallback
        // (`d.value`, from the manifest/generated payload, never JSX
        // content) goes through `js_to_mj`.
        let extra = resolve_child_vars(&spec.ssr_defaults, &map);
        let mut vars: BTreeMap<String, MjValue> = map;
        vars.extend(extra);

        let rendered = backend_minijinja::render_named_from_state_values(state, &spec.template, child.as_mj_value(), vars)?;
        // chomp: remove at most one trailing newline.
        Ok(rendered.strip_suffix('\n').map(str::to_string).unwrap_or(rendered))
    }
}

impl BfInstance {
    /// Render the compiled component `name` as a self-contained hydration
    /// root from a host template the app owns, and return its HTML:
    ///
    /// ```jinja
    /// {{ bf.island('LikeButton', {'id': 1, 'initial': 12}) }}
    /// ```
    ///
    /// Each call gives the island its own scope id (`<Name>_<suffix>`, minted
    /// from the session's used-set, so the ids of one render are distinct and
    /// a second render of the same page gives the same ones), records `props`
    /// for `bf-p` (so the client hydrates with the values
    /// the server rendered, including props no DOM attribute carries),
    /// seeds the component's `ssrDefaults` from the session's manifest for
    /// every template variable the caller did not pass, registers the
    /// manifest's child renderers once per session, and renders into the
    /// session's shared script / preload / portal collectors, so one
    /// `scripts()` / `portals()` in the layout emits each asset once.
    ///
    /// Without a manifest the template is `name` itself with no seeded
    /// defaults; with one, a name the manifest does not list is an error
    /// rather than a silently empty island.
    pub fn island(&self, state: &State, name: &str, props: BTreeMap<String, MjValue>) -> Result<String, Error> {
        let manifest = self.session.manifest.lock().unwrap().clone();
        let mut template = name.to_string();
        let mut ssr_defaults = JsValue::Object(BTreeMap::new());
        if let Some(manifest) = &manifest {
            let entry = crate::manifest::island_entry(manifest, name).ok_or_else(|| {
                Error::new(ErrorKind::InvalidOperation, format!("BarefootJS: island \"{name}\" is not a component in the build manifest"))
            })?;
            if let Some(marked) = entry.get("markedTemplate").and_then(|v| v.as_str()) {
                if !marked.is_empty() {
                    template = crate::manifest::strip_manifest_template_path(marked);
                }
            }
            if let Some(d) = entry.get("ssrDefaults") {
                ssr_defaults = d.clone();
            }
            let mut registered = self.session.manifest_children_registered.lock().unwrap();
            if !*registered {
                *registered = true;
                drop(registered);
                crate::manifest::register_components_from_manifest(&self.session, manifest, &HashMap::new());
                crate::manifest::register_manifest_components(&self.session, manifest);
            }
        }

        // The island is a root: nothing compiled placed it. Its template mints
        // its id (`client_root`) from the name and an empty call path, so two
        // islands of one name get their ids from the occurrence number, in the
        // order the host's template renders them.
        let js_props = JsValue::Object(props.iter().map(|(k, v)| (k.clone(), mj_to_js(v))).collect());
        let mut island = BfInstance::root(Arc::clone(&self.session));
        island.props = Some(js_props);

        let map: BTreeMap<String, MjValue> = props.into_iter().map(|(k, v)| (mangle_ident(&k), v)).collect();
        let extra = resolve_child_vars(&ssr_defaults, &map);
        let mut vars = map;
        vars.extend(extra);
        if !vars.contains_key("searchParams") {
            let query = self.session.request_query.lock().unwrap().clone();
            vars.insert("searchParams".to_string(), MjValue::from_object(crate::search_params::SearchParams::new(&query)));
        }

        let rendered = backend_minijinja::render_named_from_state_values(state, &template, island.as_mj_value(), vars)?;
        Ok(rendered.strip_suffix('\n').map(str::to_string).unwrap_or(rendered))
    }
}

/// `MjValue`-domain twin of [`crate::manifest::derive_stash_from_defaults`],
/// used by [`BfInstance::render_child`] so a caller-supplied prop value --
/// which may be a SAFE `Value` (a JSX children capture, `bf.string(...)`'d
/// markup) -- is used AS-IS when `propName` resolves it, never round-tripped
/// through the JSON-shaped `JsValue` domain (which has no safe/unsafe
/// distinction and would silently strip that flag, double-escaping the
/// child's HTML -- see `render_child`'s docstring). `ssr_defaults` is the
/// RAW (un-flattened) `{value, propName?, isRestProps?}` shape; `props` is
/// the caller's ALREADY-mangled prop map. Only the STATIC fallback
/// (`d.value`, from the manifest/generated payload, written only for a prop
/// with a default) goes through [`js_to_mj`]. Same seed as
/// [`crate::manifest::derive_stash_from_defaults`]: a present prop keeps its
/// value (`none` is JS `null`); an absent or undefined one takes its
/// default, or undefined when it has none (spec/js-undefined-value.md,
/// "Shared: the seed and the default"). Returns keys already mangled
/// (matching `props`'s own convention), ready to merge/overwrite directly.
fn resolve_child_vars(ssr_defaults: &JsValue, props: &BTreeMap<String, MjValue>) -> BTreeMap<String, MjValue> {
    let mut extra = BTreeMap::new();
    let defaults_map = match ssr_defaults.as_object() {
        Some(m) => m,
        None => return extra,
    };
    for (name, d) in defaults_map {
        let key = mangle_ident(name);
        let dm = match d.as_object() {
            Some(m) => m,
            None => {
                // Bare (non-object) entry -- used as-is, mirrors every other
                // port's `ref($d) eq 'HASH'` / `isinstance(d, dict)` guard.
                extra.insert(key, js_to_mj(&crate::manifest::decode_undefined(d.clone())));
                continue;
            }
        };
        let fallback = || js_to_mj(&crate::manifest::static_fallback(dm));
        if matches!(dm.get("isRestProps"), Some(JsValue::Bool(true))) {
            // The rest bag is already assembled (as a real `Value`, member
            // safe flags intact) under its own mangled key by the rest-bag
            // routing above -- prefer that live value over the static
            // fallback.
            let v = props.get(&key).cloned().unwrap_or_else(fallback);
            extra.insert(key, v);
            continue;
        }
        let prop_name = dm.get("propName").and_then(|v| v.as_str());
        let from_props = prop_name.and_then(|pn| props.get(&mangle_ident(pn)));
        let v = match from_props {
            // A present prop keeps its value; host `none` is JS `null`.
            Some(pv) if !pv.is_undefined() => pv.clone(),
            _ => fallback(),
        };
        extra.insert(key, v);
    }
    extra
}

// ---------------------------------------------------------------------------
// minijinja::Value <-> JsValue conversion. minijinja 2.x represents EVERY
// sequence/mapping as a `Object` (`ObjectRepr::Seq`/`Map`/`Iterable`) --
// there is no native array/map `ValueRepr` variant to match on -- so this
// goes through the public iteration API (`try_iter` / `get_item`) rather
// than any internal representation.
// ---------------------------------------------------------------------------

pub fn mj_to_js(v: &MjValue) -> JsValue {
    // A `JsDate`-wrapped native Date prop (see that struct's docstring)
    // isn't a Seq/Map/Iterable, so it would otherwise fall into the
    // catch-all `_ => JsValue::Null` below, silently losing the receiver
    // `date()` needs -- checked first, ahead of the generic `v.kind()`
    // dispatch.
    if let Some(d) = v.downcast_object_ref::<JsDate>() {
        return JsValue::Date(d.0);
    }
    match v.kind() {
        // minijinja's undefined (a var or key that was never set) is JS
        // `undefined`; its `none` is JS `null`.
        ValueKind::Undefined => JsValue::Undefined,
        ValueKind::None => JsValue::Null,
        ValueKind::Bool => JsValue::Bool(v.is_true()),
        // Preserves NaN/Infinity: minijinja's `F64` repr is a bare `f64`
        // with no finiteness constraint (unlike `serde_json::Value`, see
        // the `num` module docstring), and `f64::try_from` doesn't reject
        // non-finite values either.
        ValueKind::Number => JsValue::Number(f64::try_from(v.clone()).unwrap_or(f64::NAN)),
        ValueKind::String => JsValue::String(v.as_str().unwrap_or("").to_string()),
        ValueKind::Seq | ValueKind::Iterable => {
            let mut out = Vec::new();
            if let Ok(iter) = v.try_iter() {
                for item in iter {
                    out.push(mj_to_js(&item));
                }
            }
            JsValue::Array(out)
        }
        ValueKind::Map => {
            let mut out = BTreeMap::new();
            if let Ok(keys) = v.try_iter() {
                for key in keys {
                    if let Some(k) = key.as_str() {
                        if let Ok(val) = v.get_item(&key) {
                            out.insert(k.to_string(), mj_to_js(&val));
                        }
                    }
                }
            }
            JsValue::Object(out)
        }
        // Bytes / Plain / Invalid: never produced by JSON-sourced template
        // vars; not a JS-value shape.
        _ => JsValue::Null,
    }
}

/// Shallow-flatten a minijinja `Map`-kind `Value` into a `BTreeMap` of
/// (still-`Value`) entries, WITHOUT recursing through [`mj_to_js`] --
/// unlike [`mj_to_js`]'s `Map` branch, this keeps every entry's safe flag
/// (and any non-JSON-shaped `Object` value) intact. Used by `render_child`
/// to keep child props as `Value` end-to-end (see its docstring). Any
/// non-`Map`-kind input (e.g. the `None`/`Undefined` a childless/default-
/// less registration decodes to) yields an empty map, matching the
/// pre-port `.as_object().cloned().unwrap_or_default()` fallback.
pub fn mj_map_to_btreemap(v: &MjValue) -> BTreeMap<String, MjValue> {
    let mut out = BTreeMap::new();
    if v.kind() != ValueKind::Map {
        return out;
    }
    if let Ok(keys) = v.try_iter() {
        for key in keys {
            if let Some(k) = key.as_str() {
                if let Ok(val) = v.get_item(&key) {
                    out.insert(k.to_string(), val);
                }
            }
        }
    }
    out
}

pub fn js_to_mj(v: &JsValue) -> MjValue {
    match v {
        JsValue::Undefined => MjValue::UNDEFINED,
        JsValue::Null => MjValue::from(()),
        JsValue::Bool(b) => MjValue::from(*b),
        JsValue::Number(n) => MjValue::from(*n),
        JsValue::String(s) => MjValue::from(s.clone()),
        JsValue::Array(a) => MjValue::from(a.iter().map(js_to_mj).collect::<Vec<_>>()),
        JsValue::Object(o) => {
            let map: BTreeMap<String, MjValue> = o.iter().map(|(k, v)| (k.clone(), js_to_mj(v))).collect();
            MjValue::from(map)
        }
        JsValue::Date(ms) => MjValue::from_object(JsDate(*ms)),
    }
}

/// This runtime's own native "Date" value, wrapped as a minijinja
/// `Object` so a host can seed a template var with a real Date-typed
/// receiver instead of always going through `date()`'s ISO-8601-string
/// contract half (spec/template-helpers.md "date", #2274; mirrors the Go
/// runtime's `time.Time` / the Ruby runtime's `Time` as the "native"
/// receiver shape). Carries nothing but the epoch-ms integer
/// `JsValue::Date` already carries -- `mj_to_js`/`js_to_mj` above
/// round-trip it losslessly via `downcast_object_ref`/`from_object`.
#[derive(Debug)]
struct JsDate(i64);

impl Object for JsDate {
    fn repr(self: &Arc<Self>) -> ObjectRepr {
        ObjectRepr::Plain
    }

    // A JS `Date` object is always truthy, like every other object.
    fn is_true(self: &Arc<Self>) -> bool {
        true
    }

    fn render(self: &Arc<Self>, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result
    where
        Self: Sized + 'static,
    {
        // `toISOString` is the one Date->string shape this catalogue
        // defines (see `js_string`'s `JsValue::Date` arm); a bare
        // interpolation of a native Date value uses the same shape.
        write!(f, "{}", date::format_iso8601(self.0))
    }
}

/// Mark a plain string as HTML-structural markup, bypassing the custom
/// formatter's auto-escaping. Every genuinely markup-returning helper
/// below routes through this (mirrors the Python backend's `mark_raw` /
/// the template-side `| safe` filter the TS emitter still ALSO emits at
/// these call sites -- marking safe twice is idempotent, so this holds
/// regardless of whether the emitted template additionally applies
/// `| safe`).
fn safe(s: impl Into<String>) -> MjValue {
    MjValue::from_safe_string(s.into())
}

/// The text of a JSX child whose value is or may be an array: its items one
/// after another, nested arrays flattened, each printed as a child on its own
/// (nothing for null, undefined, a boolean or an object). Any other value
/// prints as `bf.string(bf.display(value))`. A safe string among the items (a
/// captured slot) keeps the result safe; `raw` escapes nothing, for
/// `raw_text`, which encodes the text of a `<style>` / `<script>` itself.
pub fn child_text(value: &MjValue, raw: bool) -> MjValue {
    if !is_list(value) {
        return match value.kind() {
            ValueKind::Bool => MjValue::from(""),
            ValueKind::String if value.is_safe() => value.clone(),
            _ => MjValue::from(js_string(&mj_to_js(value))),
        };
    }
    let mut items = Vec::new();
    collect_child_items(value, &mut items);
    if raw || !items.iter().any(MjValue::is_safe) {
        return MjValue::from(items.iter().map(|item| js_string(&mj_to_js(item))).collect::<String>());
    }
    safe(items.iter().map(|item| {
        let text = js_string(&mj_to_js(item));
        if item.is_safe() { text } else { escape_html_chars(&text) }
    }).collect::<String>())
}

fn is_list(value: &MjValue) -> bool {
    matches!(value.kind(), ValueKind::Seq | ValueKind::Iterable)
}

/// The values a JSX array child prints, nested arrays flattened, into `out`.
fn collect_child_items(list: &MjValue, out: &mut Vec<MjValue>) {
    let Ok(iter) = list.try_iter() else { return };
    for item in iter {
        if is_list(&item) {
            collect_child_items(&item, out);
        } else if matches!(item.kind(), ValueKind::String | ValueKind::Number) {
            out.push(item);
        }
    }
}

/// The text of a `<style>` / `<script>` element (`tag`). The HTML parser
/// decodes no character reference there, so the value is NOT HTML-escaped
/// (`a[href="x"]` must reach the CSS parser as written). Each `<` that could
/// begin markup (one followed by an ASCII letter, `/`, `!` or `?`) and each
/// `&` that could begin a character reference (one followed by an ASCII
/// letter or `#`) is rewritten instead, in a form CSS / JS reads back as the
/// same character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in
/// a `<script>`. That leaves no end tag, no `<!--` / `<script`, no tag and no
/// reference at all, so the text is the same both as raw text and where the
/// element lands in foreign content (inside an `<svg>`). Mirrors
/// `escapeRawText` in `@barefootjs/shared`. `text` is the element's whole
/// text, joined by the caller.
pub(crate) fn raw_text(tag: &str, text: &str) -> String {
    let style = tag == "style";
    let less_than = if style { "\\3c " } else { "\\u003c" };
    let ampersand = if style { "\\26 " } else { "\\u0026" };
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    // The backslashes directly before the current character. An odd run means
    // the last one already escapes it (`"\\<b"` is `<b`), so the escape
    // replaces that pair instead of following the backslash.
    let mut run = 0usize;
    while let Some(ch) = chars.next() {
        let next = chars.peek().copied();
        let opens_markup =
            ch == '<' && next.is_some_and(|c| c.is_ascii_alphabetic() || matches!(c, '/' | '!' | '?'));
        let opens_reference = ch == '&' && next.is_some_and(|c| c.is_ascii_alphabetic() || c == '#');
        if opens_markup || opens_reference {
            if run % 2 == 1 {
                out.pop();
            }
            out.push_str(if opens_markup { less_than } else { ampersand });
        } else {
            out.push(ch);
        }
        run = if ch == '\\' { run + 1 } else { 0 };
    }
    out
}

/// The props a call passed a child, as the child's `bf-p` carries them when it
/// is an independent root: the caller's values, without the render-only key
/// (`key`) and without captured JSX (`children`, a JSX-valued prop: a SAFE
/// value), which is markup already in the page and not data, without a
/// callback mark and without a function a host handed the template. The values stay as the engine holds
/// them (a shallow copy): only an independent root serializes them, in
/// [`BfInstance::client_root`], so a child that passes a large value on does
/// not pay for a conversion it never uses.
fn island_props_of(props: &BTreeMap<String, MjValue>) -> Arc<BTreeMap<String, MjValue>> {
    Arc::new(
        props
            .iter()
            .filter(|(k, v)| k.as_str() != "key" && !v.is_safe() && !is_function_value(v) && v.downcast_object_ref::<CallbackMark>().is_none())
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
    )
}

fn island_props_to_js(props: &BTreeMap<String, MjValue>) -> JsValue {
    JsValue::Object(props.iter().map(|(k, v)| (k.clone(), mj_to_js(v))).collect())
}

/// A scope unit as a template value: what `bf.region_unit(id)` and
/// `bf.permanent_unit(key)` return, and a compiled call passes as `unit`
/// and a template as the `own` of `client_root`.
#[derive(Debug)]
struct UnitValue(ScopeUnit);

impl Object for UnitValue {
    fn repr(self: &Arc<Self>) -> ObjectRepr {
        ObjectRepr::Plain
    }

    // A unit is a value to chain with `or` (the nearest that names itself
    // wins), so it is always present; the absent one is `none`.
    fn is_true(self: &Arc<Self>) -> bool {
        true
    }

    fn render(self: &Arc<Self>, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result
    where
        Self: Sized + 'static,
    {
        write!(f, "{}", describe_scope_unit(&self.0))
    }
}

/// The value a compiled call puts in the props at the place the caller wrote a
/// function (`onPick={() => {}}`). A template is given data, never a function,
/// so the call cannot pass the callback itself; passing this mark in its
/// position lets the ordered fold of the props (spreads included) decide
/// whether the function is still the effective value of the prop, exactly as
/// JSX does: a later spread that supplies the prop replaces the mark, a spread
/// before it does not. The mark stays among the child's props, so a wrapper that
/// forwards them hands it on, and the child refuses the functions when it renders as an independent root
/// across a unit (spec/scope-ids.md "Ownership across units").
#[derive(Debug)]
struct CallbackMark;

impl Object for CallbackMark {
    fn repr(self: &Arc<Self>) -> ObjectRepr {
        ObjectRepr::Plain
    }

    fn is_true(self: &Arc<Self>) -> bool {
        true
    }
}

/// The attribute text of a value (`false` is the text `false`; only
/// `undefined` and `null` omit the attribute): a unit's key is read the way
/// the router reads the attribute.
fn attr_text(v: &MjValue) -> String {
    if v.is_undefined() || v.is_none() {
        return String::new();
    }
    js_string(&mj_to_js(v))
}

fn unit_of(v: &MjValue) -> Option<ScopeUnit> {
    v.downcast_object_ref::<UnitValue>().map(|u| u.0.clone())
}

/// Whether a template value is a function a host handed it: a minijinja
/// callable (`Value::from_function`), which no JSON-shaped prop is. This
/// runtime's own plain objects (a date, a unit, a callback mark) are not.
fn is_function_value(v: &MjValue) -> bool {
    v.kind() == ValueKind::Plain
        && v.downcast_object_ref::<JsDate>().is_none()
        && v.downcast_object_ref::<UnitValue>().is_none()
        && v.downcast_object_ref::<CallbackMark>().is_none()
}

/// What a compiled call says about where it sits, from its placement
/// argument and its props ([`take_call_keys`]).
#[derive(Debug)]
struct CallKeys {
    /// `slot`: the slot of the caller the call is mounted at.
    slot: Option<String>,
    /// `own`: the call is the root of a loop row (it mints below its slot scope).
    row_root: bool,
    /// `unit`: the unit the call opens or is written in, when it shows one.
    unit: Option<ScopeUnit>,
    /// `unsendable`: the props the compiler found cannot cross a unit, with the reason.
    unsendable: Vec<(String, String)>,
    /// The props the caller wrote as a function that the ordered prop fold left in force.
    callbacks: Vec<String>,
    /// The props whose value is a function a host handed the template.
    host_functions: Vec<String>,
}

/// The reserved keys a compiled call adds to a child call's props for the
/// runtime, the callback marks and the function values, taken off `props` so
/// no renderer or template ever sees them. Never the child's own props.
fn take_call_keys(props: &BTreeMap<String, MjValue>, placement: Option<&MjValue>) -> CallKeys {
    let slot = placement_entry(placement, "slot").and_then(|v| v.as_str().map(str::to_string)).filter(|slot| !slot.is_empty());
    let row_root = placement_entry(placement, "own").is_some_and(|v| v.is_true());
    let unit = placement_entry(placement, "unit").and_then(|v| unit_of(&v));
    let unsendable = placement_entry(placement, "unsendable").map_or_else(Vec::new, |marked| {
        mj_map_to_btreemap(&marked).into_iter().map(|(name, why)| (name, why.as_str().unwrap_or("").to_string())).collect()
    });
    // The marks stay among the props: a wrapper that forwards its props
    // (`<Note {...props} />`) hands the mark on, so the callee that crosses a
    // unit sees the function the original caller wrote.
    let callbacks =
        props.iter().filter(|(_, v)| v.downcast_object_ref::<CallbackMark>().is_some()).map(|(k, _)| k.clone()).collect();
    let host_functions = props.iter().filter(|(_, v)| is_function_value(v)).map(|(k, _)| k.clone()).collect();
    CallKeys { slot, row_root, unit, unsendable, callbacks, host_functions }
}

/// One entry of the placement a compiled call passes next to its props
/// (`bf.render_child('Name', {props}, {slot, own, unit, unsendable})`). It is a
/// separate argument, never a key of the props, so a prop a component author
/// names `own` or `unit` is only ever a prop.
fn placement_entry(placement: Option<&MjValue>, key: &str) -> Option<MjValue> {
    placement?.get_item(&MjValue::from(key)).ok().filter(|v| !v.is_undefined())
}

/// An independent root takes props that can be serialized only: a signal, a
/// memo or a value read from one belongs to the host it would have been
/// linked to, and so does a function (spec/scope-ids.md "Ownership across
/// units"). A template receives data, never a function: the adapter drops
/// callback props from the call, so a marked `function` is refused only for a
/// prop the caller wrote as a function (a `CallbackMark` in its place, on every
/// call), or a function a host put among the props; the marks of any other
/// kind are refused as marked, since the value that arrives looks like plain
/// data. The compiler reports the crossings it can prove (BF121); this is for
/// what only a render can see, because nothing earlier can see a callee
/// compiled in another build.
fn refuse_unsendable(name: &str, unit: &ScopeUnit, recv: &CallRecv) -> Result<(), Error> {
    let mut refused: Vec<(String, String)> =
        recv.unsendable.iter().filter(|(prop, why)| why != "function" || recv.callbacks.contains(prop)).cloned().collect();
    // Written as a function by the caller (and not replaced by a later
    // spread), whether or not the compiler could tell the call crosses a unit
    // (a callee compiled elsewhere), or handed in by the host.
    for prop in recv.callbacks.iter().chain(recv.host_functions.iter()) {
        if !refused.iter().any(|(named, _)| named == prop) {
            refused.push((prop.clone(), "function".to_string()));
        }
    }
    if refused.is_empty() {
        return Ok(());
    }
    let host = recv.scope.find('_').filter(|cut| *cut > 0).map(|cut| &recv.scope[..cut]);
    let message = unsendable_crossing_message(name, &describe_scope_unit(unit), host, &refused);
    Err(Error::new(ErrorKind::InvalidOperation, format!("[barefootjs] {message}")))
}

impl Object for BfInstance {
    fn call_method(self: &Arc<Self>, state: &State<'_, '_>, method: &str, args: &[MjValue]) -> Result<MjValue, Error> {
        // render_child needs special argument handling (dict-literal
        // positional form OR kwargs form -- see its docstring) and access
        // to `state` for re-entrant template rendering, so it's dispatched
        // before the generic per-arg conversion below. Crucially, its props
        // MUST stay `minijinja::Value` end-to-end here (never routed through
        // `mj_to_js`/`JsValue`): a JSX-children capture (`{% set cap %}...
        // {% endset %}`) is a SAFE minijinja Value, and `JsValue` has no
        // safe/unsafe distinction, so converting through it would silently
        // strip the safe flag and cause the child to double-escape its
        // children (verified regression). See `render_child`'s docstring.
        if method == "island" {
            let name = args
                .first()
                .and_then(|v| v.as_str())
                .ok_or_else(|| Error::new(ErrorKind::MissingArgument, "island requires a component name"))?
                .to_string();
            let rest = args.get(1..).unwrap_or(&[]);
            let (positional, kwargs): (&[MjValue], Kwargs) = from_args(rest)?;
            let props: BTreeMap<String, MjValue> = if let Some(first) = positional.first() {
                mj_map_to_btreemap(first)
            } else {
                let keys: Vec<String> = kwargs.args().map(str::to_string).collect();
                let mut map = BTreeMap::new();
                for k in keys {
                    let v: MjValue = kwargs.get(&k)?;
                    map.insert(k, v);
                }
                map
            };
            let html = self.island(state, &name, props)?;
            return Ok(safe(html));
        }
        // Scope ids (spec/scope-ids.md). Dispatched before the generic
        // per-arg conversion: a unit is an object `mj_to_js` has no shape for.
        match method {
            "client_root" | "server_root" => {
                let name = args
                    .first()
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| Error::new(ErrorKind::MissingArgument, format!("{method} requires a component name")))?;
                let own = args.get(1).and_then(unit_of);
                let entered = if method == "client_root" { self.client_root(name, own)? } else { self.server_root(name, own)? };
                return Ok(entered.as_mj_value());
            }
            "root_unit" => return Ok(self.root_unit(args.first().and_then(unit_of))?.as_mj_value()),
            "region_unit" => {
                let id = attr_text(args.first().unwrap_or(&MjValue::UNDEFINED));
                return Ok(MjValue::from_object(UnitValue(ScopeUnit::Region(id))));
            }
            "permanent_unit" => {
                let marker = attr_text(args.first().unwrap_or(&MjValue::UNDEFINED));
                let id = attr_text(args.get(1).unwrap_or(&MjValue::UNDEFINED));
                return Ok(permanent_key_of(&marker, &id)
                    .map_or_else(|| MjValue::from(()), |key| MjValue::from_object(UnitValue(ScopeUnit::Permanent(key)))));
            }
            "row_push" => {
                self.row_push(&mj_to_js(args.first().unwrap_or(&MjValue::UNDEFINED)))?;
                return Ok(MjValue::from(""));
            }
            "row_pop" => {
                self.row_pop();
                return Ok(MjValue::from(""));
            }
            "callback_mark" => return Ok(MjValue::from_object(CallbackMark)),
            _ => {}
        }
        if method == "render_child" || method == "render_from_server" {
            let name = args
                .first()
                .and_then(|v| v.as_str())
                .ok_or_else(|| Error::new(ErrorKind::MissingArgument, "render_child requires a name"))?
                .to_string();
            let rest = args.get(1..).unwrap_or(&[]);
            let (positional, kwargs): (&[MjValue], Kwargs) = from_args(rest)?;
            let props: BTreeMap<String, MjValue> = if let Some(first) = positional.first() {
                mj_map_to_btreemap(first)
            } else {
                let keys: Vec<String> = kwargs.args().map(str::to_string).collect();
                let mut map = BTreeMap::new();
                for k in keys {
                    let v: MjValue = kwargs.get(&k)?;
                    map.insert(k, v);
                }
                map
            };
            // The third argument is where the compiled call says it sits.
            let placement = positional.get(1);
            let html = self.render_child_as(state, &name, props, placement, method == "render_from_server")?;
            return Ok(safe(html));
        }

        // `bf.string` mirrors the Python runtime's `js_string`: a `str`
        // input is returned AS-IS (a `Markup`/safe input stays safe). Every
        // other helper below intentionally builds a fresh plain `MjValue`
        // (matches Python, where only `js_string` has this passthrough), so
        // this is special-cased here, before the generic per-arg `mj_to_js`
        // conversion would strip the safe flag off a safe string argument.
        if method == "string" {
            if let Some(first) = args.first() {
                if first.is_safe() && first.kind() == ValueKind::String {
                    return Ok(first.clone());
                }
            }
            let js_args: Vec<JsValue> = args.iter().map(mj_to_js).collect();
            return Ok(MjValue::from(js_string(arg(&js_args, 0))));
        }

        // A JSX text child's value (#3824 step 5): JSX renders nothing for a
        // boolean. Any other value passes through unchanged (a safe string
        // stays safe), so it is dispatched before the `mj_to_js` conversion.
        if method == "display" {
            let value = args.first().cloned().unwrap_or_else(|| MjValue::from(()));
            return Ok(if value.kind() == ValueKind::Bool { MjValue::from("") } else { value });
        }

        // The text of a JSX child whose value is or may be an array: also
        // dispatched before the `mj_to_js` conversion, for a safe item.
        if method == "child_text" {
            let raw = args.get(1).is_some_and(MjValue::is_true);
            return Ok(child_text(&args.first().cloned().unwrap_or_else(|| MjValue::from(())), raw));
        }

        // Boxes for a value-position JS `l || r` / `l && r` (#3824): the
        // adapter spells `l || r` as `(bf.keep_truthy(l) or [r])[0]` and
        // `l && r` as `(bf.keep_falsy(l) or [r])[0]`. `keep_truthy` is the
        // one-element list `[l]` when `l` is JS-truthy and `[]` otherwise
        // (`keep_falsy` the reverse), so minijinja's `or` stops at the box
        // exactly when JS returns `l` itself and evaluates `[r]` only
        // otherwise (the short circuit); `[0]` unboxes the operand. The box
        // holds the ORIGINAL value (a safe string stays safe), so it is
        // dispatched before the `mj_to_js` conversion below.
        if method == "keep_truthy" || method == "keep_falsy" {
            let value = args.first().cloned().unwrap_or_else(|| MjValue::from(()));
            let keep = js_truthy(&mj_to_js(&value)) == (method == "keep_truthy");
            return Ok(MjValue::from(if keep { vec![value] } else { Vec::new() }));
        }

        // The box for a value-position JS `l ?? r` (#3839): the adapter
        // spells it as `(bf.keep_nonnil(l) or [r])[0]`, so each operand
        // appears once and a chain grows linearly. `l` is absent when it is
        // none or undefined (a var or key that was never set, which JS reads
        // as `undefined`); `0`, `''` and `false` are present. The box holds
        // the original value, as `keep_truthy` does.
        if method == "keep_nonnil" {
            let value = args.first().cloned().unwrap_or_else(|| MjValue::from(()));
            let present = !value.is_undefined() && !value.is_none();
            return Ok(MjValue::from(if present { vec![value] } else { Vec::new() }));
        }

        // The print of a dynamic attribute value. Markup a component received
        // (JSX children, a JSX-valued prop) is a safe string, which autoescape
        // would leave as it is inside an attribute too, so it is escaped here.
        // Any other value is returned unchanged for autoescape. Dispatched
        // before the `mj_to_js` conversion, which drops the safe flag.
        if method == "attr_value" {
            let value = args.first().cloned().unwrap_or_else(|| MjValue::from(()));
            return Ok(match value.as_str() {
                Some(html) if value.is_safe() => safe(escape_markup_attr(html)),
                _ => value,
            });
        }

        let js_args: Vec<JsValue> = args.iter().map(mj_to_js).collect();
        let a = |i: usize| arg(&js_args, i);

        match method {
            // -- Scope & props ------------------------------------------
            "scope_attr" => Ok(MjValue::from(self.scope_attr())),
            "hydration_attrs" => Ok(safe(self.hydration_attrs(args.first().map(|v| v.is_true()).unwrap_or(true)))),
            "data_key_attr" => Ok(safe(self.data_key_attr())),
            "props_attr" => Ok(safe(self.props_attr())),
            "passed" => Ok(MjValue::from(self.passed(js_string(a(0)).as_str(), js_truthy(a(1))))),

            // -- Context --------------------------------------------------
            "provide_context" => {
                self.provide_context(a(0).as_str().unwrap_or(""), a(1).clone());
                Ok(MjValue::from(()))
            }
            "revoke_context" => {
                self.revoke_context(a(0).as_str().unwrap_or(""));
                Ok(MjValue::from(()))
            }
            "use_context" => Ok(js_to_mj(&self.use_context(a(0).as_str().unwrap_or(""), a(1).clone()))),

            // -- Comment markers -------------------------------------------
            "comment" => Ok(safe(format!("<!--bf-{}-->", js_string(a(0))))),
            // Neutralize a value for splicing into `comment`'s HTML comment
            // content (#2795 follow-up). `comment` itself does no escaping --
            // fine for every other caller (marker IDs like "cond-start:s0",
            // "loop:l0", ...), which are entirely compiler-generated, but the
            // whole-item-conditional loop's "loop-i:<key>" anchor carries a
            // user-controlled key. Standard HTML escaping doesn't help inside
            // a comment -- only the literal sequence "-->" terminates it
            // early, and &/</>/"/' are not special there. The key's exact
            // text doesn't need to round-trip (the client's mapArrayAnchored
            // matches items positionally and by its own JS-computed key,
            // never by re-parsing the anchor Comment.nodeValue), so replacing
            // every "-" with the visually-similar U+2010 is sufficient and
            // needs no decoding.
            "escape_comment_key" => Ok(MjValue::from(js_string(a(0)).replace('-', "‐"))),
            "bool_str" => Ok(MjValue::from(js_bool_str(js_truthy(a(0))))),
            // The text of a `<style>` / `<script>` element: printed without
            // the HTML escape (see `raw_text`).
            // The second argument is the element's WHOLE text as the list
            // of its pieces: joined first and encoded once, because an end
            // tag can be spelled across pieces.
            "raw_text" => {
                let text = match a(1) {
                    JsValue::Array(parts) => parts.iter().map(js_string).collect::<String>(),
                    other => js_string(other),
                };
                Ok(safe(raw_text(js_string(a(0)).as_str(), text.as_str())))
            }
            "text_start" => Ok(safe(format!("<!--bf:{}-->", js_string(a(0))))),
            "text_end" => Ok(safe("<!--/-->".to_string())),
            "scope_comment" => Ok(safe(self.scope_comment(args.first().map(|v| v.is_true()).unwrap_or(true)))),
            "scope_comment_end" => Ok(safe(self.scope_comment_end())),

            // -- Script registration ---------------------------------------
            "register_script" => {
                self.register_script(a(0).as_str().unwrap_or(""));
                Ok(MjValue::from(()))
            }
            "register_preload" => {
                self.register_preload(a(0).as_str().unwrap_or(""));
                Ok(MjValue::from(()))
            }
            "scripts" => Ok(safe(self.scripts())),

            // -- SSR portal outlet (#3119) -----------------------------------
            "register_portal_element" => {
                self.register_portal_element(a(0).as_str().unwrap_or(""));
                Ok(MjValue::from(()))
            }
            "portals" => Ok(safe(self.portals())),

            // -- Streaming SSR ----------------------------------------------
            "streaming_bootstrap" => Ok(safe(STREAMING_BOOTSTRAP.to_string())),
            "async_boundary" => Ok(safe(format!("<div bf-async=\"{}\">{}</div>", js_string(a(0)), js_string(a(1))))),
            "async_resolve" => Ok(safe(format!(
                "<template bf-async-resolve=\"{0}\">{1}</template><script>__bf_swap(\"{0}\")</script>",
                js_string(a(0)),
                js_string(a(1))
            ))),

            // -- JS-compat callees (#1189) -----------------------------------
            // NOTE: "string" is dispatched above (before the generic
            // `js_args` conversion) so a safe input can pass through
            // unchanged -- see that early-return's docstring.
            // `JSON.stringify`: a top-level `undefined` gives no string, so it
            // is undefined itself, which prints nothing and omits an
            // attribute.
            "json" if a(0).is_undefined() => Ok(MjValue::UNDEFINED),
            "json" => Ok(MjValue::from(backend_minijinja::encode_json(a(0)))),
            "number" => Ok(MjValue::from(js_number(a(0)))),
            "truthy" => Ok(MjValue::from(js_truthy(a(0)))),
            // The nil tests (spec/js-undefined-value.md, "Decisions" (3) and
            // (7)): JS `x === undefined`, `x === null` and the loose
            // `x == null`. A template spells a nil-test plan through them.
            "is_undefined" => Ok(MjValue::from(a(0).is_undefined())),
            "is_null" => Ok(MjValue::from(a(0).is_null())),
            "is_nullish" => Ok(MjValue::from(a(0).is_nullish())),
            // JS arithmetic and `Math` helpers apply JS ToNumber
            // (`null` is 0, `undefined` NaN).
            "div" => Ok(MjValue::from(num::js_div(js_to_number(a(0)), js_to_number(a(1))))),
            "mod" => Ok(MjValue::from(num::js_mod(js_to_number(a(0)), js_to_number(a(1))))),
            "sub" => Ok(js_to_mj(&js_sub(a(0), a(1)))),
            "mul" => Ok(js_to_mj(&js_mul(a(0), a(1)))),
            "floor" => Ok(MjValue::from(num::js_floor(js_to_number(a(0))))),
            "ceil" => Ok(MjValue::from(num::js_ceil(js_to_number(a(0))))),
            "round" => Ok(MjValue::from(num::js_round(js_to_number(a(0))))),
            "min" => Ok(MjValue::from(num::js_min(js_to_number(a(0)), js_to_number(a(1))))),
            "max" => Ok(MjValue::from(num::js_max(js_to_number(a(0)), js_to_number(a(1))))),
            "abs" => Ok(MjValue::from(num::js_abs(js_to_number(a(0))))),
            // An omitted or `undefined` digit count is 0, as
            // ToIntegerOrInfinity makes `null` too.
            "to_fixed" => Ok(MjValue::from(to_fixed(a(0), a(1)))),
            // `date(recv, op)` -- zero-arg `Date.prototype` method
            // lowering (spec/template-helpers.md "date", #2274). `recv` is
            // either a `JsDate`-wrapped native receiver (already converted
            // to `JsValue::Date` by `mj_to_js` above) or an ISO-8601
            // string; `date::date` normalizes and dispatches both. `op`
            // stays a plain string arg, never routed through `js_number`.
            "date" => Ok(js_to_mj(&date::date(a(0), a(1).as_str().unwrap_or("")))),
            // `format_date(recv, pattern, tz, names)` (spec/template-helpers.md
            // "format_date", #2324, #2334, #2344) -- locale-free date-pattern
            // formatting layered on the same `recv` normalization as
            // `date` above. `names` stays the array-shaped `JsValue` that
            // `mj_to_js`'s `Seq`/`Iterable` arm already produced above (the
            // compiler's lowering always passes 4 args); a non-array or
            // missing `names` degrades to `""` for every name token, per
            // `date::name_at`. An unresolvable tz (#2344) surfaces as a
            // template error -- loud, never a silent UTC. See
            // `date::format_date`'s docstring for the full contract.
            "format_date" => date::format_date(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), a(3))
                .map(MjValue::from)
                .map_err(|msg| Error::new(ErrorKind::InvalidOperation, msg)),

            // -- Array / string method helpers (#1448 Tier A) ------------------
            "includes" => Ok(MjValue::from(includes(a(0), a(1)))),
            "lc" => Ok(MjValue::from(js_string(a(0)).to_lowercase())),
            "uc" => Ok(MjValue::from(js_string(a(0)).to_uppercase())),
            "join" => Ok(MjValue::from(join(a(0), a(1)))),
            // An object's `.length` is its own `length` property
            // (`{ length: 3 }`), `undefined` when it has none (#3449).
            "length" => match a(0) {
                JsValue::Object(m) => Ok(js_to_mj(m.get("length").unwrap_or(&JsValue::Undefined))),
                other => Ok(MjValue::from(length(other))),
            },
            "get" => Ok(js_to_mj(&js_get(a(0), a(1)))),
            "to_number" => Ok(MjValue::from(js_to_number(a(0)))),
            "to_string" => Ok(MjValue::from(js_to_string(a(0)))),
            "strict_eq" => Ok(MjValue::from(js_strict_eq(a(0), a(1)))),
            "lt" => Ok(MjValue::from(js_relational("<", a(0), a(1)))),
            "le" => Ok(MjValue::from(js_relational("<=", a(0), a(1)))),
            "gt" => Ok(MjValue::from(js_relational(">", a(0), a(1)))),
            "ge" => Ok(MjValue::from(js_relational(">=", a(0), a(1)))),
            "plus" => Ok(js_to_mj(&js_plus(a(0), a(1)))),
            "neg" => Ok(js_to_mj(&js_neg(a(0)))),
            "is_element" => Ok(MjValue::from(is_element(a(0)))),
            "style_object" => Ok(safe(style_object(&js_args))),
            "index_of" => Ok(MjValue::from(index_of(a(0), a(1), false))),
            "last_index_of" => Ok(MjValue::from(index_of(a(0), a(1), true))),
            "at" => Ok(js_to_mj(&at(a(0), a(1)))),
            "concat" => Ok(js_to_mj(&concat(a(0), a(1)))),
            "slice" => Ok(js_to_mj(&slice(a(0), a(1), a(2)))),
            // Object-rest residual for a `.map()` destructure binding (#2087
            // Phase B) -- see `omit`'s docstring.
            "omit" => Ok(js_to_mj(&omit(a(0), a(1)))),
            "reverse" => Ok(js_to_mj(&reverse(a(0)))),
            "flat" => {
                let depth = if a(1).is_undefined() { 1 } else { num::to_f64(a(1)) as i64 };
                Ok(js_to_mj(&JsValue::Array(flat(a(0).as_array().unwrap_or(&[]), depth))))
            }
            // Dynamic-depth `.flat(depth)` (#2094) -- `depth` is an arbitrary
            // runtime value (not a compile-time literal), coerced here via
            // JS `ToIntegerOrInfinity`. Deliberately a distinct entry point
            // from "flat" above -- see `flat_dynamic`'s docstring.
            "flat_dynamic" => Ok(js_to_mj(&JsValue::Array(flat_dynamic(a(0).as_array().unwrap_or(&[]), a(1))))),
            "flat_map" => Ok(js_to_mj(&flat_map(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or("")))),
            "flat_map_tuple" => {
                let specs: Vec<(String, String)> = js_args[1..]
                    .chunks(2)
                    .filter(|c| c.len() == 2)
                    .map(|c| (js_string(&c[0]), js_string(&c[1])))
                    .collect();
                Ok(js_to_mj(&flat_map_tuple(a(0), &specs)))
            }
            "trim" => Ok(MjValue::from(trim(a(0)))),
            "trim_start" => Ok(MjValue::from(trim_start(a(0)))),
            "trim_end" => Ok(MjValue::from(trim_end(a(0)))),
            "split" => Ok(js_to_mj(&split(a(0), a(1), a(2)))),
            "starts_with" => Ok(MjValue::from(starts_with(a(0), a(1), a(2)))),
            "ends_with" => Ok(MjValue::from(ends_with(a(0), a(1), a(2)))),
            "replace" => Ok(MjValue::from(replace(a(0), a(1), a(2)))),
            "replace_all" => Ok(MjValue::from(replace_all(a(0), a(1), a(2)))),
            "query" => Ok(MjValue::from(query(a(0), &js_args[1..]))),
            "repeat" => Ok(MjValue::from(repeat(a(0), a(1)))),
            "pad_start" => Ok(MjValue::from(pad(&scalar_or_empty(a(0)), a(1), a(2), true))),
            "pad_end" => Ok(MjValue::from(pad(&scalar_or_empty(a(0)), a(1), a(2), false))),

            // -- Structured comparator / fold catalogues (#1448 Tier B/C) -----
            "sort" => Ok(js_to_mj(&sort(a(0), a(1)))),
            "reduce" => Ok(js_to_mj(&reduce(a(0), a(1)))),

            // -- JSX intrinsic-element spread (#1407) --------------------------
            "spread_attrs" => Ok(safe(spread_attrs(a(0)))),

            // -- Evaluator-driven sort / reduce / higher-order predicates (#2018)
            "sort_eval" => {
                let base_env = eval_base_env(a(4));
                let out = evaluator::sort_by_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), a(3).as_str().unwrap_or(""), &base_env)
                    .map_err(eval_json_error)?;
                Ok(js_to_mj(&JsValue::Array(out)))
            }
            "reduce_eval" => {
                let base_env = eval_base_env(a(6));
                let direction = if a(5).is_nullish() { "left".to_string() } else { js_string(a(5)) };
                let out = evaluator::fold_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), a(3).as_str().unwrap_or(""), a(4).clone(), &direction, &base_env)
                    .map_err(eval_json_error)?;
                Ok(js_to_mj(&out))
            }
            "filter_eval" => {
                let base_env = eval_base_env(a(3));
                let out = evaluator::filter_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), &base_env).map_err(eval_json_error)?;
                Ok(js_to_mj(&JsValue::Array(out)))
            }
            "every_eval" => {
                let base_env = eval_base_env(a(3));
                let out = evaluator::every_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), &base_env).map_err(eval_json_error)?;
                Ok(MjValue::from(out))
            }
            "some_eval" => {
                let base_env = eval_base_env(a(3));
                let out = evaluator::some_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), &base_env).map_err(eval_json_error)?;
                Ok(MjValue::from(out))
            }
            "find_eval" => {
                let forward = if a(3).is_nullish() { true } else { js_truthy(a(3)) };
                let base_env = eval_base_env(a(4));
                let out = evaluator::find_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), forward, &base_env).map_err(eval_json_error)?;
                Ok(js_to_mj(&out))
            }
            "find_index_eval" => {
                let forward = if a(3).is_nullish() { true } else { js_truthy(a(3)) };
                let base_env = eval_base_env(a(4));
                let out = evaluator::find_index_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), forward, &base_env).map_err(eval_json_error)?;
                Ok(MjValue::from(out))
            }
            "flat_map_eval" => {
                let base_env = eval_base_env(a(3));
                let out = evaluator::flat_map_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), &base_env).map_err(eval_json_error)?;
                Ok(js_to_mj(&JsValue::Array(out)))
            }
            "map_eval" => {
                let base_env = eval_base_env(a(3));
                let out = evaluator::map_json(a(0), a(1).as_str().unwrap_or(""), a(2).as_str().unwrap_or(""), &base_env).map_err(eval_json_error)?;
                Ok(js_to_mj(&JsValue::Array(out)))
            }

            _ => Err(Error::from(ErrorKind::UnknownMethod)),
        }
    }

    /// `bf.undefined` is JS `undefined`, minijinja's own undefined value:
    /// how a template spells the `undefined` identifier, an omitted method
    /// argument and a `?.` over a nullish receiver
    /// (spec/js-undefined-value.md, rollout step U3). minijinja's `none` is
    /// JS `null`.
    fn get_value(self: &Arc<Self>, key: &MjValue) -> Option<MjValue> {
        (key.as_str() == Some("undefined")).then_some(MjValue::UNDEFINED)
    }

    fn enumerate(self: &Arc<Self>) -> Enumerator {
        Enumerator::NonEnumerable
    }
}

fn eval_base_env(v: &JsValue) -> evaluator::Env {
    match v.as_object() {
        Some(m) => m.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
        None => evaluator::Env::new(),
    }
}

fn eval_json_error(e: serde_json::Error) -> Error {
    Error::new(ErrorKind::InvalidOperation, format!("invalid ParsedExpr JSON: {e}"))
}

const STREAMING_BOOTSTRAP: &str = "<script>(function(){function s(id){\
var a=document.querySelector('[bf-async=\"'+id+'\"]');\
var t=document.querySelector('template[bf-async-resolve=\"'+id+'\"]');\
if(!a||!t)return;\
a.replaceChildren(t.content.cloneNode(true));\
a.removeAttribute('bf-async');\
t.remove();\
requestAnimationFrame(function(){if(window.__bf_hydrate)window.__bf_hydrate()})\
};window.__bf_swap=s})()</script>";

// ---------------------------------------------------------------------------
// Array / string helpers (free functions -- no instance state needed,
// mirrors runtime.py's methods, which only use `self` for `self.backend`).
// ---------------------------------------------------------------------------

/// `Array.prototype.includes` (SameValueZero, which tells `undefined` from
/// `null`) or `String.prototype.includes`, whose needle is JS ToString'd
/// (`undefined` searches for `"undefined"`).
pub fn includes(recv: &JsValue, elem: &JsValue) -> bool {
    match recv {
        JsValue::Array(items) => items.iter().any(|item| num::same_value_zero(item, elem)),
        JsValue::Object(_) => false,
        other => js_string(other).contains(&evaluator::to_string(elem)),
    }
}

/// `Array.prototype.join`: an omitted or `undefined` separator is `,`; any
/// other one is ToString'd, so `null` joins with `"null"`. A nil element
/// joins as `""`.
pub fn join(recv: &JsValue, sep: &JsValue) -> String {
    let items = match recv.as_array() {
        Some(a) => a,
        None => return String::new(),
    };
    let sep_s = if sep.is_undefined() { ",".to_string() } else { evaluator::to_string(sep) };
    items.iter().map(js_string).collect::<Vec<_>>().join(&sep_s)
}

pub fn length(recv: &JsValue) -> f64 {
    match recv {
        JsValue::Array(a) => a.len() as f64,
        JsValue::Object(_) => 0.0,
        other => utf16_len(&js_string(other)) as f64,
    }
}

/// `isValidElement(x)` -- the framework "is this a renderable element (not
/// plain text)?" predicate `Slot`'s `asChild` pattern uses (#2266, #3012).
/// Mirrors JS's `'tag' in x && 'props' in x`: true only for a
/// `JsValue::Object` carrying both keys (case-insensitively, matching the
/// case-tolerant key lookups the Perl / Go / Ruby / Python ports use for
/// their own `is_element`/`IsValidElement`). A passed-through JSX child is
/// represented as pre-rendered markup (a plain `JsValue::String`) on this
/// SSR model, so a non-empty STRING child is NOT a valid element -- routing
/// `isValidElement` through bare truthiness here would wrongly take the
/// element-merge branch.
pub fn is_element(recv: &JsValue) -> bool {
    match recv {
        JsValue::Object(map) => {
            let mut has_tag = false;
            let mut has_props = false;
            for key in map.keys() {
                let lower = key.to_lowercase();
                if lower == "tag" {
                    has_tag = true;
                }
                if lower == "props" {
                    has_props = true;
                }
            }
            has_tag && has_props
        }
        _ => false,
    }
}

/// `Array.prototype.at(i)` / `String.prototype.at(i)`: the index is
/// ToIntegerOrInfinity'd (an omitted, `undefined` or `null` one reads
/// element 0), negative indices count from the end, and a miss is
/// `undefined`. A string is indexed in UTF-16 code units (#3613). Half of a
/// surrogate pair, a lone surrogate in JS, comes back as U+FFFD: a Rust
/// `String` can't hold one, so the halves compare equal and don't rejoin
/// (limitation `string-at-lone-surrogate`).
pub fn at(recv: &JsValue, i: &JsValue) -> JsValue {
    if let JsValue::String(s) = recv {
        let units = utf16_units(s);
        return match relative_index(i, units.len()) {
            Some(idx) => JsValue::String(String::from_utf16_lossy(&units[idx..idx + 1])),
            None => JsValue::Undefined,
        };
    }
    let items = match recv.as_array() {
        Some(a) => a,
        None => return JsValue::Undefined,
    };
    relative_index(i, items.len()).map(|idx| items[idx].clone()).unwrap_or(JsValue::Undefined)
}

pub fn concat(a: &JsValue, b: &JsValue) -> JsValue {
    let mut out = Vec::new();
    if let Some(arr) = a.as_array() {
        out.extend(arr.iter().cloned());
    }
    if let Some(arr) = b.as_array() {
        out.extend(arr.iter().cloned());
    }
    JsValue::Array(out)
}

/// `Array.prototype.slice(start, end?)` AND `String.prototype.slice`
/// (the `string-slice` divergence) -- the adapter emits the same
/// `bf.slice(recv, start, end)` call for both receiver shapes (it
/// can't disambiguate string vs. array at compile time), so this
/// dispatches on `recv`'s `JsValue` variant, mirroring `includes` /
/// `length` above.
pub fn slice(recv: &JsValue, start: &JsValue, end: &JsValue) -> JsValue {
    if let JsValue::String(s) = recv {
        let length = char_len(s) as i64;
        let (s_idx, e_idx) = clamp_slice_range(length, start, end);
        return JsValue::String(char_slice_range(s, s_idx as usize, e_idx as usize));
    }
    let items = match recv.as_array() {
        Some(a) => a,
        None => return JsValue::Array(Vec::new()),
    };
    let length = items.len() as i64;
    if length == 0 {
        return JsValue::Array(Vec::new());
    }
    let (s, e) = clamp_slice_range(length, start, end);
    if s >= e {
        return JsValue::Array(Vec::new());
    }
    JsValue::Array(items[s as usize..e as usize].to_vec())
}

/// Build a TRUE residual object -- every key of `recv` NOT listed in
/// `exclude` -- for a `.map()` callback's object-rest destructure binding
/// (`{ id, title, ...rest }`, #2087 Phase B). Mirrors `slice`'s array-rest
/// counterpart: the adapter binds the destructured local straight to this
/// helper's result (`{% set rest = bf.omit(item, ["id", "title"]) %}`), so a
/// member read (`rest.flag`) or the existing `{...rest}` spread emit
/// (`bf.spread_attrs`) both see only the non-destructured keys, same as the
/// Hono/CSR IIFE (`(({ id: __bfR0, title: __bfR1, ...__bfRest }) =>
/// __bfRest)(__bfItem())`). A non-object `recv`, or a non-array `exclude`,
/// degrades to an empty object (consistent with `slice`'s non-array-recv →
/// empty-array fallback) rather than panicking.
pub fn omit(recv: &JsValue, exclude: &JsValue) -> JsValue {
    let map = match recv.as_object() {
        Some(m) => m,
        None => return JsValue::Object(BTreeMap::new()),
    };
    let exclude_keys: HashSet<&str> =
        exclude.as_array().unwrap_or(&[]).iter().filter_map(|v| v.as_str()).collect();
    JsValue::Object(
        map.iter()
            .filter(|(k, _)| !exclude_keys.contains(k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
    )
}

pub fn reverse(recv: &JsValue) -> JsValue {
    match recv.as_array() {
        Some(a) => {
            let mut v = a.to_vec();
            v.reverse();
            JsValue::Array(v)
        }
        None => JsValue::Array(Vec::new()),
    }
}

pub fn trim(recv: &JsValue) -> String {
    match recv {
        JsValue::Undefined | JsValue::Null | JsValue::Array(_) | JsValue::Object(_) => String::new(),
        other => js_string(other).trim().to_string(),
    }
}

/// `String.prototype.trimStart()` -- the one-sided sibling of `trim`
/// above (#2183 follow-up), via Rust's native `str::trim_start`.
pub fn trim_start(recv: &JsValue) -> String {
    match recv {
        JsValue::Undefined | JsValue::Null | JsValue::Array(_) | JsValue::Object(_) => String::new(),
        other => js_string(other).trim_start().to_string(),
    }
}

/// `String.prototype.trimEnd()` -- the one-sided sibling of `trim`
/// above (#2183 follow-up), via Rust's native `str::trim_end`.
pub fn trim_end(recv: &JsValue) -> String {
    match recv {
        JsValue::Undefined | JsValue::Null | JsValue::Array(_) | JsValue::Object(_) => String::new(),
        other => js_string(other).trim_end().to_string(),
    }
}

/// `String.prototype.split(sep?, limit?)`: an omitted or `undefined`
/// separator yields `[s]`; any other one is ToString'd (`null` splits on
/// `"null"`). An omitted or `undefined` limit is unbounded; any other one is
/// ToUint32'd (`null` is 0).
pub fn split(recv: &JsValue, sep: &JsValue, limit: &JsValue) -> JsValue {
    let s = scalar_or_empty(recv);
    let mut parts: Vec<String> = if sep.is_undefined() {
        vec![s]
    } else {
        let sep_s = evaluator::to_string(sep);
        if sep_s.is_empty() {
            s.chars().map(|c| c.to_string()).collect()
        } else if s.is_empty() {
            vec![String::new()]
        } else {
            s.split(sep_s.as_str()).map(str::to_string).collect()
        }
    };
    if !limit.is_undefined() {
        parts.truncate(to_uint32(limit) as usize);
    }
    JsValue::Array(parts.into_iter().map(JsValue::String).collect())
}

/// `String.prototype.startsWith(prefix, position?)`; `position` counts
/// UTF-16 code units, like JS (#3613). An omitted or `undefined` position
/// is 0; `null` is too (ToIntegerOrInfinity). The prefix is ToString'd.
pub fn starts_with(recv: &JsValue, prefix: &JsValue, position: &JsValue) -> bool {
    let s = scalar_or_empty(recv);
    let p = evaluator::to_string(prefix);
    if !position.is_undefined() {
        let units = utf16_units(&s);
        let n = (to_integer_or_infinity(position).max(0) as usize).min(units.len());
        return utf16_has_at(&units, &utf16_units(&p), n as i64);
    }
    s.starts_with(&p)
}

/// `String.prototype.endsWith(suffix, endPosition?)`; `endPosition` counts
/// UTF-16 code units, like JS (#3613). An omitted or `undefined`
/// endPosition is the length; `null` is 0. The suffix is ToString'd.
pub fn ends_with(recv: &JsValue, suffix: &JsValue, end_position: &JsValue) -> bool {
    let s = scalar_or_empty(recv);
    let x = evaluator::to_string(suffix);
    if !end_position.is_undefined() {
        let units = utf16_units(&s);
        let needle = utf16_units(&x);
        let e = (to_integer_or_infinity(end_position).max(0) as usize).min(units.len());
        return utf16_has_at(&units, &needle, e as i64 - needle.len() as i64);
    }
    if x.is_empty() {
        return true;
    }
    let (ls, lx) = (char_len(&s), char_len(&x));
    if ls < lx {
        return false;
    }
    char_slice_from(&s, ls - lx) == x
}

pub fn replace(recv: &JsValue, pattern: &JsValue, replacement: &JsValue) -> String {
    let s = scalar_or_empty(recv);
    let o = evaluator::to_string(pattern);
    let n = evaluator::to_string(replacement);
    match s.find(&o) {
        None => s,
        Some(start) => {
            let end = start + o.len();
            let expanded = expand_replacement(&s, start, end, &n);
            format!("{}{}{}", &s[..start], expanded, &s[end..])
        }
    }
}

/// `String.prototype.replaceAll(pattern, replacement)`, string-pattern
/// form only (#2182) -- every occurrence, the all-occurrences sibling
/// of `replace` above. `str::match_indices` yields the same matches as
/// JS, including every boundary for an empty pattern.
pub fn replace_all(recv: &JsValue, pattern: &JsValue, replacement: &JsValue) -> String {
    let s = scalar_or_empty(recv);
    let o = evaluator::to_string(pattern);
    let n = evaluator::to_string(replacement);
    let mut out = String::new();
    let mut copied = 0;
    for (start, matched) in s.match_indices(o.as_str()) {
        let end = start + matched.len();
        out.push_str(&s[copied..start]);
        out.push_str(&expand_replacement(&s, start, end, &n));
        copied = end;
    }
    out.push_str(&s[copied..]);
    out
}

/// JS GetSubstitution for a string pattern that matched `s[start..end]`:
/// `$$`, `$&`, `` $` `` and `$'` expand. A string pattern has no captures,
/// so `$1` and `$<name>` stay literal.
fn expand_replacement(s: &str, start: usize, end: usize, replacement: &str) -> String {
    let mut out = String::new();
    let mut chars = replacement.chars().peekable();
    while let Some(c) = chars.next() {
        let expanded = match (c, chars.peek()) {
            ('$', Some('$')) => "$",
            ('$', Some('&')) => &s[start..end],
            ('$', Some('`')) => &s[..start],
            ('$', Some('\'')) => &s[end..],
            _ => {
                out.push(c);
                continue;
            }
        };
        out.push_str(expanded);
        chars.next();
    }
    out
}

/// `queryHref(base, {...})` (#2042) -- build `"$base?k=v&..."` from a flat
/// list of (guard, key, value) triples. A pair is included iff its guard is
/// JS-truthy AND its value is a non-empty string. A value may also be a
/// list, appending one pair per non-empty member. Repeating a key
/// overwrites the value at its first position.
pub fn query(base: &JsValue, triples: &[JsValue]) -> String {
    let b = scalar_or_empty(base);
    let mut pairs: Vec<(String, String)> = Vec::new();
    let mut pos: HashMap<String, usize> = HashMap::new();
    let mut i = 0;
    while i + 2 < triples.len() {
        let (guard, key, val) = (&triples[i], &triples[i + 1], &triples[i + 2]);
        i += 3;
        if !js_truthy(guard) {
            continue;
        }
        let key_s = scalar_or_empty(key);
        if let JsValue::Array(vals) = val {
            for m in vals {
                let s = scalar_or_empty(m);
                if s.is_empty() {
                    continue;
                }
                pairs.push((key_s.clone(), s));
            }
            continue;
        }
        let val_s = scalar_or_empty(val);
        if val_s.is_empty() {
            continue;
        }
        if let Some(&idx) = pos.get(&key_s) {
            pairs[idx] = (key_s, val_s);
        } else {
            pos.insert(key_s.clone(), pairs.len());
            pairs.push((key_s, val_s));
        }
    }
    if pairs.is_empty() {
        return b;
    }
    let joined = pairs.iter().map(|(k, v)| format!("{}={}", form_escape_str(k), form_escape_str(v))).collect::<Vec<_>>().join("&");
    format!("{b}?{joined}")
}

/// `String.prototype.repeat(count)`: the count is ToIntegerOrInfinity'd
/// (`undefined` and `null` are 0).
pub fn repeat(recv: &JsValue, count: &JsValue) -> String {
    let s = scalar_or_empty(recv);
    let n = to_integer_or_infinity(count);
    if n > 0 { s.repeat(n as usize) } else { String::new() }
}

// Re-export form_escape for callers that want a JsValue-in convenience
// (used by `query`'s internal string-shaped pairs already, kept for parity
// with runtime.py's `_form_escape` free-function shape).
#[allow(dead_code)]
fn _form_escape_value(v: &JsValue) -> String {
    form_escape(v)
}

#[cfg(test)]
mod style_value_vectors {
    //! Every case of `packages/adapter-tests/vectors/style-values.json`,
    //! generated from `packages/shared/src/style-value.ts`, through
    //! `style_object` and through a spread's object-valued `style`. Skipped
    //! outside a monorepo checkout.

    use super::*;
    use std::collections::BTreeMap;

    fn value_of(raw: &serde_json::Value) -> JsValue {
        match raw.get("$num").and_then(|n| n.as_str()) {
            Some(special) => JsValue::Number(special.parse().unwrap()),
            None => JsValue::from_json(raw),
        }
    }

    fn object(key: &str, value: JsValue) -> JsValue {
        JsValue::Object([(key.to_string(), value)].into_iter().collect::<BTreeMap<_, _>>())
    }

    #[test]
    fn declarations() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../adapter-tests/vectors/style-values.json");
        if !path.exists() {
            return;
        }
        let file: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let unescape = |s: &str| {
            s.replace("&lt;", "<").replace("&gt;", ">").replace("&#34;", "\"").replace("&#39;", "'").replace("&amp;", "&")
        };
        let spread = |bag: BTreeMap<String, JsValue>| {
            let attr = spread_attrs(&object("style", JsValue::Object(bag)));
            unescape(attr.strip_prefix("style=\"").and_then(|a| a.strip_suffix('"')).unwrap_or(&attr))
        };
        for case in file["declarations"].as_array().unwrap() {
            let text = |key: &str| case[key].as_str().unwrap().to_string();
            let (note, key, value) = (text("note"), text("key"), JsValue::String(text("value")));
            let own = case["expect"].as_str();
            let mut bag = BTreeMap::from([(key.clone(), value.clone())]);
            assert_eq!(spread(bag.clone()), own.unwrap_or(""), "{note}");
            bag.insert("zIndex".to_string(), JsValue::Number(2.0));
            let beside = own.map_or("z-index:2".to_string(), |own| format!("{own};z-index:2"));
            assert_eq!(spread(bag), beside, "{note}");
            if key == "content" {
                let pair = [JsValue::String(key.clone()), value];
                assert_eq!(unescape(&style_object(&pair)), own.unwrap_or(""), "{note}");
            }
        }
    }

    #[test]
    fn cases() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../adapter-tests/vectors/style-values.json");
        if !path.exists() {
            return;
        }
        let file: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        for case in file["cases"].as_array().unwrap() {
            let text = |key: &str| case[key].as_str().unwrap().to_string();
            let (note, key, css_name, expect) = (text("note"), text("key"), text("cssName"), text("expect"));
            let value = value_of(&case["value"]);
            let pair = [JsValue::String(css_name.clone()), value.clone()];
            assert_eq!(style_object(&pair), format!("{css_name}:{expect}"), "{note}");
            let spread_name: String = key
                .chars()
                .flat_map(|c| if c.is_ascii_uppercase() { vec!['-', c.to_ascii_lowercase()] } else { vec![c] })
                .collect();
            assert_eq!(
                spread_attrs(&object("style", object(&key, value))),
                format!("style=\"{spread_name}:{expect}\""),
                "{note}"
            );
        }
    }
}
