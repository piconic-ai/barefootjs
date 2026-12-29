//! JS-compat helper coverage (#1189), ported from
//! `packages/adapter-jinja/python/tests/test_template_primitives.py`
//! (itself a port of `packages/adapter-perl/t/template_primitives.t`).
//!
//! Covers the array/string method surface NOT already exercised
//! byte-for-byte by the shared golden vectors (`tests/helper_vectors.rs`)
//! -- receiver-type dispatch edge cases, mutation isolation (a helper must
//! return a NEW array, never alias the caller's -- automatic here since
//! every `runtime` helper takes `&JsValue` and returns an owned
//! `JsValue`), and the structured `sort` comparator dispatch. Also covers
//! the `*_eval` JSON-string-seam delegation (mirrors `EvalDelegationTest`).

use barefootjs::num::{self, JsValue};
use barefootjs::{evaluator, runtime};
use serde_json::json;
use std::collections::BTreeMap;

fn s(v: &str) -> JsValue {
    JsValue::from(v)
}
fn n(v: f64) -> JsValue {
    JsValue::Number(v)
}
fn arr(items: Vec<JsValue>) -> JsValue {
    JsValue::Array(items)
}
fn obj(pairs: &[(&str, JsValue)]) -> JsValue {
    JsValue::Object(pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect::<BTreeMap<_, _>>())
}
fn is_nan(v: &JsValue) -> bool {
    matches!(v, JsValue::Number(x) if x.is_nan())
}

#[test]
fn json_helper() {
    let mut m = BTreeMap::new();
    m.insert("a".to_string(), n(1.0));
    assert_eq!(barefootjs::backend_minijinja::encode_json(&JsValue::Object(m)), "{\"a\":1}");
    assert_eq!(barefootjs::backend_minijinja::encode_json(&arr(vec![n(1.0), n(2.0), n(3.0)])), "[1,2,3]");
    assert_eq!(barefootjs::backend_minijinja::encode_json(&s("hi")), "\"hi\"");
    assert_eq!(barefootjs::backend_minijinja::encode_json(&JsValue::Null), "null");
}

#[test]
fn json_helper_writes_numbers_in_js_notation() {
    // #3787: `serde_json` writes a float beyond `i64` as `-4e+20`; JS
    // writes it out in full below 1e21 and as `-4e+21` from there on.
    let enc = barefootjs::backend_minijinja::encode_json;
    assert_eq!(enc(&arr(vec![n(-2.0), n(-0.5), n(-0.0)])), "[-2,-0.5,0]");
    assert_eq!(
        enc(&arr(vec![n(-4e-8), n(-4e20), n(-4e21), n(-1e-6), n(-1e-7), n(0.1 + 0.2)])),
        "[-4e-8,-400000000000000000000,-4e+21,-0.000001,-1e-7,0.30000000000000004]"
    );
    assert_eq!(enc(&obj(&[("b", arr(vec![n(-4e20)])), ("a", s("x\"y"))])), "{\"a\":\"x\\\"y\",\"b\":[-400000000000000000000]}");
    assert_eq!(
        enc(&arr(vec![n(f64::NEG_INFINITY), n(f64::INFINITY), n(f64::NAN), arr(vec![n(f64::NEG_INFINITY)])])),
        "[null,null,null,[null]]"
    );
    assert_eq!(enc(&arr(vec![s("-2.0"), JsValue::Bool(true), JsValue::Null])), "[\"-2.0\",true,null]");
}

#[test]
fn string_helper() {
    assert_eq!(runtime::js_string(&n(42.0)), "42");
    assert_eq!(runtime::js_string(&s("hi")), "hi");
    assert_eq!(runtime::js_string(&JsValue::Null), "");
    assert_eq!(runtime::js_string(&JsValue::Bool(true)), "true");
    assert_eq!(runtime::js_string(&JsValue::Bool(false)), "false");
    assert_eq!(runtime::js_string(&n(1.0)), "1");
}

#[test]
#[allow(clippy::approx_constant)] // literal test data ported from Python, not an approximation of pi
fn number_helper() {
    assert_eq!(runtime::js_number(&s("3.14")), 3.14);
    assert_eq!(runtime::js_number(&n(42.0)), 42.0);
    assert!(is_nan(&n(runtime::js_number(&s("not a num")))));
    assert!(runtime::js_number(&JsValue::Null).is_nan());
}

#[test]
fn floor_ceil_round() {
    assert_eq!(num::js_floor(3.7), 3.0);
    assert_eq!(num::js_floor(-3.2), -4.0);
    assert!(num::js_floor(runtime::js_number(&s("not"))).is_nan());

    assert_eq!(num::js_ceil(3.1), 4.0);
    assert_eq!(num::js_ceil(-3.7), -3.0);
    assert!(num::js_ceil(runtime::js_number(&s("not"))).is_nan());

    assert_eq!(num::js_round(3.5), 4.0);
    assert_eq!(num::js_round(3.4), 3.0);
    // JS Math.round ties go toward +Infinity, not away from zero.
    assert_eq!(num::js_round(-1.5), -1.0);
    assert_eq!(num::js_round(-1.6), -2.0);
    assert!(num::js_round(runtime::js_number(&s("not"))).is_nan());
}

#[test]
fn includes_dispatch() {
    assert!(runtime::includes(&arr(vec![s("a"), s("b"), s("c")]), &s("b")));
    assert!(!runtime::includes(&arr(vec![s("a"), s("b"), s("c")]), &s("z")));
    assert!(runtime::includes(&arr(vec![n(1.0), n(2.0), n(3.0)]), &n(2.0)));
    assert!(!runtime::includes(&arr(vec![]), &s("a")));
    assert!(runtime::includes(&arr(vec![JsValue::Null, s("a")]), &JsValue::Null));
    assert!(!runtime::includes(&arr(vec![s("a"), s("b")]), &JsValue::Null));

    // SameValueZero never coerces across types.
    assert!(!runtime::includes(&arr(vec![n(2.0)]), &s("2")));
    assert!(runtime::includes(&arr(vec![n(2.0)]), &n(2.0)));
    assert!(runtime::includes(&arr(vec![s("2")]), &s("2")));

    assert!(runtime::includes(&s("hello world"), &s("world")));
    assert!(!runtime::includes(&s("hello world"), &s("earth")));
    assert!(runtime::includes(&s("hello"), &s("")));
    assert!(!runtime::includes(&s(""), &s("x")));
    assert!(!runtime::includes(&JsValue::Null, &s("x")));

    assert!(!runtime::includes(&obj(&[("a", n(1.0))]), &s("a")));
}

#[test]
fn index_of_last_index_of() {
    let arr_v = arr(vec![s("a"), s("b"), s("c"), s("b"), s("d")]);
    assert_eq!(runtime::array_index_of(&arr_v, &s("a"), false), 0);
    assert_eq!(runtime::array_index_of(&arr_v, &s("b"), false), 1);
    assert_eq!(runtime::array_index_of(&arr_v, &s("d"), false), 4);
    assert_eq!(runtime::array_index_of(&arr_v, &s("z"), false), -1);
    assert_eq!(runtime::array_index_of(&arr(vec![]), &s("a"), false), -1);
    assert_eq!(runtime::array_index_of(&s("not an array"), &s("a"), false), -1);

    assert_eq!(runtime::array_index_of(&arr_v, &s("b"), true), 3);
    assert_eq!(runtime::array_index_of(&arr_v, &s("a"), true), 0);
    assert_eq!(runtime::array_index_of(&arr_v, &s("z"), true), -1);

    let with_nulls = arr(vec![JsValue::Null, s("x"), JsValue::Null]);
    assert_eq!(runtime::array_index_of(&with_nulls, &JsValue::Null, false), 0);
    assert_eq!(runtime::array_index_of(&with_nulls, &JsValue::Null, true), 2);
}

// String receivers (#3613) count UTF-16 code units, like JS: '本' is one
// unit, '😀' is two.
#[test]
fn string_index_methods_count_utf16_units() {
    assert_eq!(runtime::index_of(&s("banana"), &s("an"), false), 1);
    assert_eq!(runtime::index_of(&s("日本語"), &s("本"), false), 1);
    assert_eq!(runtime::index_of(&s("a😀b"), &s("b"), false), 3);
    assert_eq!(runtime::index_of(&s("abc"), &s("z"), false), -1);
    assert_eq!(runtime::index_of(&s("abc"), &s(""), false), 0);
    assert_eq!(runtime::index_of(&s("ab"), &s("abc"), false), -1);
    assert_eq!(runtime::index_of(&s("banana"), &s("an"), true), 3);
    assert_eq!(runtime::index_of(&s("a😀b😀"), &s("😀"), true), 4);
    assert_eq!(runtime::index_of(&s("abc"), &s(""), true), 3);
    assert_eq!(runtime::index_of(&s("aaa"), &s("aa"), true), 1);
    assert_eq!(runtime::index_of(&arr(vec![s("a"), s("b")]), &s("b"), false), 1);
    assert_eq!(runtime::at(&s("日本語"), &n(-1.0)), s("語"));
    assert_eq!(runtime::at(&s("a😀b"), &n(-1.0)), s("b"));
    assert_eq!(runtime::at(&s("a😀b"), &n(3.0)), s("b"));
    assert_eq!(runtime::at(&s("abc"), &n(3.0)), JsValue::Undefined);
    assert_eq!(runtime::at(&s(""), &n(0.0)), JsValue::Undefined);
    // Half of a surrogate pair: U+FFFD where JS keeps a lone surrogate
    // (pinned divergence, limitation `string-at-lone-surrogate`).
    assert_eq!(runtime::at(&s("a😀b"), &n(1.0)), s("\u{FFFD}"));
    assert!(runtime::starts_with(&s("日本語"), &s("本"), &n(1.0)));
    assert!(runtime::starts_with(&s("a😀b"), &s("b"), &n(3.0)));
    assert!(!runtime::starts_with(&s("a😀b"), &s("b"), &n(2.0)));
    assert!(runtime::ends_with(&s("日本語"), &s("本"), &n(2.0)));
    assert!(runtime::ends_with(&s("a😀b"), &s("😀"), &n(3.0)));
    assert!(!runtime::ends_with(&s("a😀b"), &s("a"), &n(2.0)));
}

// ToIntegerOrInfinity for the string index paths (#3613): NaN is 0,
// ±Infinity is out of range, fractions truncate toward zero.
#[test]
fn string_index_methods_non_finite_positions() {
    assert_eq!(runtime::at(&s("abc"), &n(f64::NAN)), s("a"));
    assert_eq!(runtime::at(&s("abc"), &n(f64::INFINITY)), JsValue::Undefined);
    assert_eq!(runtime::at(&s("abc"), &n(f64::NEG_INFINITY)), JsValue::Undefined);
    assert_eq!(runtime::at(&s("abc"), &n(1.9)), s("b"));
    assert_eq!(runtime::at(&s("abc"), &n(-1.5)), s("c"));
    assert!(runtime::starts_with(&s("abc"), &s("a"), &n(f64::NAN)));
    assert!(runtime::starts_with(&s("abc"), &s(""), &n(f64::INFINITY)));
    assert!(!runtime::ends_with(&s("abc"), &s("c"), &n(f64::NAN)));
    assert!(runtime::ends_with(&s("abc"), &s("c"), &n(f64::INFINITY)));
}

#[test]
fn at_helper() {
    let arr_v = arr(vec![s("a"), s("b"), s("c")]);
    assert_eq!(runtime::at(&arr_v, &n(0.0)), s("a"));
    assert_eq!(runtime::at(&arr_v, &n(2.0)), s("c"));
    assert_eq!(runtime::at(&arr_v, &n(-1.0)), s("c"));
    assert_eq!(runtime::at(&arr_v, &n(-3.0)), s("a"));
    assert_eq!(runtime::at(&arr_v, &n(3.0)), JsValue::Undefined);
    assert_eq!(runtime::at(&arr_v, &n(-4.0)), JsValue::Undefined);
    assert_eq!(runtime::at(&arr(vec![]), &n(0.0)), JsValue::Undefined);
    assert_eq!(runtime::at(&JsValue::Null, &n(0.0)), JsValue::Undefined);
    assert_eq!(runtime::at(&obj(&[("a", n(1.0))]), &n(0.0)), JsValue::Undefined);
}

#[test]
fn concat_mutation_isolation() {
    assert_eq!(runtime::concat(&arr(vec![s("a"), s("b")]), &arr(vec![s("c"), s("d")])), arr(vec![s("a"), s("b"), s("c"), s("d")]));
    assert_eq!(runtime::concat(&JsValue::Null, &arr(vec![s("a")])), arr(vec![s("a")]));
    assert_eq!(runtime::concat(&arr(vec![s("a")]), &JsValue::Null), arr(vec![s("a")]));

    let left = arr(vec![s("a"), s("b")]);
    let right = arr(vec![s("c"), s("d")]);
    let mut out = runtime::concat(&left, &right);
    if let JsValue::Array(v) = &mut out {
        v.push(s("mutated"));
    }
    assert_eq!(left, arr(vec![s("a"), s("b")]));
    assert_eq!(right, arr(vec![s("c"), s("d")]));
}

#[test]
fn slice_mutation_isolation_and_clamping() {
    let arr_v = arr(vec![s("a"), s("b"), s("c"), s("d"), s("e")]);
    assert_eq!(runtime::slice(&arr_v, &n(1.0), &n(3.0)), arr(vec![s("b"), s("c")]));
    assert_eq!(runtime::slice(&arr_v, &n(2.0), &JsValue::Undefined), arr(vec![s("c"), s("d"), s("e")]));
    assert_eq!(runtime::slice(&arr_v, &n(-2.0), &JsValue::Undefined), arr(vec![s("d"), s("e")]));
    // An absent end is undefined (the slice runs to the end); a `null` end
    // is ToIntegerOrInfinity'd to 0, as JS does.
    assert_eq!(runtime::slice(&arr_v, &n(2.0), &JsValue::Null), arr(vec![]));
    assert_eq!(runtime::slice(&arr_v, &JsValue::Null, &n(2.0)), arr(vec![s("a"), s("b")]));
    assert_eq!(runtime::slice(&arr_v, &n(0.0), &n(-1.0)), arr(vec![s("a"), s("b"), s("c"), s("d")]));
    assert_eq!(runtime::slice(&arr_v, &n(100.0), &JsValue::Undefined), arr(vec![]));
    assert_eq!(runtime::slice(&arr_v, &n(3.0), &n(1.0)), arr(vec![]));
    assert_eq!(runtime::slice(&JsValue::Null, &n(0.0), &JsValue::Undefined), arr(vec![]));

    let src = arr(vec![s("a"), s("b"), s("c")]);
    let mut out = runtime::slice(&src, &n(0.0), &n(2.0));
    if let JsValue::Array(v) = &mut out {
        v.push(s("mutated"));
    }
    assert_eq!(src, arr(vec![s("a"), s("b"), s("c")]));
}

/// The `string-slice` divergence (#2182): a string receiver used to
/// fall through the array-only branch and return an empty array
/// instead of a substring.
#[test]
fn slice_string_receiver() {
    let word = s("barefootjs");
    assert_eq!(runtime::slice(&word, &n(0.0), &n(4.0)), s("bare"));
    assert_eq!(runtime::slice(&word, &n(-4.0), &JsValue::Undefined), s("otjs"));
    assert_eq!(runtime::slice(&word, &n(4.0), &JsValue::Undefined), s("footjs"));
    assert_eq!(runtime::slice(&word, &n(5.0), &n(2.0)), s(""));
    // Multi-byte: index by character, not byte.
    assert_eq!(runtime::slice(&s("héllo"), &n(0.0), &n(2.0)), s("hé"));
}

#[test]
fn reverse_mutation_isolation() {
    assert_eq!(runtime::reverse(&arr(vec![s("a"), s("b"), s("c")])), arr(vec![s("c"), s("b"), s("a")]));
    assert_eq!(runtime::reverse(&arr(vec![])), arr(vec![]));

    let src = arr(vec![s("a"), s("b"), s("c")]);
    let mut out = runtime::reverse(&src);
    if let JsValue::Array(v) = &mut out {
        v.push(s("mutated"));
    }
    assert_eq!(src, arr(vec![s("a"), s("b"), s("c")]));
    assert_eq!(runtime::reverse(&JsValue::Null), arr(vec![]));
}

#[test]
fn trim_helper() {
    assert_eq!(runtime::trim(&s("   padded   ")), "padded");
    assert_eq!(runtime::trim(&s("")), "");
    assert_eq!(runtime::trim(&JsValue::Null), "");
    assert_eq!(runtime::trim(&obj(&[("a", n(1.0))])), "");
    assert_eq!(runtime::trim(&n(42.0)), "42");
}

#[test]
fn trim_start_and_trim_end_helpers() {
    // The one-sided siblings of `trim` above (#2183 follow-up). Padding
    // BOTH sides of the flagship input so a swapped side (or a
    // routed-through-both-sides regression) fails visibly.
    assert_eq!(runtime::trim_start(&s("   padded   ")), "padded   ");
    assert_eq!(runtime::trim_end(&s("   padded   ")), "   padded");

    assert_eq!(runtime::trim_start(&s("\t\nleading")), "leading");
    assert_eq!(runtime::trim_end(&s("trailing  ")), "trailing");

    assert_eq!(runtime::trim_start(&s("no-pad")), "no-pad");
    assert_eq!(runtime::trim_end(&s("no-pad")), "no-pad");

    assert_eq!(runtime::trim_start(&s("   ")), "");
    assert_eq!(runtime::trim_end(&s("   ")), "");

    assert_eq!(runtime::trim_start(&s("")), "");
    assert_eq!(runtime::trim_end(&s("")), "");

    assert_eq!(runtime::trim_start(&JsValue::Null), "");
    assert_eq!(runtime::trim_end(&JsValue::Null), "");
    assert_eq!(runtime::trim_start(&obj(&[("a", n(1.0))])), "");
    assert_eq!(runtime::trim_end(&obj(&[("a", n(1.0))])), "");
    assert_eq!(runtime::trim_start(&n(42.0)), "42");
    assert_eq!(runtime::trim_end(&n(42.0)), "42");
}

#[test]
fn split_helper() {
    assert_eq!(runtime::split(&s("a,b,c"), &s(","), &JsValue::Undefined), arr(vec![s("a"), s("b"), s("c")]));
    assert_eq!(runtime::split(&s("a.b.c"), &s("."), &JsValue::Undefined), arr(vec![s("a"), s("b"), s("c")]));
    assert_eq!(runtime::split(&s("a,"), &s(","), &JsValue::Undefined), arr(vec![s("a"), s("")]));
    assert_eq!(runtime::split(&s(",a"), &s(","), &JsValue::Undefined), arr(vec![s(""), s("a")]));
    assert_eq!(runtime::split(&s("abc"), &s(""), &JsValue::Undefined), arr(vec![s("a"), s("b"), s("c")]));
    assert_eq!(runtime::split(&s(""), &s(""), &JsValue::Undefined), arr(vec![]));
    assert_eq!(runtime::split(&s("abc"), &s(","), &JsValue::Undefined), arr(vec![s("abc")]));
    assert_eq!(runtime::split(&s("a,b,c"), &JsValue::Undefined, &JsValue::Undefined), arr(vec![s("a,b,c")]));
    assert_eq!(runtime::split(&s("a,b,c,d"), &s(","), &n(2.0)), arr(vec![s("a"), s("b")]));
    assert_eq!(runtime::split(&s("a,b"), &s(","), &n(0.0)), arr(vec![]));
    assert_eq!(runtime::split(&JsValue::Null, &s(","), &JsValue::Undefined), arr(vec![s("")]));
    assert_eq!(runtime::split(&n(42.0), &s(","), &JsValue::Undefined), arr(vec![s("42")]));
}

#[test]
fn starts_with_ends_with_positions() {
    // An omitted position is undefined; a `null` one is ToIntegerOrInfinity'd
    // to 0, so `endsWith`'s search ends at the start.
    assert!(runtime::starts_with(&s("hello world"), &s("hello"), &JsValue::Undefined));
    assert!(runtime::starts_with(&s("anything"), &s(""), &JsValue::Undefined));
    assert!(runtime::ends_with(&s("hello world"), &s("world"), &JsValue::Undefined));
    assert!(runtime::starts_with(&s("hello world"), &s("hello"), &JsValue::Null));
    assert!(!runtime::ends_with(&s("hello world"), &s("world"), &JsValue::Null));
    assert!(runtime::starts_with(&s("abc"), &s("b"), &n(1.0)));
    assert!(!runtime::starts_with(&s("abc"), &s("a"), &n(99.0)));
    assert!(runtime::starts_with(&s("abc"), &s("a"), &n(-5.0)));
    assert!(runtime::ends_with(&s("abc"), &s("b"), &n(2.0)));
    assert!(runtime::ends_with(&s("abc"), &s("c"), &n(99.0)));
    assert!(!runtime::ends_with(&s("abc"), &s("a"), &n(-1.0)));
}

#[test]
fn replace_helper() {
    assert_eq!(runtime::replace(&s("hello world"), &s("o"), &s("0")), "hell0 world");
    assert_eq!(runtime::replace(&s("abc"), &s(""), &s("X")), "Xabc");
    assert_eq!(runtime::replace(&s("ab"), &s("a"), &s("$&$1")), "a$1b");
}

#[test]
fn repeat_helper() {
    assert_eq!(runtime::repeat(&s("ab"), &n(3.0)), "ababab");
    assert_eq!(runtime::repeat(&s("ab"), &n(0.0)), "");
    assert_eq!(runtime::repeat(&s("ab"), &n(-2.0)), "");
    assert_eq!(runtime::repeat(&s("ab"), &n(2.9)), "abab");
}

#[test]
fn pad_start_pad_end() {
    assert_eq!(runtime::pad("42", &n(5.0), &s("0"), true), "00042");
    assert_eq!(runtime::pad("42", &n(5.0), &s("."), false), "42...");
    // An omitted pad string is a space; a `null` one is ToString'd.
    assert_eq!(runtime::pad("42", &n(5.0), &JsValue::Undefined, true), "   42");
    assert_eq!(runtime::pad("42", &n(5.0), &JsValue::Null, true), "nul42");
    assert_eq!(runtime::pad("x", &n(5.0), &s("ab"), true), "ababx");
    assert_eq!(runtime::pad("hello", &n(3.0), &s("0"), true), "hello");
    assert_eq!(runtime::pad("42", &n(5.0), &s(""), true), "42");
    assert_eq!(runtime::pad("7", &n(4.9), &s("0"), true), "0007");
}

#[test]
fn sort_structured_comparator_dispatch() {
    let items = arr(vec![
        obj(&[("name", s("c")), ("price", n(30.0))]),
        obj(&[("name", s("a")), ("price", n(10.0))]),
        obj(&[("name", s("b")), ("price", n(20.0))]),
    ]);
    let asc_opts = obj(&[("keys", arr(vec![obj(&[("key_kind", s("field")), ("key", s("price")), ("compare_type", s("numeric")), ("direction", s("asc"))])]))]);
    assert_eq!(
        runtime::sort(&items, &asc_opts),
        arr(vec![obj(&[("name", s("a")), ("price", n(10.0))]), obj(&[("name", s("b")), ("price", n(20.0))]), obj(&[("name", s("c")), ("price", n(30.0))])])
    );

    let desc_opts = obj(&[("keys", arr(vec![obj(&[("key_kind", s("field")), ("key", s("price")), ("compare_type", s("numeric")), ("direction", s("desc"))])]))]);
    assert_eq!(
        runtime::sort(&items, &desc_opts),
        arr(vec![obj(&[("name", s("c")), ("price", n(30.0))]), obj(&[("name", s("b")), ("price", n(20.0))]), obj(&[("name", s("a")), ("price", n(10.0))])])
    );

    let self_opts = obj(&[("keys", arr(vec![obj(&[("key_kind", s("self")), ("compare_type", s("numeric")), ("direction", s("asc"))])]))]);
    assert_eq!(runtime::sort(&arr(vec![n(3.0), n(1.0), n(2.0)]), &self_opts), arr(vec![n(1.0), n(2.0), n(3.0)]));

    // Mutation isolation.
    let src = arr(vec![obj(&[("price", n(3.0))]), obj(&[("price", n(1.0))]), obj(&[("price", n(2.0))])]);
    let price_asc = obj(&[("keys", arr(vec![obj(&[("key_kind", s("field")), ("key", s("price")), ("compare_type", s("numeric")), ("direction", s("asc"))])]))]);
    let mut out = runtime::sort(&src, &price_asc);
    if let JsValue::Array(v) = &mut out {
        v.push(obj(&[("price", n(99.0))]));
    }
    assert_eq!(src, arr(vec![obj(&[("price", n(3.0))]), obj(&[("price", n(1.0))]), obj(&[("price", n(2.0))])]));

    assert_eq!(runtime::sort(&JsValue::Null, &self_opts), arr(vec![]));
    let field_no_ct = obj(&[("keys", arr(vec![obj(&[("key_kind", s("field")), ("key", s("price"))])]))]);
    assert_eq!(runtime::sort(&arr(vec![]), &field_no_ct), arr(vec![]));
}

#[test]
fn sort_multi_key_tie_break() {
    let items = arr(vec![
        obj(&[("p", n(1.0)), ("name", s("b"))]),
        obj(&[("p", n(1.0)), ("name", s("a"))]),
        obj(&[("p", n(0.0)), ("name", s("c"))]),
    ]);
    let opts = obj(&[(
        "keys",
        arr(vec![
            obj(&[("key_kind", s("field")), ("key", s("p")), ("compare_type", s("numeric")), ("direction", s("asc"))]),
            obj(&[("key_kind", s("field")), ("key", s("name")), ("compare_type", s("string")), ("direction", s("asc"))]),
        ]),
    )]);
    assert_eq!(
        runtime::sort(&items, &opts),
        arr(vec![obj(&[("p", n(0.0)), ("name", s("c"))]), obj(&[("p", n(1.0)), ("name", s("a"))]), obj(&[("p", n(1.0)), ("name", s("b"))])])
    );
}

#[test]
fn sort_auto_compare() {
    let opts = obj(&[("keys", arr(vec![obj(&[("key_kind", s("self")), ("compare_type", s("auto")), ("direction", s("asc"))])]))]);
    assert_eq!(runtime::sort(&arr(vec![n(3.0), n(1.0), n(2.0)]), &opts), arr(vec![n(1.0), n(2.0), n(3.0)]));
    assert_eq!(
        runtime::sort(&arr(vec![s("charlie"), s("alice"), s("bob")]), &opts),
        arr(vec![s("alice"), s("bob"), s("charlie")])
    );
}

// ---------------------------------------------------------------------------
// EvalDelegationTest -- verifies the `*_eval` JSON-string seam wiring the
// `call_method` dispatch uses, not just the underlying `evaluator`
// functions already tested directly in tests/evaluator.rs /
// tests/eval_vectors.rs.
// ---------------------------------------------------------------------------

#[test]
fn sort_eval_delegates_to_evaluator() {
    let cmp = json!({
        "kind": "binary", "op": "-",
        "left": {"kind": "member", "object": {"kind": "identifier", "name": "a"}, "property": "v"},
        "right": {"kind": "member", "object": {"kind": "identifier", "name": "b"}, "property": "v"},
    });
    let items = arr(vec![obj(&[("v", n(3.0))]), obj(&[("v", n(1.0))]), obj(&[("v", n(2.0))])]);
    let out = evaluator::sort_by_json(&items, &cmp.to_string(), "a", "b", &evaluator::Env::new()).unwrap();
    let vs: Vec<f64> = out.iter().map(|x| num::to_f64(&x.as_object().unwrap()["v"])).collect();
    assert_eq!(vs, vec![1.0, 2.0, 3.0]);
}

#[test]
fn reduce_eval_delegates_to_evaluator() {
    let body = json!({"kind": "binary", "op": "+", "left": {"kind": "identifier", "name": "acc"}, "right": {"kind": "identifier", "name": "item"}});
    let items = arr(vec![n(1.0), n(2.0), n(3.0)]);
    let out = evaluator::fold_json(&items, &body.to_string(), "acc", "item", n(0.0), "left", &evaluator::Env::new()).unwrap();
    assert_eq!(out, n(6.0));
}

#[test]
fn filter_every_some_find_eval_delegate_to_evaluator() {
    let pred = json!({
        "kind": "binary", "op": ">=",
        "left": {"kind": "member", "object": {"kind": "identifier", "name": "u"}, "property": "age"},
        "right": {"kind": "literal", "value": 18},
    });
    let pred_json = pred.to_string();
    let rows = arr(vec![obj(&[("age", n(15.0))]), obj(&[("age", n(30.0))]), obj(&[("age", n(18.0))])]);

    let filtered = evaluator::filter_json(&rows, &pred_json, "u", &evaluator::Env::new()).unwrap();
    let ages: Vec<f64> = filtered.iter().map(|r| num::to_f64(&r.as_object().unwrap()["age"])).collect();
    assert_eq!(ages, vec![30.0, 18.0]);

    assert!(!evaluator::every_json(&rows, &pred_json, "u", &evaluator::Env::new()).unwrap());
    assert!(evaluator::some_json(&rows, &pred_json, "u", &evaluator::Env::new()).unwrap());
    let found = evaluator::find_json(&rows, &pred_json, "u", true, &evaluator::Env::new()).unwrap();
    assert_eq!(num::to_f64(&found.as_object().unwrap()["age"]), 30.0);
    assert_eq!(evaluator::find_index_json(&rows, &pred_json, "u", false, &evaluator::Env::new()).unwrap(), 2);
}

#[test]
fn flat_map_eval_and_map_eval_delegate_to_evaluator() {
    let field_node = json!({"kind": "member", "object": {"kind": "identifier", "name": "i"}, "property": "tags"});
    let rows = arr(vec![obj(&[("tags", arr(vec![s("a"), s("b")]))]), obj(&[("tags", arr(vec![s("c")]))])]);
    let out = evaluator::flat_map_json(&rows, &field_node.to_string(), "i", &evaluator::Env::new()).unwrap();
    assert_eq!(out, vec![s("a"), s("b"), s("c")]);

    let name_field = json!({"kind": "member", "object": {"kind": "identifier", "name": "u"}, "property": "name"});
    let users = arr(vec![obj(&[("name", s("Ada"))]), obj(&[("name", s("Grace"))])]);
    let out = evaluator::map_json(&users, &name_field.to_string(), "u", &evaluator::Env::new()).unwrap();
    assert_eq!(out, vec![s("Ada"), s("Grace")]);
}

// `runtime::is_element` -- the framework "is this a renderable element
// (not plain text)?" predicate `Slot`'s `asChild` pattern uses (#2266,
// #3012). Ported from the shared Perl runtime's `is_element`
// (packages/adapter-perl/lib/BarefootJS.pm), which the Mojolicious /
// Xslate adapters' own `isValidElement` primitives already call.
#[test]
fn is_element_helper() {
    assert!(runtime::is_element(&obj(&[("tag", s("div")), ("props", obj(&[]))])));
    // Case-insensitive key match, mirroring the Perl/Go/Ruby/Python ports.
    assert!(runtime::is_element(&obj(&[("Tag", s("div")), ("Props", obj(&[]))])));
    assert!(!runtime::is_element(&obj(&[("tag", s("div"))])));
    assert!(!runtime::is_element(&obj(&[("props", obj(&[]))])));
    // A passed-through JSX child is pre-rendered markup (a plain
    // `JsValue::String`) on this SSR model -- a non-empty string must NOT
    // read as an element, or `Slot`'s `asChild` guard would wrongly take
    // the element-merge branch.
    assert!(!runtime::is_element(&s("<span>hello</span>")));
    assert!(!runtime::is_element(&JsValue::Null));
    assert!(!runtime::is_element(&arr(vec![n(1.0), n(2.0), n(3.0)])));
}
