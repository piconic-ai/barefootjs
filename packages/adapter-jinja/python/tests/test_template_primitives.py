"""JS-compat helper coverage (#1189), ported from
packages/adapter-perl/t/template_primitives.t.

Covers the array/string method surface NOT already exercised byte-for-byte
by the shared golden vectors (`test_helper_vectors.py`) -- receiver-type
dispatch edge cases, mutation isolation (a helper must return a NEW list,
never alias the caller's), and the structured `sort` comparator dispatch.
"""

from __future__ import annotations

import json
import math
import unittest

from barefootjs import UNDEF, BarefootJS, is_undefined
from barefootjs import evaluator as _evaluator


class _PureBackend:
    def encode_json(self, data):
        return json.dumps(data, separators=(",", ":"), sort_keys=True)

    def mark_raw(self, s):
        return s

    def materialize(self, value):
        return value() if callable(value) else value

    def render_named(self, *args, **kwargs):
        return ""


def _is_nan(n):
    return isinstance(n, float) and n != n


class TemplatePrimitivesTest(unittest.TestCase):
    def setUp(self):
        self.bf = BarefootJS(None, {"backend": _PureBackend()})

    def test_mod_is_the_js_remainder(self):
        # JS `%` takes the dividend's sign; Python's `%` floors (#3474).
        self.assertEqual(self.bf.mod(-7, 2), -1)
        self.assertEqual(self.bf.mod(7, -2), 1)
        self.assertEqual(self.bf.mod(-7, -2), -1)
        self.assertEqual(self.bf.mod(-7.5, 2), -1.5)
        # Two int operands keep an int result, so it still indexes a list.
        self.assertIs(type(self.bf.mod(-7, 2)), int)
        self.assertTrue(_is_nan(self.bf.mod(7, 0)))
        self.assertTrue(_is_nan(self.bf.mod(float("nan"), 2)))
        self.assertTrue(_is_nan(self.bf.mod(float("inf"), 2)))

    def test_mod_keeps_the_sign_of_a_negative_zero_remainder(self):
        # JS gives -0 for a zero remainder of a negative dividend. It prints
        # "0" and indexes a list as 0, but converts to -0.0, so a later
        # division is -Infinity.
        for a, b in ((-4, 2), (-4, -2), (-4.0, 2), (self.bf.mod(-4, 2), 3)):
            r = self.bf.mod(a, b)
            self.assertEqual(math.copysign(1.0, float(r)), -1.0, f"{a!r} % {b!r}")
        r = self.bf.mod(-4, 2)
        self.assertIsInstance(r, int)
        self.assertEqual(["a", "b"][r], "a")
        self.assertEqual(self.bf.string(r), "0")
        self.assertEqual(json.dumps(r), "0")
        self.assertEqual(self.bf.number(r), 0.0)
        self.assertEqual(math.copysign(1.0, self.bf.number(r)), -1.0)
        # A non-negative dividend keeps the plain int 0.
        self.assertEqual(math.copysign(1.0, float(self.bf.mod(4, -2))), 1.0)

    def test_div_is_the_js_division(self):
        # JS `/` keeps the fraction; a zero divisor gives an infinity signed
        # by both operands, or NaN, where Python's `/` raises (#3474).
        self.assertEqual(self.bf.div(7, 2), 3.5)
        self.assertEqual(self.bf.div("6", 4), 1.5)
        self.assertEqual(self.bf.div(1, 0), math.inf)
        self.assertEqual(self.bf.div(-1, 0), -math.inf)
        self.assertEqual(self.bf.div(1, -0.0), -math.inf)
        self.assertEqual(self.bf.div(1, self.bf.mod(-4, 2)), -math.inf)
        self.assertTrue(_is_nan(self.bf.div(0, 0)))
        self.assertTrue(_is_nan(self.bf.div(float("nan"), 0)))
        # JS ToNumber: `null / 2` is 0, `undefined / 2` NaN.
        self.assertEqual(self.bf.div(None, 2), 0)
        self.assertTrue(_is_nan(self.bf.div(UNDEF, 2)))

    def test_evaluator_division_by_a_signed_zero(self):
        # `1 / (-4 % 2)` in a callback body: the infinity takes the zero's sign.
        num = lambda v: {"kind": "literal", "value": v, "literalType": "number"}
        rem = {"kind": "binary", "op": "%", "left": num(-4), "right": num(2)}
        quotient = {"kind": "binary", "op": "/", "left": num(1), "right": rem}
        self.assertEqual(_evaluator.evaluate(quotient, {}), float("-inf"))
        self.assertEqual(_evaluator.evaluate({**quotient, "left": num(-1)}, {}), float("inf"))

    def test_display_blanks_a_boolean(self):
        self.assertEqual(self.bf.display(True), "")
        self.assertEqual(self.bf.display(False), "")
        self.assertEqual(self.bf.display("none"), "none")
        self.assertEqual(self.bf.display(0), 0)
        self.assertIsNone(self.bf.display(None))

    def test_json(self):
        self.assertEqual(self.bf.json({"a": 1}), '{"a":1}')
        self.assertEqual(self.bf.json([1, 2, 3]), "[1,2,3]")
        self.assertEqual(self.bf.json("hi"), '"hi"')
        self.assertEqual(self.bf.json(None), "null")

    def test_json_numbers_use_js_notation(self):
        # #3787: `json.dumps` writes `-2.0` / `-4e-08` and the pure backend
        # here would raise on a non-finite float; JS writes neither.
        self.assertEqual(self.bf.json([self.bf.div(-4, 2), -0.5, -0.0]), "[-2,-0.5,0]")
        self.assertEqual(
            self.bf.json([-4e-8, -4e20, -4e21, -1e-6, -1e-7, 0.1 + 0.2]),
            "[-4e-8,-400000000000000000000,-4e+21,-0.000001,-1e-7,0.30000000000000004]",
        )
        self.assertEqual(self.bf.json({"b": [-2.0], "a": 10**21}), '{"a":1e+21,"b":[-2]}')
        self.assertEqual(self.bf.json(self.bf.div(-4, 0)), "null")
        self.assertEqual(
            self.bf.json([-math.inf, math.inf, math.nan, [-math.inf]]), "[null,null,null,[null]]"
        )
        self.assertEqual(self.bf.json(["-2.0", True, False, None]), '["-2.0",true,false,null]')

    def test_string(self):
        self.assertEqual(self.bf.string(42), "42")
        self.assertEqual(self.bf.string("hi"), "hi")
        self.assertEqual(self.bf.string(None), "")
        # Python has a real boolean type -- no Perl-style divergence.
        self.assertEqual(self.bf.string(True), "true")
        self.assertEqual(self.bf.string(False), "false")
        self.assertEqual(self.bf.string(1.0), "1")

    def test_number(self):
        self.assertEqual(self.bf.number("3.14"), 3.14)
        self.assertEqual(self.bf.number(42), 42)
        self.assertTrue(_is_nan(self.bf.number("not a num")))
        self.assertTrue(_is_nan(self.bf.number(None)))

    def test_floor_ceil_round(self):
        self.assertEqual(self.bf.floor(3.7), 3)
        self.assertEqual(self.bf.floor(-3.2), -4)
        self.assertTrue(_is_nan(self.bf.floor("not")))

        self.assertEqual(self.bf.ceil(3.1), 4)
        self.assertEqual(self.bf.ceil(-3.7), -3)
        self.assertTrue(_is_nan(self.bf.ceil("not")))

        self.assertEqual(self.bf.round(3.5), 4)
        self.assertEqual(self.bf.round(3.4), 3)
        # JS Math.round ties go toward +Infinity, not away from zero.
        self.assertEqual(self.bf.round(-1.5), -1)
        self.assertEqual(self.bf.round(-1.6), -2)
        self.assertTrue(_is_nan(self.bf.round("not")))

    def test_min_max_abs(self):
        # `Math.min(a, b)` / `Math.max(a, b)` (two-arg forms only) and
        # `Math.abs()` (#2168 math-methods). JS returns NaN if EITHER
        # min/max operand is NaN.
        self.assertEqual(self.bf.min(3, 7), 3)
        self.assertEqual(self.bf.min(7, 3), 3)
        self.assertEqual(self.bf.min(-2, -5), -5)
        self.assertTrue(_is_nan(self.bf.min("not", 5)))
        self.assertTrue(_is_nan(self.bf.min(5, "not")))

        self.assertEqual(self.bf.max(3, 7), 7)
        self.assertEqual(self.bf.max(7, 3), 7)
        self.assertEqual(self.bf.max(-2, -5), -2)
        self.assertTrue(_is_nan(self.bf.max("not", 5)))
        self.assertTrue(_is_nan(self.bf.max(5, "not")))

        self.assertEqual(self.bf.abs(-7.6), 7.6)
        self.assertEqual(self.bf.abs(7.6), 7.6)
        self.assertEqual(self.bf.abs(0), 0)
        self.assertTrue(_is_nan(self.bf.abs("not")))

    def test_includes_dispatch(self):
        # `Array.prototype.includes(x)` + `String.prototype.includes(sub)`
        # lower to the same `bf.includes(recv, elem)` shape -- see #1448
        # Tier A. `BarefootJS.includes` dispatches on `recv`'s Python type:
        # a `list` scans elements via `evaluator._same_value_zero` (#2075 --
        # SameValueZero, handling None/undefined parity, and no
        # numeric/string coercion -- see the cross-type cases below);
        # anything else (a `dict`, or a scalar) falls back to a substring
        # search via `js_string` coercion.
        self.assertTrue(self.bf.includes(["a", "b", "c"], "b"))
        self.assertFalse(self.bf.includes(["a", "b", "c"], "z"))
        self.assertTrue(self.bf.includes([1, 2, 3], 2))
        self.assertFalse(self.bf.includes([], "a"))
        self.assertTrue(self.bf.includes([None, "a"], None))
        self.assertFalse(self.bf.includes(["a", "b"], None))

        # SameValueZero never coerces across types.
        self.assertFalse(self.bf.includes([2], "2"))
        self.assertTrue(self.bf.includes([2], 2))
        self.assertTrue(self.bf.includes(["2"], "2"))

        self.assertTrue(self.bf.includes("hello world", "world"))
        self.assertFalse(self.bf.includes("hello world", "earth"))
        self.assertTrue(self.bf.includes("hello", ""))
        self.assertFalse(self.bf.includes("", "x"))
        self.assertFalse(self.bf.includes(None, "x"))

        self.assertFalse(self.bf.includes({"a": 1}, "a"))

    def test_index_of_last_index_of(self):
        arr = ["a", "b", "c", "b", "d"]
        self.assertEqual(self.bf.index_of(arr, "a"), 0)
        self.assertEqual(self.bf.index_of(arr, "b"), 1)
        self.assertEqual(self.bf.index_of(arr, "d"), 4)
        self.assertEqual(self.bf.index_of(arr, "z"), -1)
        self.assertEqual(self.bf.index_of([], "a"), -1)
        self.assertEqual(self.bf.index_of({"a": 1}, "a"), -1)

        self.assertEqual(self.bf.last_index_of(arr, "b"), 3)
        self.assertEqual(self.bf.last_index_of(arr, "a"), 0)
        self.assertEqual(self.bf.last_index_of(arr, "z"), -1)

        self.assertEqual(self.bf.index_of([None, "x", None], None), 0)
        self.assertEqual(self.bf.last_index_of([None, "x", None], None), 2)

    def test_at(self):
        arr = ["a", "b", "c"]
        self.assertEqual(self.bf.at(arr, 0), "a")
        self.assertEqual(self.bf.at(arr, 2), "c")
        self.assertEqual(self.bf.at(arr, -1), "c")
        self.assertEqual(self.bf.at(arr, -3), "a")
        self.assertTrue(is_undefined(self.bf.at(arr, 3)))
        self.assertTrue(is_undefined(self.bf.at(arr, -4)))
        self.assertTrue(is_undefined(self.bf.at([], 0)))
        self.assertTrue(is_undefined(self.bf.at(None, 0)))
        self.assertTrue(is_undefined(self.bf.at({"a": 1}, 0)))

    def test_string_index_methods_count_utf16_units(self):
        # #3613: string receivers count UTF-16 code units, like JS.
        self.assertEqual(self.bf.index_of("banana", "an"), 1)
        self.assertEqual(self.bf.index_of("日本語", "本"), 1)
        self.assertEqual(self.bf.index_of("a😀b", "b"), 3)
        self.assertEqual(self.bf.index_of("abc", "z"), -1)
        self.assertEqual(self.bf.index_of("abc", ""), 0)
        self.assertEqual(self.bf.index_of("ab", "abc"), -1)
        self.assertEqual(self.bf.last_index_of("banana", "an"), 3)
        self.assertEqual(self.bf.last_index_of("a😀b😀", "😀"), 4)
        self.assertEqual(self.bf.last_index_of("abc", ""), 3)
        self.assertEqual(self.bf.last_index_of("aaa", "aa"), 1)
        self.assertEqual(self.bf.at("日本語", -1), "語")
        self.assertEqual(self.bf.at("a😀b", -1), "b")
        self.assertEqual(self.bf.at("a😀b", 3), "b")
        self.assertTrue(is_undefined(self.bf.at("abc", 3)))
        self.assertTrue(is_undefined(self.bf.at("", 0)))
        # Half of a surrogate pair: U+FFFD where JS keeps a lone surrogate
        # (pinned divergence, limitation `string-at-lone-surrogate`).
        self.assertEqual(self.bf.at("a😀b", 1), "\ufffd")
        self.assertTrue(self.bf.starts_with("日本語", "本", 1))
        self.assertTrue(self.bf.starts_with("a😀b", "b", 3))
        self.assertFalse(self.bf.starts_with("a😀b", "b", 2))
        self.assertTrue(self.bf.ends_with("日本語", "本", 2))
        self.assertTrue(self.bf.ends_with("a😀b", "😀", 3))
        self.assertFalse(self.bf.ends_with("a😀b", "a", 2))

    def test_string_index_methods_non_finite_positions(self):
        # ToIntegerOrInfinity: NaN is 0, ±Infinity is out of range,
        # fractions truncate toward zero -- never a ValueError.
        nan, inf = float("nan"), float("inf")
        self.assertEqual(self.bf.at("abc", nan), "a")
        self.assertTrue(is_undefined(self.bf.at("abc", inf)))
        self.assertTrue(is_undefined(self.bf.at("abc", -inf)))
        self.assertEqual(self.bf.at("abc", 1.9), "b")
        self.assertEqual(self.bf.at("abc", -1.5), "c")
        self.assertTrue(self.bf.starts_with("abc", "a", nan))
        self.assertTrue(self.bf.starts_with("abc", "", inf))
        self.assertFalse(self.bf.ends_with("abc", "c", nan))
        self.assertTrue(self.bf.ends_with("abc", "c", inf))

    def test_concat_mutation_isolation(self):
        self.assertEqual(self.bf.concat(["a", "b"], ["c", "d"]), ["a", "b", "c", "d"])
        self.assertEqual(self.bf.concat(None, ["a"]), ["a"])
        self.assertEqual(self.bf.concat(["a"], None), ["a"])

        left = ["a", "b"]
        right = ["c", "d"]
        out = self.bf.concat(left, right)
        out.append("mutated")
        self.assertEqual(left, ["a", "b"])
        self.assertEqual(right, ["c", "d"])

    def test_slice_mutation_isolation_and_clamping(self):
        arr = ["a", "b", "c", "d", "e"]
        self.assertEqual(self.bf.slice(arr, 1, 3), ["b", "c"])
        # An absent end is `UNDEF` (the slice runs to the end); a `null` end
        # is ToIntegerOrInfinity'd to 0, as JS does.
        self.assertEqual(self.bf.slice(arr, 2, UNDEF), ["c", "d", "e"])
        self.assertEqual(self.bf.slice(arr, 2), ["c", "d", "e"])
        self.assertEqual(self.bf.slice(arr, -2, UNDEF), ["d", "e"])
        self.assertEqual(self.bf.slice(arr, 2, None), [])
        self.assertEqual(self.bf.slice(arr, None, 2), ["a", "b"])
        self.assertEqual(self.bf.slice(arr, 0, -1), ["a", "b", "c", "d"])
        self.assertEqual(self.bf.slice(arr, 100, UNDEF), [])
        self.assertEqual(self.bf.slice(arr, 3, 1), [])
        self.assertEqual(self.bf.slice(None, 0, UNDEF), [])

        src = ["a", "b", "c"]
        out = self.bf.slice(src, 0, 2)
        out.append("mutated")
        self.assertEqual(src, ["a", "b", "c"])

    def test_slice_string_receiver(self):
        # The `string-slice` divergence (#2182): a string receiver used
        # to fall through the array-only branch and return an empty
        # list instead of a substring.
        word = "barefootjs"
        self.assertEqual(self.bf.slice(word, 0, 4), "bare")
        self.assertEqual(self.bf.slice(word, -4, UNDEF), "otjs")
        self.assertEqual(self.bf.slice(word, 4, UNDEF), "footjs")
        self.assertEqual(self.bf.slice(word, 5, 2), "")
        # Multi-byte: index by character, not byte.
        self.assertEqual(self.bf.slice("héllo", 0, 2), "hé")

    def test_reverse_mutation_isolation(self):
        self.assertEqual(self.bf.reverse(["a", "b", "c"]), ["c", "b", "a"])
        self.assertEqual(self.bf.reverse([]), [])

        src = ["a", "b", "c"]
        out = self.bf.reverse(src)
        out.append("mutated")
        self.assertEqual(src, ["a", "b", "c"])
        self.assertEqual(self.bf.reverse(None), [])

    def test_trim(self):
        self.assertEqual(self.bf.trim("   padded   "), "padded")
        self.assertEqual(self.bf.trim(""), "")
        self.assertEqual(self.bf.trim(None), "")
        self.assertEqual(self.bf.trim({"a": 1}), "")
        self.assertEqual(self.bf.trim(42), "42")

    def test_trim_start_and_trim_end(self):
        # The one-sided siblings of `trim` above (#2183). Padding BOTH
        # sides so a swapped side fails visibly.
        self.assertEqual(self.bf.trim_start("   padded   "), "padded   ")
        self.assertEqual(self.bf.trim_end("   padded   "), "   padded")
        self.assertEqual(self.bf.trim_start(""), "")
        self.assertEqual(self.bf.trim_end(""), "")
        self.assertEqual(self.bf.trim_start(None), "")
        self.assertEqual(self.bf.trim_end(None), "")
        self.assertEqual(self.bf.trim_start({"a": 1}), "")
        self.assertEqual(self.bf.trim_end([1, 2]), "")

    def test_split(self):
        self.assertEqual(self.bf.split("a,b,c", ","), ["a", "b", "c"])
        self.assertEqual(self.bf.split("a.b.c", "."), ["a", "b", "c"])
        self.assertEqual(self.bf.split("a,", ","), ["a", ""])
        self.assertEqual(self.bf.split(",a", ","), ["", "a"])
        self.assertEqual(self.bf.split("abc", ""), ["a", "b", "c"])
        self.assertEqual(self.bf.split("", ""), [])
        self.assertEqual(self.bf.split("abc", ","), ["abc"])
        self.assertEqual(self.bf.split("a,b,c"), ["a,b,c"])
        self.assertEqual(self.bf.split("a,b,c,d", ",", 2), ["a", "b"])
        self.assertEqual(self.bf.split("a,b", ",", 0), [])
        self.assertEqual(self.bf.split(None, ","), [""])
        self.assertEqual(self.bf.split(42, ","), ["42"])

    def test_starts_with_ends_with_positions(self):
        self.assertTrue(self.bf.starts_with("hello world", "hello"))
        self.assertTrue(self.bf.starts_with("anything", ""))
        self.assertTrue(self.bf.ends_with("hello world", "world"))
        self.assertTrue(self.bf.starts_with("abc", "b", 1))
        self.assertFalse(self.bf.starts_with("abc", "a", 99))
        self.assertTrue(self.bf.starts_with("abc", "a", -5))
        self.assertTrue(self.bf.ends_with("abc", "b", 2))
        self.assertTrue(self.bf.ends_with("abc", "c", 99))
        self.assertFalse(self.bf.ends_with("abc", "a", -1))

    def test_replace(self):
        self.assertEqual(self.bf.replace("hello world", "o", "0"), "hell0 world")
        self.assertEqual(self.bf.replace("abc", "", "X"), "Xabc")
        self.assertEqual(self.bf.replace("ab", "a", "$&$1"), "a$1b")

    def test_repeat(self):
        self.assertEqual(self.bf.repeat("ab", 3), "ababab")
        self.assertEqual(self.bf.repeat("ab", 0), "")
        self.assertEqual(self.bf.repeat("ab", -2), "")
        self.assertEqual(self.bf.repeat("ab", 2.9), "abab")

    def test_pad_start_pad_end(self):
        self.assertEqual(self.bf.pad_start("42", 5, "0"), "00042")
        self.assertEqual(self.bf.pad_end("42", 5, "."), "42...")
        self.assertEqual(self.bf.pad_start("42", 5), "   42")
        self.assertEqual(self.bf.pad_start("x", 5, "ab"), "ababx")
        self.assertEqual(self.bf.pad_start("hello", 3, "0"), "hello")
        self.assertEqual(self.bf.pad_start("42", 5, ""), "42")
        self.assertEqual(self.bf.pad_start("7", 4.9, "0"), "0007")

    def test_sort_structured_comparator_dispatch(self):
        items = [
            {"name": "c", "price": 30},
            {"name": "a", "price": 10},
            {"name": "b", "price": 20},
        ]
        self.assertEqual(
            self.bf.sort(
                items,
                {"keys": [{"key_kind": "field", "key": "price", "compare_type": "numeric", "direction": "asc"}]},
            ),
            [{"name": "a", "price": 10}, {"name": "b", "price": 20}, {"name": "c", "price": 30}],
        )
        self.assertEqual(
            self.bf.sort(
                items,
                {"keys": [{"key_kind": "field", "key": "price", "compare_type": "numeric", "direction": "desc"}]},
            ),
            [{"name": "c", "price": 30}, {"name": "b", "price": 20}, {"name": "a", "price": 10}],
        )
        self.assertEqual(
            self.bf.sort([3, 1, 2], {"keys": [{"key_kind": "self", "compare_type": "numeric", "direction": "asc"}]}),
            [1, 2, 3],
        )

        # Mutation isolation.
        src = [{"price": 3}, {"price": 1}, {"price": 2}]
        out = self.bf.sort(
            src, {"keys": [{"key_kind": "field", "key": "price", "compare_type": "numeric", "direction": "asc"}]}
        )
        out.append({"price": 99})
        self.assertEqual(src, [{"price": 3}, {"price": 1}, {"price": 2}])

        self.assertEqual(
            self.bf.sort(None, {"keys": [{"key_kind": "self", "compare_type": "numeric", "direction": "asc"}]}), []
        )
        self.assertEqual(self.bf.sort([], {"keys": [{"key_kind": "field", "key": "price"}]}), [])

    def test_sort_multi_key_tie_break(self):
        items = [{"p": 1, "name": "b"}, {"p": 1, "name": "a"}, {"p": 0, "name": "c"}]
        self.assertEqual(
            self.bf.sort(
                items,
                {
                    "keys": [
                        {"key_kind": "field", "key": "p", "compare_type": "numeric", "direction": "asc"},
                        {"key_kind": "field", "key": "name", "compare_type": "string", "direction": "asc"},
                    ]
                },
            ),
            [{"p": 0, "name": "c"}, {"p": 1, "name": "a"}, {"p": 1, "name": "b"}],
        )

    def test_sort_auto_compare(self):
        self.assertEqual(
            self.bf.sort([3, 1, 2], {"keys": [{"key_kind": "self", "compare_type": "auto", "direction": "asc"}]}),
            [1, 2, 3],
        )
        self.assertEqual(
            self.bf.sort(
                ["charlie", "alice", "bob"],
                {"keys": [{"key_kind": "self", "compare_type": "auto", "direction": "asc"}]},
            ),
            ["alice", "bob", "charlie"],
        )


class EvalDelegationTest(unittest.TestCase):
    """Verifies `bf.*_eval` methods correctly delegate to the `evaluator`
    module (JSON-string seam wiring), not just the underlying evaluator
    functions tested directly in test_evaluator.py / test_eval_vectors.py."""

    def setUp(self):
        self.bf = BarefootJS(None, {"backend": _PureBackend()})

    def _node(self, **kwargs):
        return kwargs

    def test_sort_eval(self):
        cmp = self._node(
            kind="binary",
            op="-",
            left={"kind": "member", "object": {"kind": "identifier", "name": "a"}, "property": "v"},
            right={"kind": "member", "object": {"kind": "identifier", "name": "b"}, "property": "v"},
        )
        out = self.bf.sort_eval([{"v": 3}, {"v": 1}, {"v": 2}], json.dumps(cmp), "a", "b")
        self.assertEqual([x["v"] for x in out], [1, 2, 3])

    def test_reduce_eval(self):
        body = self._node(
            kind="binary",
            op="+",
            left={"kind": "identifier", "name": "acc"},
            right={"kind": "identifier", "name": "item"},
        )
        out = self.bf.reduce_eval([1, 2, 3], json.dumps(body), "acc", "item", 0)
        self.assertEqual(out, 6)

    def test_filter_every_some_find_eval(self):
        pred = self._node(
            kind="binary",
            op=">=",
            left={"kind": "member", "object": {"kind": "identifier", "name": "u"}, "property": "age"},
            right={"kind": "literal", "value": 18},
        )
        pred_json = json.dumps(pred)
        rows = [{"age": 15}, {"age": 30}, {"age": 18}]
        self.assertEqual([r["age"] for r in self.bf.filter_eval(rows, pred_json, "u")], [30, 18])
        self.assertFalse(self.bf.every_eval(rows, pred_json, "u"))
        self.assertTrue(self.bf.some_eval(rows, pred_json, "u"))
        self.assertEqual(self.bf.find_eval(rows, pred_json, "u")["age"], 30)
        self.assertEqual(self.bf.find_index_eval(rows, pred_json, "u", forward=False), 2)

    def test_flat_map_eval_and_map_eval(self):
        field = self._node(kind="member", object={"kind": "identifier", "name": "i"}, property="tags")
        rows = [{"tags": ["a", "b"]}, {"tags": ["c"]}]
        self.assertEqual(self.bf.flat_map_eval(rows, json.dumps(field), "i"), ["a", "b", "c"])

        name_field = self._node(kind="member", object={"kind": "identifier", "name": "u"}, property="name")
        users = [{"name": "Ada"}, {"name": "Grace"}]
        self.assertEqual(self.bf.map_eval(users, json.dumps(name_field), "u"), ["Ada", "Grace"])

    def test_is_element(self):
        # `bf.is_element` -- the framework "is this a renderable element
        # (not plain text)?" predicate `Slot`'s `asChild` pattern uses
        # (#2266, #3012). Ported from the shared Perl runtime's
        # `is_element` (packages/adapter-perl/lib/BarefootJS.pm), which
        # the Mojolicious / Xslate adapters' own `isValidElement`
        # primitives already call.
        self.assertTrue(self.bf.is_element({"tag": "div", "props": {}}))
        # Case-insensitive key match, mirroring the Perl/Go/Ruby ports.
        self.assertTrue(self.bf.is_element({"Tag": "div", "Props": {}}))
        self.assertFalse(self.bf.is_element({"tag": "div"}))
        self.assertFalse(self.bf.is_element({"props": {}}))
        # A passed-through JSX child is pre-rendered markup (a plain str)
        # on this SSR model -- a non-empty string must NOT read as an
        # element, or `Slot`'s `asChild` guard would wrongly take the
        # element-merge branch.
        self.assertFalse(self.bf.is_element("<span>hello</span>"))
        self.assertFalse(self.bf.is_element(None))
        self.assertFalse(self.bf.is_element([1, 2, 3]))


if __name__ == "__main__":
    unittest.main()
