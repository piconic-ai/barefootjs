"""Python port of packages/adapter-perl/lib/BarefootJS/Evaluator.pm.

Lightweight evaluator for the pure ``ParsedExpr`` subset, scoped to
higher-order callback bodies (reduce / sort / map / filter / find
``(...) => expr``) -- issue #2018. Templates cannot carry a lambda in
expression position, which is why the adapters historically special-cased
these callbacks into fixed shapes (bf_sort's comparator catalogue,
bf_reduce's +/* fold). Instead, the callback BODY rides as a pure
``ParsedExpr`` subtree (the structured IR the compiler already produces) and
is evaluated here against an environment (``{acc, item, ...captured free
vars}``).

ONE shared implementation across all backends (mirrors the Perl module,
which is shared by the Mojo + Xslate Perl backends), living alongside
``search_params.py`` in the engine-agnostic core. The accepted subset and
its semantics are documented in ``spec/compiler.md`` ("ParsedExpr Evaluator
Semantics") and pinned isomorphically by the cross-language golden vectors
(``packages/adapter-tests/vectors/eval-vectors.json``), shared with
the Go evaluator (bf.go) and the Perl evaluator -- same input -> same output.

The coercion below is JS-faithful (ToNumber / ToString / ToBoolean, strict
equality) and deliberately distinct from the divergent ``bf.string`` /
``bf.number`` helpers in ``runtime.py``, so the contract is unambiguous and
every template adapter stays byte-equal with each other and with Go.

Unlike the Perl port, this module does NOT need a separate SV-flag trick
(``B::svref_2object`` in Evaluator.pm) to tell the JS *string* "10" from the
JS *number* 10: Python's ``json.loads`` already decodes a JSON string to
``str`` and a JSON number to ``int``/``float``, so the type distinction is
native. ``bool`` is checked before the general numeric branch everywhere
below because Python's ``bool`` is a subclass of ``int``.

This module intentionally does NOT import ``runtime.py`` (and vice versa is
fine -- ``runtime.py`` imports this module for the ``*_eval`` helpers), to
mirror the Perl structure: ``Evaluator.pm`` is a standalone unit with no
dependency on ``BarefootJS.pm``.
"""

from __future__ import annotations

import functools
import json as _json
import math
import re
from typing import Any

# ---------------------------------------------------------------------------
# JS `undefined` (spec/js-undefined-value.md). Host `None` is JS `null`; JS
# `undefined` is one sentinel value, `UNDEF`, created only where JS reads one
# (a missing field, an out-of-range index, the `undefined` identifier, a
# `find` with no result, an omitted prop). The Jinja backend's `JsUndefined`
# (a `ChainableUndefined` subclass registered as the Environment's
# `undefined`) is that value. This module and `runtime.py` stay engine-free:
# they recognize it by a class marker, `_bf_js_undefined`, and produce it
# through `undefined()`, which returns the instance `backend_jinja` registers
# with `register_undefined` at import. The engine-free `_FallbackUndefined`
# stands in only before that registration, which `barefootjs/__init__.py`
# performs before any caller can reach this module.
# ---------------------------------------------------------------------------

UNDEFINED_MARKER = "_bf_js_undefined"


class _FallbackUndefined:
    """An engine-free `undefined`: falsy, prints as `""`, iterates as
    empty. Replaced by the backend's own sentinel at import."""

    __slots__ = ()
    _bf_js_undefined = True

    def __bool__(self) -> bool:
        return False

    def __str__(self) -> str:
        return ""

    def __html__(self) -> str:
        return ""

    def __repr__(self) -> str:
        return "UNDEF"

    def __iter__(self):
        return iter(())

    def __len__(self) -> int:
        return 0

    def __eq__(self, other: Any) -> bool:
        return is_undefined(other)

    def __hash__(self) -> int:
        return hash(UNDEFINED_MARKER)


_UNDEFINED: list = [_FallbackUndefined()]


def register_undefined(value: Any) -> None:
    """Make `value` (an instance of a class carrying the marker) the
    `undefined` this module and the runtime produce."""
    if not is_undefined(value):
        raise TypeError(f"{value!r} does not carry the {UNDEFINED_MARKER} marker")
    _UNDEFINED[0] = value


def undefined() -> Any:
    """The JS `undefined` sentinel (`UNDEF`)."""
    return _UNDEFINED[0]


def is_undefined(v: Any) -> bool:
    """JS `v === undefined`. The marker is read on the class: an Undefined
    instance answers every attribute read with itself."""
    return getattr(type(v), UNDEFINED_MARKER, False) is True


def is_undef_sentinel(v: Any) -> bool:
    """Whether a JSON-decoded value is the `{"$undef": true}` sentinel that a
    manifest's `ssrDefaults` (and the golden vectors) spell JS `undefined`
    with (spec/js-undefined-value.md, "JSON encoding for vectors")."""
    return isinstance(v, dict) and len(v) == 1 and v.get("$undef") is True


def decode_undefined(v: Any) -> Any:
    """`v` with every `{"$undef": true}` sentinel, at any depth, replaced by
    `UNDEF`; a sentinel inside a dict is a present key holding `undefined`.
    Every other dict key that begins with `$$` loses one leading `$`: the
    manifest encoder escapes a seed's own `$`-prefixed keys that way, so data
    shaped like the sentinel stays data."""
    if is_undef_sentinel(v):
        return undefined()
    if isinstance(v, list):
        return [decode_undefined(x) for x in v]
    if isinstance(v, dict):
        return {_unescape_key(k): decode_undefined(x) for k, x in v.items()}
    return v


def _unescape_key(k: Any) -> Any:
    return k[1:] if isinstance(k, str) and k.startswith("$$") else k


def is_null(v: Any) -> bool:
    """JS `v === null`: host `None`."""
    return v is None


def is_nullish(v: Any) -> bool:
    """JS `v == null`: `null` or `undefined`."""
    return v is None or is_undefined(v)

# ---------------------------------------------------------------------------
# JS numeric-string grammar (mirrors Perl's Scalar::Util::looks_like_number).
# Exposed (not underscore-prefixed) so runtime.py's JS-`Number()`-diverging
# `number()` helper can reuse the exact same "does this string look like a
# number" classifier -- the two modules apply different coercion RULES
# (Evaluator is JS-faithful; runtime.number() deliberately returns NaN for
# undef/empty-string) but share the same underlying string grammar, just as
# both Perl modules share one imported `Scalar::Util::looks_like_number`.
# ---------------------------------------------------------------------------
_NUM_RE = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")
_INF_NAN_RE = re.compile(r"^[+-]?(inf(inity)?|nan)$", re.IGNORECASE)


def looks_like_number(s: str) -> bool:
    """Mirror Scalar::Util::looks_like_number for a (possibly padded) string."""
    t = s.strip()
    if t == "":
        return False
    return bool(_NUM_RE.match(t) or _INF_NAN_RE.match(t))


def parse_number_literal(s: str) -> float:
    """Parse a string already known to satisfy `looks_like_number` into a float."""
    t = s.strip()
    if _INF_NAN_RE.match(t):
        low = t.lower()
        if "nan" in low:
            return float("nan")
        return float("-inf") if low.startswith("-") else float("inf")
    return float(t)


# ---------------------------------------------------------------------------
# evaluate(node, env): evaluate a decoded ParsedExpr node (a dict keyed by
# `kind`) against the environment dict, returning a Python value (float, str,
# bool, None for null, list, dict). The matching JSON entry point is
# eval_json() below.
# ---------------------------------------------------------------------------


def evaluate(node: Any, env: dict) -> Any:
    if not isinstance(node, dict):
        return None
    kind = node.get("kind") or ""

    if kind == "literal":
        return node.get("value")
    if kind == "identifier":
        # An unbound name reads as `undefined`: the unshadowed `undefined`
        # identifier is the constant, and a free variable the env does not
        # bind is absent (spec/js-undefined-value.md, section 2).
        name = node.get("name")
        return env[name] if name in env else undefined()
    if kind == "binary":
        return _binary(
            node.get("op"),
            evaluate(node.get("left"), env),
            evaluate(node.get("right"), env),
        )
    if kind == "unary":
        return _unary(node.get("op"), evaluate(node.get("argument"), env))
    if kind == "logical":
        op = node.get("op")
        left = evaluate(node.get("left"), env)
        if op == "&&":
            return evaluate(node.get("right"), env) if _truthy(left) else left
        if op == "||":
            return left if _truthy(left) else evaluate(node.get("right"), env)
        # `??` coalesces both nils.
        return evaluate(node.get("right"), env) if is_nullish(left) else left
    if kind == "conditional":
        return (
            evaluate(node.get("consequent"), env)
            if _truthy(evaluate(node.get("test"), env))
            else evaluate(node.get("alternate"), env)
        )
    if kind == "member":
        return _read_property(evaluate(node.get("object"), env), node.get("property"))
    if kind == "index-access":
        return _read_index(
            evaluate(node.get("object"), env), evaluate(node.get("index"), env)
        )
    if kind == "call":
        nested = _array_callback_call(node)
        if nested is not None:
            method, object_node, arrow_node = nested
            return _array_callback(method, object_node, arrow_node, env)
        name = _builtin_name(node.get("callee"))
        if not name:
            return None
        args = [evaluate(a, env) for a in node.get("args") or []]
        return _call_builtin(name, args)
    if kind == "template-literal":
        out = []
        for p in node.get("parts") or []:
            if (p.get("type") or "") == "string":
                out.append(p.get("value") or "")
            else:
                out.append(_to_string(evaluate(p.get("expr"), env)))
        return "".join(out)
    if kind == "array-literal":
        return [evaluate(e, env) for e in node.get("elements") or []]
    if kind == "object-literal":
        # Each entry carries its own "kind" ("prop" | "spread", #2696 Step
        # 2) -- the same encoding the Go evaluator (eval.go) and the raw
        # ParsedExpr shape the eval-vectors.json golden corpus carry, so
        # this one decoder serves both a compiled `*_eval` payload and the
        # golden-vector JSON directly. A "spread" evaluates its "expr" and
        # shallow-merges the result's own keys (a non-dict result --
        # including a null/undefined JS spread source -- is a no-op); a
        # "prop" sets one key. Later entries win on a shared key, in source
        # order, matching JS object-spread exactly.
        out: dict = {}
        for prop in node.get("properties") or []:
            if (prop.get("kind") or "") == "spread":
                spread = evaluate(prop.get("expr"), env)
                if isinstance(spread, dict):
                    out.update(spread)
                continue
            out[prop.get("key")] = evaluate(prop.get("value"), env)
        return out
    if kind == "array-method":
        method = node.get("method") or ""
        if method == "includes":
            args = node.get("args") or []
            if len(args) == 1:
                # `.includes(x)` (#2075) -- the one `array-method` in the
                # evaluator subset, shared between `Array.prototype.includes`
                # (SameValueZero membership) and `String.prototype.includes`
                # (substring search), matching the receiver-type dispatch the SSR
                # template lowering does at runtime (`bf.includes`). Mirrors the
                # JS reference's `includes()` (eval-reference.ts) and the Perl
                # port's identical `array-method`/`includes` arm
                # (Evaluator.pm).
                obj = evaluate(node.get("object"), env)
                needle = evaluate(args[0], env)
                if isinstance(obj, list):
                    return _bool(any(_same_value_zero(el, needle) for el in obj))
                if _is_string(obj):
                    return _bool(_to_string(needle) in obj)
                # Any other receiver is not a JS `.includes` target -- degrade
                # to false rather than raising, mirroring the reference.
                return _bool(False)
        elif method == "join":
            # `.join(sep?)` (#2094): a plain `array-method` node alongside
            # `includes` above. JS semantics: an omitted or `undefined`
            # separator is `,`, a `null` one is ToString'd (`"null"`); a
            # `null`/`undefined` element joins as `''` -- NOT the string a
            # bare `_to_string` call would produce, so that special case is
            # applied here, before stringifying, rather than inside
            # `_to_string` itself.
            args = node.get("args") or []
            sep_value = evaluate(args[0], env) if len(args) >= 1 else undefined()
            sep = "," if is_undefined(sep_value) else _to_string(sep_value)
            obj = evaluate(node.get("object"), env)
            arr = obj if isinstance(obj, list) else []
            return sep.join("" if is_nullish(el) else _to_string(el) for el in arr)

    # arrow-fn / higher-order / unsupported array-method: a callback body
    # containing these is refused upstream (BF101); never reached here.
    return None


def eval_json(json_str: str, env: dict) -> Any:
    """Decode a ParsedExpr JSON string and evaluate it. Mirrors the Go EvalExpr
    entry point and Perl's eval_json."""
    return evaluate(_json.loads(json_str), env)


# ---------------------------------------------------------------------------
# JS value classification.
# ---------------------------------------------------------------------------


def _is_string(v: Any) -> bool:
    return isinstance(v, str)


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _nan() -> float:
    return float("nan")


# ---------------------------------------------------------------------------
# JS coercion primitives (ToNumber / ToString / ToBoolean).
# ---------------------------------------------------------------------------


def _to_number(v: Any) -> float:
    if v is None:
        return 0.0
    if is_undefined(v):
        return _nan()
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if _is_number(v):
        return float(v)
    if isinstance(v, str):
        return _string_to_number(v)
    return _nan()  # list / dict


# JS StringToNumber's grammar (ECMA-262 StringNumericLiteral), ASCII digits
# only: a signed decimal literal with an optional exponent, the exact
# spelling `Infinity`, or an unsigned `0x` / `0o` / `0b` integer. Distinct from
# `looks_like_number`, which the display helper `number()` keeps (it mirrors
# Perl's and accepts `inf` / `nan`).
_JS_DECIMAL_RE = re.compile(r"[+-]?(?:Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)")
_JS_RADIX_RE = re.compile(r"0(?:[xX][0-9a-fA-F]+|[oO][0-7]+|[bB][01]+)")


def _string_to_number(s: str) -> float:
    t = s.strip()
    if t == "":
        return 0.0
    if _JS_RADIX_RE.fullmatch(t):
        try:
            return float(int(t, 0))
        except OverflowError:
            return math.inf
    if _JS_DECIMAL_RE.fullmatch(t):
        if t.lstrip("+-") == "Infinity":
            return -math.inf if t.startswith("-") else math.inf
        return float(t)
    return _nan()


def _format_number(n: float) -> str:
    # JS `Number::toString` for a finite number. Python's `repr(float)` gives
    # the shortest round-trip digits (the same digits JS engines pick); only
    # the notation differs. JS prints decimal within [1e-6, 1e21) and an
    # unpadded lower-case exponent outside it (`1.23456789e-7`,
    # `1.23456789e+21`), where `repr` switches to an exponent below 1e-4 and
    # pads it (`1.23456789e-06`) (#3380).
    if n == 0:
        return "0"
    # Exact integers print as such; beyond 2**53 JS prints the shortest
    # digits padded with zeros (`12345678901234567000`), not the exact value.
    if n == int(n) and abs(n) < 2**53:
        return str(int(n))
    return _js_notation(repr(n))


def _js_notation(shortest: str) -> str:
    # Re-spell a shortest round-trip decimal (`[-]d[.ddd][e[+-]x]`) with the
    # ECMA-262 Number::toString notation rules (step 6-10): `digits` holds the
    # significant digits, `point` where the decimal point falls in them.
    sign = "-" if shortest.startswith("-") else ""
    body = shortest.lstrip("-")
    mantissa, _, exp = body.lower().partition("e")
    int_part, _, frac_part = mantissa.partition(".")
    raw = int_part + frac_part
    point = len(int_part) + (int(exp) if exp else 0)
    digits = raw.lstrip("0")
    point -= len(raw) - len(digits)
    digits = digits.rstrip("0") or "0"
    k = len(digits)
    if k <= point <= 21:
        out = digits + "0" * (point - k)
    elif 0 < point <= 21:
        out = digits[:point] + "." + digits[point:]
    elif -6 < point <= 0:
        out = "0." + "0" * (-point) + digits
    else:
        e = point - 1
        out = digits[0] + ("." + digits[1:] if k > 1 else "") + "e" + ("+" if e >= 0 else "-") + str(abs(e))
    return sign + out


def _to_string(v: Any) -> str:
    if v is None:
        return "null"
    if is_undefined(v):
        return "undefined"
    if isinstance(v, bool):
        return "true" if v else "false"
    if _is_number(v):
        n = float(v)
        if n != n:
            return "NaN"
        if n == float("inf"):
            return "Infinity"
        if n == float("-inf"):
            return "-Infinity"
        return _format_number(n)
    if isinstance(v, (list, tuple)):
        # Array.prototype.toString is join(","): a nil element prints as "",
        # and a nested array flattens through its own join.
        return ",".join("" if is_nullish(el) else _to_string(el) for el in v)
    if isinstance(v, dict):
        return "[object Object]"
    return str(v)


def _is_object(v: Any) -> bool:
    """An array or object: ToPrimitive gives its ToString, so `+` over it
    concatenates."""
    return isinstance(v, (list, tuple, dict))


def _truthy(v: Any) -> bool:
    if is_nullish(v):
        return False
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        n = float(v)
        return n == n and n != 0  # nonzero and not NaN
    if isinstance(v, str):
        return v != ""  # incl. the truthy "0"
    return True  # arrays / objects are always truthy in JS


def _bool(t: Any) -> bool:
    return bool(t)


# ---------------------------------------------------------------------------
# Operators
# ---------------------------------------------------------------------------


def _binary(op: str, l: Any, r: Any) -> Any:
    if op == "+":
        # JS `+`: string concatenation once either operand is a string
        # after ToPrimitive (an array or object primitive-converts to its
        # ToString), numeric addition otherwise.
        if _is_string(l) or _is_string(r) or _is_object(l) or _is_object(r):
            return _to_string(l) + _to_string(r)
        return _to_number(l) + _to_number(r)
    if op == "-":
        return _to_number(l) - _to_number(r)
    if op == "*":
        return _to_number(l) * _to_number(r)
    if op == "/":
        ln, rn = _to_number(l), _to_number(r)
        if rn == 0:
            if ln == 0 or ln != ln:
                return _nan()
            # The infinity takes the sign of both operands, the zero's
            # included: `1 / -0` is -Infinity.
            return math.copysign(math.inf, ln) * math.copysign(1.0, rn)
        return ln / rn
    if op == "%":
        rn = _to_number(r)
        if rn == 0:
            return _nan()
        return math.fmod(_to_number(l), rn)
    if op in ("<", "<=", ">", ">="):
        return _relational(op, l, r)
    if op == "===":
        return _bool(_strict_eq(l, r))
    if op == "!==":
        return _bool(not _strict_eq(l, r))
    # Loose equality / bitwise / shift are out of the subset.
    return None


def _relational(op: str, l: Any, r: Any) -> bool:
    # JS Abstract Relational Comparison: both strings -> compare by code
    # unit; otherwise coerce both to numbers (a NaN operand makes it false).
    if _is_string(l) and _is_string(r):
        c = _compare_utf16(l, r)
    else:
        ln, rn = _to_number(l), _to_number(r)
        if ln != ln or rn != rn:  # NaN -> false
            return _bool(False)
        c = -1 if ln < rn else (1 if ln > rn else 0)
    if op == "<":
        return _bool(c < 0)
    if op == "<=":
        return _bool(c <= 0)
    if op == ">":
        return _bool(c > 0)
    if op == ">=":
        return _bool(c >= 0)
    return _bool(False)


def _compare_utf16(l: str, r: str) -> int:
    # JS orders strings by UTF-16 code unit, Python's `<` by code point: they
    # differ when an astral character (a leading surrogate, 0xD800-0xDBFF)
    # meets a BMP character above the surrogates (`'😀' < '｡'` is true in
    # JS). Big-endian UTF-16 bytes compare in code-unit order.
    if l.isascii() and r.isascii():
        return -1 if l < r else (1 if l > r else 0)
    lu = l.encode("utf-16-be", "surrogatepass")
    ru = r.encode("utf-16-be", "surrogatepass")
    return -1 if lu < ru else (1 if lu > ru else 0)


def _strict_eq(l: Any, r: Any) -> bool:
    # Strict `===`: equal JS type and value, no coercion.
    ln, rn = _is_number(l), _is_number(r)
    if ln and rn:
        lf, rf = float(l), float(r)
        if lf != lf or rf != rf:  # NaN
            return False
        return lf == rf
    if ln != rn:  # one numeric, one not
        return False
    lu, ru = is_undefined(l), is_undefined(r)
    if lu or ru:  # `undefined` is only itself, never `null`
        return lu and ru
    if l is None:
        return r is None
    if r is None:
        return False
    lb, rb = isinstance(l, bool), isinstance(r, bool)
    if lb or rb:
        if not (lb and rb):
            return False
        return bool(l) == bool(r)
    if _is_string(l) and _is_string(r):
        return l == r
    return False


def _same_value_zero(l: Any, r: Any) -> bool:
    """`Array.prototype.includes` membership test -- `===` except `NaN`
    equals itself (and +0/-0 are not distinguished, which the JSON-decoded
    values here can't represent anyway). Reuses `_strict_eq`'s type/value
    rules and only special-cases the two-NaN case that `_strict_eq`
    (deliberately, for `===`) reports as unequal."""
    if _is_number(l) and _is_number(r):
        lf, rf = float(l), float(r)
        if lf != lf and rf != rf:  # NaN sameValueZero NaN
            return True
    return _strict_eq(l, r)


def _unary(op: str, v: Any) -> Any:
    if op == "!":
        return _bool(not _truthy(v))
    if op == "-":
        return -_to_number(v)
    if op == "+":
        return _to_number(v)
    return None


# ---------------------------------------------------------------------------
# Nested `.map`/`.filter` callback calls (#2094) -- widens the evaluator's
# "call" case to also execute a `.map(cb)` / `.filter(cb)` call nested INSIDE
# a callback body it's already given, e.g. a `.flatMap(p => p.tags.map(t =>
# '#'+t))` projection whose body itself contains a `.map`. Everything else
# nested (`.some`/`.find`/`.every`/`.sort`/`.reduce`/`.flat`/`.flatMap`,
# standalone arrows) stays refused -- that gating is the compiler's job
# upstream (`serializeParsedExpr`) and is not touched here. Mirrors Go's
# `evalArrayCallbackCall` / `evalArrayCallback`.
# ---------------------------------------------------------------------------


def _array_callback_call(node: dict) -> tuple[str, Any, dict] | None:
    """Recognise a `call` node shaped like a nested `.map(cb)` / `.filter(cb)`
    call: `callee` is a non-computed `member` node whose `property` is `map`
    or `filter`, and the first (only) arg is an `arrow` node. Returns
    `(method, object_node, arrow_node)` or `None` when the node doesn't match
    (the caller then falls through to the ordinary builtin-name dispatch)."""
    callee = node.get("callee")
    if not isinstance(callee, dict) or (callee.get("kind") or "") != "member":
        return None
    if callee.get("computed"):
        return None
    prop = callee.get("property") or ""
    if prop not in ("map", "filter"):
        return None
    raw_args = node.get("args") or []
    if not raw_args:
        return None
    arrow_node = raw_args[0]
    if not isinstance(arrow_node, dict) or (arrow_node.get("kind") or "") != "arrow":
        return None
    return prop, callee.get("object"), arrow_node


def _array_callback(method: str, object_node: Any, arrow_node: dict, env: dict) -> Any:
    """Evaluate a nested `.map(cb)` / `.filter(cb)` call recognised by
    `_array_callback_call`. `params` (plain strings, e.g. `["t"]` or
    `["t", "i"]`) bind the 1st param to the element and the 2nd (if present)
    to the integer index, in a COPY of the parent env (a fresh child scope
    per call -- never mutating the parent dict in place across sibling
    iterations, the classic Python gotcha)."""
    obj = evaluate(object_node, env)
    # Non-list receiver -> None, matching every other runtime evaluator
    # (Go nil / Perl undef / Rust Null / PHP null / Ruby nil) so "missing"
    # stays distinguishable from "empty array" downstream.
    if not isinstance(obj, list):
        return None
    arr = obj
    params = [p for p in (arrow_node.get("params") or [])]
    body = arrow_node.get("body")

    def call_cb(item: Any, index: int) -> Any:
        inner = dict(env)
        if len(params) > 0:
            inner[params[0]] = item
        if len(params) > 1:
            inner[params[1]] = index
        return evaluate(body, inner)

    if method == "map":
        return [call_cb(item, i) for i, item in enumerate(arr)]
    return [item for i, item in enumerate(arr) if _truthy(call_cb(item, i))]


# ---------------------------------------------------------------------------
# Built-in calls (the deterministic allowlist). Locale-sensitive builtins
# (localeCompare) are deliberately excluded to keep the backends isomorphic.
# ---------------------------------------------------------------------------


def _builtin_name(callee: Any) -> str:
    """Resolve a `call` callee to its builtin name (e.g. "Math.max"), or ''
    when the callee is not an allowlisted builtin reference."""
    if not isinstance(callee, dict):
        return ""
    kind = callee.get("kind") or ""
    if kind == "identifier":
        return callee.get("name") or ""
    if kind == "member" and not callee.get("computed"):
        obj = callee.get("object")
        if not isinstance(obj, dict) or (obj.get("kind") or "") != "identifier":
            return ""
        return f"{obj.get('name') or ''}.{callee.get('property') or ''}"
    return ""


def _safe_floor(n: float) -> float:
    if n != n or n in (float("inf"), float("-inf")):
        return n
    return float(math.floor(n))


def _safe_ceil(n: float) -> float:
    if n != n or n in (float("inf"), float("-inf")):
        return n
    return float(math.ceil(n))


def _math_round(n: float) -> float:
    # JS Math.round, shared with runtime.py's `round` helper: half goes toward
    # +Infinity (-2.5 -> -2) and a zero result keeps the operand's sign
    # (-0.4 -> -0). Not `floor(n + 0.5)`: the addition itself rounds, turning
    # 0.49999999999999994 into 1 and moving odd integers above 2^52.
    if n != n or n in (float("inf"), float("-inf")):
        return n
    floor = math.floor(n)
    rounded = floor + 1 if n - floor >= 0.5 else floor
    return math.copysign(float(rounded), n)


def _call_builtin(name: str, args: list) -> Any:
    def arg(i: int) -> Any:
        return args[i] if i < len(args) else undefined()

    if name == "Math.max":
        m = float("-inf")  # JS Math.max() with no args is -Infinity
        for a in args:
            n = _to_number(a)
            if n != n:  # any NaN argument -> NaN (JS / Go / Perl)
                return n
            if n > m:
                m = n
        return m
    if name == "Math.min":
        m = float("inf")  # JS Math.min() with no args is +Infinity
        for a in args:
            n = _to_number(a)
            if n != n:
                return n
            if n < m:
                m = n
        return m
    if name == "Math.abs":
        return abs(_to_number(arg(0)))
    if name == "Math.floor":
        return _safe_floor(_to_number(arg(0)))
    if name == "Math.ceil":
        return _safe_ceil(_to_number(arg(0)))
    if name == "Math.round":
        return _math_round(_to_number(arg(0)))
    # `String()` / `Number()` with no argument are "" / 0; an explicit
    # `undefined` argument is "undefined" / NaN.
    if name == "String":
        return _to_string(arg(0)) if args else ""
    if name == "Number":
        return _to_number(arg(0)) if args else 0
    if name == "Boolean":
        return _bool(_truthy(arg(0)))
    # Any other callee is outside the subset (refused upstream).
    return None


# ---------------------------------------------------------------------------
# Member / index access
# ---------------------------------------------------------------------------


def _read_property(obj: Any, key: Any) -> Any:
    """JS `obj.key`: a missing field, and any property of a value that has
    none, reads as `undefined` (a nil receiver too, where JS would throw)."""
    if isinstance(obj, dict):
        return obj[key] if key in obj else undefined()
    if isinstance(obj, list):
        return len(obj) if key == "length" else undefined()
    if isinstance(obj, str) and key == "length":
        # `.length` is a string property only -- a numeric scalar (123) has
        # no `.length` in the subset (JS `(123).length` is undefined);
        # matches the Go/Perl evaluators (numbers fall through here).
        return len(obj)
    return undefined()


def _canonical_index(index: Any) -> int | None:
    """The array index JS reads for `index`, or None when its property key
    (ToPropertyKey) is not a canonical array index: "1" and `1.0` read
    element 1, while "01", "1e0", "-0", "1.1" and "-1" are ordinary
    property names."""
    key = _to_string(index)
    if not key.isascii() or not key.isdecimal():
        return None
    i = int(key)
    return i if str(i) == key else None


def _utf16_unit_at(s: str, i: int) -> str | None:
    """The UTF-16 code unit of `s` at index `i` (JS `s[i]`), or None past the
    end. One half of a surrogate pair reads as U+FFFD: a lone surrogate
    cannot be written out as UTF-8 (spec/js-primitive-semantics.md, "Out of
    scope")."""
    units = s.encode("utf-16-le", "surrogatepass")
    if i >= len(units) // 2:
        return undefined()
    unit = int.from_bytes(units[2 * i : 2 * i + 2], "little")
    return "\ufffd" if 0xD800 <= unit <= 0xDFFF else chr(unit)


def _read_index(obj: Any, index: Any) -> Any:
    """JS `obj[index]`, shared with the template helper `bf.get` (which
    delegates here): a dict reads its own key by ToPropertyKey; a list, and
    a string (by UTF-16 code unit), only through a canonical array index
    (spec/js-primitive-semantics.md, "ToPropertyKey and index read")."""
    if isinstance(obj, dict):
        key = _to_string(index)
        return obj[key] if key in obj else undefined()
    if not isinstance(obj, (list, str)):
        return undefined()
    i = _canonical_index(index)
    if i is None:
        return undefined()
    if isinstance(obj, str):
        return _utf16_unit_at(obj, i)
    return obj[i] if i < len(obj) else undefined()


# ---------------------------------------------------------------------------
# Evaluator-driven higher-order folds (the generalization of bf_reduce /
# bf_sort onto the evaluator).
# ---------------------------------------------------------------------------


def fold(
    items: Any,
    body: Any,
    acc_name: str,
    item_name: str,
    init: Any,
    direction: str = "left",
    base_env: dict | None = None,
) -> Any:
    """Fold a list into a value via the evaluator. `body` is a pure ParsedExpr
    node evaluated against `{acc_name: acc, item_name: item}` plus the
    captured free vars in `base_env` per element; `init` seeds the
    accumulator and `direction` is "left" (reduce) or "right" (reduceRight).
    Generalizes bf_reduce -- any reducer body, not just the +/* arithmetic
    catalogue, and acc may appear anywhere. Mirrors Go's FoldEval."""
    arr = list(items) if isinstance(items, list) else []
    if direction == "right":
        arr = list(reversed(arr))
    env = dict(base_env) if base_env else {}
    acc = init
    for item in arr:
        env[acc_name] = acc
        env[item_name] = item
        acc = evaluate(body, env)
    return acc


def sort_by(
    items: Any,
    cmp: Any,
    param_a: str,
    param_b: str,
    base_env: dict | None = None,
) -> list:
    """Return a new list ordered by a ParsedExpr comparator `cmp` evaluated
    against `{param_a: a, param_b: b}` plus the captured free vars in
    `base_env`, to a number (negative / zero / positive, like a JS
    comparator). Generalizes bf_sort -- any comparator body. Non-mutating.
    Stable: Python's `sorted` carries a formal stability guarantee, so
    (unlike the Perl port) no explicit original-index tie-break decoration
    is needed. Mirrors Go's SortEval."""
    if not isinstance(items, list):
        return []
    env = dict(base_env) if base_env else {}
    # JS `Array.prototype.sort` moves every `undefined` element to the end
    # without handing it to the comparator.
    defined = [item for item in items if not is_undefined(item)]
    tail = [item for item in items if is_undefined(item)]

    def cmp_fn(a: Any, b: Any) -> int:
        env[param_a] = a
        env[param_b] = b
        c = _to_number(evaluate(cmp, env))
        # NaN comparator result -> keep order (matches JS + the Go/Perl sign
        # test, which treat a NaN comparator result as "no reordering").
        if c != c:
            return 0
        return -1 if c < 0 else (1 if c > 0 else 0)

    return sorted(defined, key=functools.cmp_to_key(cmp_fn)) + tail


def fold_json(
    items: Any,
    body_json: str,
    acc_name: str,
    item_name: str,
    init: Any,
    direction: str = "left",
    base_env: dict | None = None,
) -> Any:
    return fold(items, _json.loads(body_json), acc_name, item_name, init, direction, base_env)


def sort_by_json(
    items: Any,
    cmp_json: str,
    param_a: str,
    param_b: str,
    base_env: dict | None = None,
) -> list:
    return sort_by(items, _json.loads(cmp_json), param_a, param_b, base_env)


# ---------------------------------------------------------------------------
# Higher-order predicates (#2018, P2) -- the generalization of bf_filter /
# bf_find / bf_find_index / bf_every / bf_some onto the evaluator. Each
# mirrors the corresponding Go helper (FilterEval / EveryEval / SomeEval /
# FindEval / FindIndexEval).
# ---------------------------------------------------------------------------


def filter(items: Any, pred: Any, param: str, base_env: dict | None = None) -> list:
    if not isinstance(items, list):
        return []
    env = dict(base_env) if base_env else {}
    out = []
    for item in items:
        env[param] = item
        if _truthy(evaluate(pred, env)):
            out.append(item)
    return out


def every(items: Any, pred: Any, param: str, base_env: dict | None = None) -> bool:
    arr = items if isinstance(items, list) else []
    env = dict(base_env) if base_env else {}
    for item in arr:
        env[param] = item
        if not _truthy(evaluate(pred, env)):
            return False
    return True


def some(items: Any, pred: Any, param: str, base_env: dict | None = None) -> bool:
    arr = items if isinstance(items, list) else []
    env = dict(base_env) if base_env else {}
    for item in arr:
        env[param] = item
        if _truthy(evaluate(pred, env)):
            return True
    return False


def find(
    items: Any, pred: Any, param: str, forward: bool = True, base_env: dict | None = None
) -> Any:
    arr = items if isinstance(items, list) else []
    if not forward:
        arr = list(reversed(arr))
    env = dict(base_env) if base_env else {}
    for item in arr:
        env[param] = item
        if _truthy(evaluate(pred, env)):
            return item
    return undefined()


def find_index(
    items: Any, pred: Any, param: str, forward: bool = True, base_env: dict | None = None
) -> int:
    arr = items if isinstance(items, list) else []
    env = dict(base_env) if base_env else {}
    idxs = range(len(arr)) if forward else range(len(arr) - 1, -1, -1)
    for i in idxs:
        env[param] = arr[i]
        if _truthy(evaluate(pred, env)):
            return i
    return -1


def flat_map(items: Any, proj: Any, param: str, base_env: dict | None = None) -> list:
    arr = items if isinstance(items, list) else []
    env = dict(base_env) if base_env else {}
    out = []
    for item in arr:
        env[param] = item
        v = evaluate(proj, env)
        if isinstance(v, list):
            out.extend(v)
        else:
            out.append(v)
    return out


def map_items(items: Any, proj: Any, param: str, base_env: dict | None = None) -> list:
    """Value-producing `.map(cb)` (#2073): project each element through
    `proj`, one result per element (no flatten). Named `map_items` (not
    `map`) so the Python builtin stays unshadowed -- mirrors the Perl port's
    `map_items` naming (Perl's rename was to keep its own `map` builtin
    unshadowed; Python has the identical concern for the `map` builtin)."""
    arr = items if isinstance(items, list) else []
    env = dict(base_env) if base_env else {}
    out = []
    for item in arr:
        env[param] = item
        out.append(evaluate(proj, env))
    return out


# ---------------------------------------------------------------------------
# JSON-string seams -- the adapters emit `bf.filter_eval(recv, '<json>', ...)`;
# the predicate body arrives as a JSON string here, decoded then handed to
# the helper above (mirroring fold_json / sort_by_json).
# ---------------------------------------------------------------------------


def filter_json(items: Any, pred_json: str, param: str, base_env: dict | None = None) -> list:
    return filter(items, _json.loads(pred_json), param, base_env)


def every_json(items: Any, pred_json: str, param: str, base_env: dict | None = None) -> bool:
    return every(items, _json.loads(pred_json), param, base_env)


def some_json(items: Any, pred_json: str, param: str, base_env: dict | None = None) -> bool:
    return some(items, _json.loads(pred_json), param, base_env)


def find_json(
    items: Any, pred_json: str, param: str, forward: bool = True, base_env: dict | None = None
) -> Any:
    return find(items, _json.loads(pred_json), param, forward, base_env)


def find_index_json(
    items: Any, pred_json: str, param: str, forward: bool = True, base_env: dict | None = None
) -> int:
    return find_index(items, _json.loads(pred_json), param, forward, base_env)


def flat_map_json(items: Any, proj_json: str, param: str, base_env: dict | None = None) -> list:
    return flat_map(items, _json.loads(proj_json), param, base_env)


def map_json(items: Any, proj_json: str, param: str, base_env: dict | None = None) -> list:
    return map_items(items, _json.loads(proj_json), param, base_env)
