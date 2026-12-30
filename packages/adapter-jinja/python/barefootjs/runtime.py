"""Python port of packages/adapter-perl/lib/BarefootJS.pm.

Engine- and framework-agnostic server runtime for BarefootJS marked
templates. This module is the server-side runtime the marked templates call
into at render time (as the `bf` object: `{{ bf.scope_attr() }}`,
`{{ bf.json(data) }}`, `{{ bf.spread_attrs(bag) }}`). Every operation that
depends on *how* a template is rendered -- JSON marshalling, raw-string
marking, JSX-children materialisation, and named-template rendering -- is
delegated to a pluggable `backend` (see `backend_jinja.JinjaBackend` for the
Jinja2 implementation), mirroring the Perl runtime's `BarefootJS::Backend::*`
seam.

Method names are kept snake_case and VERBATIM from the Perl runtime
(`render_child`, `scope_attr`, `hydration_attrs`, ...) since the Jinja
adapter's TS emitter generates calls to these exact names.

Divergences from the Perl port (all intentional, all documented at the call
site below):

  * `new`/`__init__` does not lazily fall back to a default framework
    backend (Perl falls back to `BarefootJS::Backend::Mojo`). This Python
    distribution ships exactly one backend (`backend_jinja.JinjaBackend`);
    building runtime.py -> backend_jinja.py would be a circular import, and
    there is no Python analogue of the Perl "reference implementation"
    fallback to fall back to. A host MUST inject a backend via
    `BarefootJS(c, {'backend': backend})`.
  * `c` / `config` / `backend` are plain Python attributes (idiomatic),
    rather than the Perl accessor-base's dual get/set methods. The
    per-render mutable state Perl mutates through dual accessors
    (`_scope_id`, `_bf_parent`, `_bf_mount`, `_props`, `_data_key`,
    `_is_child`, `_scripts`, `_script_seen`, `_child_renderers`) keeps the
    SAME call-as-getter/call-as-setter shape here, because generated render
    scripts and ported tests call them exactly as the Perl harness does
    (`bf._scope_id('Widget_test')`, which a test sets by hand: a render's
    scope ids are minted by `client_root` / `server_root`, see "Scope ids"
    below).
  * Perl has no cyclic garbage collector by default, so `register_
    components_from_manifest` weakens its `$parent` capture to avoid a
    per-request reference cycle leak. CPython's garbage collector handles
    reference cycles natively, so the Python port captures `parent` (self)
    directly with no `weakref` dance -- functionally equivalent, no leak.
  * `index_of` / `last_index_of` compare array elements with Python's native
    `==` rather than Perl's `eq` (which stringifies both sides). Python's
    `int`/`float`/`str` are genuinely distinct types (unlike Perl scalars),
    so `==` gives true JS strict-equality behaviour for cross-type probes
    (`2 == "2"` is False) -- this actually ELIMINATES the Perl-documented
    "cross-type probe is strict-equality false" divergence rather than
    reproducing it. (Edge case: Python `bool` is an `int` subclass, so
    `True == 1`, which JS `true === 1` is not; not exercised by the golden
    vectors.) `includes` (#2075) no longer shares this native-`==` path: it
    dispatches through `evaluator._same_value_zero` -- the same
    SameValueZero algorithm the evaluator's serialized-callback `.includes`
    arm uses, so both positions agree, and native `==`'s two remaining gaps
    (NaN never equals itself; `bool` is an `int` subclass) are closed too.
  * Several Perl helpers stringify a value via raw Perl interpolation
    (`"$val"`) rather than routing through `bf->string`. In Python, raw
    `str()` on a float would print `3.0` instead of the JS-correct `"3"`, so
    every internal stringification in this port (query, join, reduce's
    string fold, replace/split/pad/repeat's receiver coercion, ...) goes
    through the same `js_string()` helper that backs the public `string()`
    method -- a uniform policy, not a per-call fix.
  * `spread_attrs`'s boolean-attribute detection uses a plain Python
    `isinstance(val, bool)` check instead of Perl's `JSON::PP::Boolean` /
    `Mojo::JSON::_Bool` sentinel-ref dance -- Python has a real boolean
    type, so no sentinel objects are needed for the "caller MUST pass a
    real boolean for boolean attributes" contract.
  * `truthy` and `mod` do not exist in the Perl runtime; both are added
    per the Python-adapter plan (JS truthiness / JS `%` are needed
    uniformly by the Jinja TS emitter's lowering policy for conditions and
    any `%` operator it emits).
"""

from __future__ import annotations

import datetime
import functools
import math
import numbers
import re
import threading
import zoneinfo
from typing import Any, Callable, Iterator, Optional

from markupsafe import Markup

from . import evaluator as _evaluator
from .evaluator import decode_undefined, is_null, is_nullish, is_undefined, looks_like_number, parse_number_literal, undefined
from .scope_id import (
    DOCUMENT_UNIT,
    describe_scope_unit,
    mint_scope_id,
    permanent_key_of,
    row_key_text,
    row_path,
    unit_tag,
    unsendable_crossing_message,
)
from .search_params import SearchParams

_caller_keys = threading.local()


class _ChildCall:
    """One `render_child` / `render_from_server` / `island` call in
    progress: the keys it passed (see `BarefootJS.passed`), the props a
    `"use client"` child takes as its own when it becomes a hydration root
    (see `BarefootJS.client_root`: a child a server component renders, or one
    that renders in another scope unit than its host), and whether a server
    component's template made the call. `island_props` is `None` for an
    `island` call, and again once a child has taken them. `linked` says
    whether a server component rendered by this call names its host: it
    does below a `"use client"` component, at any depth (see
    `BarefootJS.hydration_attrs`)."""

    __slots__ = ("keys", "island_props", "linked", "from_server")

    def __init__(
        self,
        keys: frozenset,
        island_props: Optional[dict] = None,
        linked: bool = True,
        from_server: bool = False,
    ):
        self.keys = keys
        self.island_props = island_props
        self.linked = linked
        self.from_server = from_server


def _caller_keys_stack() -> list:
    """The per-thread stack of `_ChildCall`s: one per child render in
    progress, innermost last."""
    stack = getattr(_caller_keys, "stack", None)
    if stack is None:
        stack = []
        _caller_keys.stack = stack
    return stack

# ---------------------------------------------------------------------------
# JS `undefined` (spec/js-undefined-value.md). `UNDEF` is the backend's
# `JsUndefined` singleton; this module stays engine-free and reads it through
# `evaluator.undefined()` / `is_undefined` (a class marker). Host `None` is JS
# `null`.
# ---------------------------------------------------------------------------


class _Omitted:
    """The default of a helper's optional argument: the call passed none.
    JS reads an omitted argument as `undefined`, so `_is_omitted` accepts
    `UNDEF` too; an explicit `None` is JS `null`, which each helper coerces
    like any other value."""

    __slots__ = ()

    def __repr__(self) -> str:
        return "<omitted>"


_OMITTED = _Omitted()


def _is_omitted(value: Any) -> bool:
    """Whether an optional argument takes its JS default: omitted or
    `undefined`, never `null`."""
    return value is _OMITTED or is_undefined(value)


# The keys a compiled template adds to a child call's props for the runtime
# (`BarefootJS.child_of` takes them off): the slot the call is mounted at, the
# row-root flag, the unit the call is written in, the props the compiler found
# cannot cross a unit. Never the child's own props.
_RESERVED_CALL_KEYS = ("_bf_slot", "_bf_own", "_bf_unit", "_bf_unsendable")
_RENDER_ONLY_KEYS = (*_RESERVED_CALL_KEYS, "key")


def _island_props(props: dict) -> dict:
    """The props a server component passed a child, as the child's `bf-p`
    carries them when it is a hydration root: the caller's values, without
    the render-only keys (`_bf_slot`, `_bf_own`, `_bf_unit`, `_bf_unsendable`,
    `key`) and without captured JSX
    (`children`, a JSX-valued prop), which is markup already in the page
    and not data."""
    return {
        k: v
        for k, v in props.items()
        if str(k) not in _RENDER_ONLY_KEYS and not isinstance(v, Markup)
    }


def _json_ready(value: Any) -> Any:
    """`value` as `JSON.stringify` sees it: a member holding `undefined` is
    dropped and an `undefined` element is `null`, at any depth. A host's
    `encode_json` never receives `UNDEF`."""
    if isinstance(value, dict):
        return {k: _json_ready(v) for k, v in value.items() if not is_undefined(v)}
    if isinstance(value, (list, tuple)):
        return [None if is_undefined(v) else _json_ready(v) for v in value]
    # A non-finite number is `null` too. The default encoder writes it that
    # way already; a host's own `json_encoder` (plain `json.dumps` writes a
    # bare `Infinity` / `NaN`, which is not JSON) never receives one.
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _attr_text(value: Any) -> str:
    """The attribute text a value renders as (`false` is the text `false`;
    only `undefined` and `null` omit the attribute): a unit's key is read the
    way the router reads the attribute."""
    return "" if value is None or is_undefined(value) else js_string(value)


def _refuse_unsendable(name: str, unit: dict, recv: dict) -> None:
    """An independent root takes props that can be serialized only: a signal,
    a memo or a value read from one belongs to the instance that created it
    (spec/scope-ids.md "Ownership across units"). A template receives data,
    not JS functions, so what can reach this check is the props the compiler
    marked as reactive (`_bf_unsendable`: their value arrives as plain data,
    frozen at the server's value) and any callable a host put among the
    props. The handlers a template call never passes (`onX={...}` is client
    code) are the compiler's check (BF121). This is a render-time error
    because nothing earlier can see a callee compiled in another build."""
    refused = [(k, v) for k, v in (recv["unsendable"] or {}).items()]
    named = {k for k, _ in refused}
    refused += [(k, "function") for k, v in recv["received"].items() if callable(v) and k not in named]
    if not refused:
        return
    host_id = recv["base"] or ""
    cut = host_id.find("_")
    host = host_id[:cut] if cut > 0 else None
    raise TypeError("[barefootjs] " + unsendable_crossing_message(name, describe_scope_unit(unit), host, refused))


# ---------------------------------------------------------------------------
# Keyword mangling (Python/Jinja adapter plan, "Reserved words" divergence
# policy). `jinja_ident` is the canonical name -- it is the exact symbol the
# TS emitter's `packages/adapter-jinja/src/adapter/lib/jinja-naming.ts`
# docstring names as its Python-side counterpart
# (`barefootjs.runtime.jinja_ident`), so the reserved-word set MUST be kept
# in lock-step with that file's `RESERVED_WORDS`. `mangle_ident` is exported
# as an alias for the same function under the more generic name.
# ---------------------------------------------------------------------------

RESERVED_WORDS = frozenset(
    {
        "if", "else", "for", "in", "is", "not", "and", "or", "none", "true", "false",
        "import", "from", "class", "def", "pass", "del", "return", "lambda", "global",
        "with", "as", "raise", "try", "except", "finally", "while", "break",
        "continue", "elif", "yield", "assert", "nonlocal",
    }
)


def jinja_ident(name: str) -> str:
    """Mangle a JS identifier (prop name, signal getter, loop param, ...)
    into a Jinja/Python-safe variable name: reserved words get a trailing
    `_` suffix, everything else passes through unchanged. Applied at every
    point a props dict is turned into template variables (`render_named`,
    `render_child` prop passing) -- see the module divergence notes above."""
    # The engine binds its own `loop` inside `{% for %}`; a JS `loop` takes
    # the compiler-internal `__bf_loop` (#3404), mirroring `jinjaIdent`.
    if name == "loop":
        return "__bf_loop"
    return f"{name}_" if name in RESERVED_WORDS else name


# Alias for the exact name used in the task/plan prose ("a function
# mangle_ident(name)"); `jinja_ident` is the canonical name shared with the
# TS emitter's docstring contract.
mangle_ident = jinja_ident


# ---------------------------------------------------------------------------
# JS-equivalent value stringification / coercion -- free functions so they
# are reusable by the array/string helpers below without needing `self`
# (mirrors the Perl port's free `_pad`, `_style_to_css`, `_to_attr_name`,
# `_form_escape`, `_html_escape` subs).
# ---------------------------------------------------------------------------


def _is_nan(n: float) -> bool:
    return n != n


def _is_inf(n: float) -> bool:
    return n in (float("inf"), float("-inf"))


def _is_int(v: Any) -> bool:
    # `bool` is a subclass of `int`; a JS boolean is not an integer.
    return isinstance(v, int) and not isinstance(v, bool)


class _NegativeZero(int):
    """JS `-0` from an integer remainder (`-4 % 2`). It is the int `0`, so
    it indexes a list (Jinja's `items[i]` takes no float) and prints and
    JSON-encodes as `0`, as JS's `String(-0)` does, but converts to the
    float `-0.0`, so the sign survives later arithmetic: `1 / (-4 % 2)` is
    `-Infinity`. Arithmetic on it with Python's own operators gives a
    plain int."""

    __slots__ = ()

    def __new__(cls) -> "_NegativeZero":
        return super().__new__(cls, 0)

    def __float__(self) -> float:
        return -0.0


NEGATIVE_ZERO = _NegativeZero()


def _format_js_number(n: float) -> str:
    if n != n:
        return "NaN"
    if n == float("inf"):
        return "Infinity"
    if n == float("-inf"):
        return "-Infinity"
    if n == 0:
        return "0"  # normalises -0.0 to JS's "0" spelling
    return _evaluator._format_number(n)  # JS notation at the 1e-6 / 1e21 boundaries (#3380)


def js_string(value: Any) -> str:
    """JS `String(v)` mirror, with the SAME `undef` divergence the Perl
    runtime documents: `None` renders as the empty string (not "null") so an
    unset prop doesn't surface as a literal "null"/"undefined" in
    user-facing HTML. `undefined` renders as the empty string too."""
    if is_nullish(value):
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        return _format_js_number(value)
    if isinstance(value, int):
        # Every JS number is a double: an int past 2**53 (e.g. an exact
        # Python product `1234567890 * 10**12`) prints as that double does.
        return str(value) if abs(value) < 2**53 else _format_js_number(float(value))
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        # JS `Array.prototype.toString` == `.join(',')`; never exercised by
        # the golden vectors (they stay scalar-domain) but a reasonable,
        # JS-faithful fallback rather than a Python repr.
        return ",".join("" if is_nullish(v) else js_string(v) for v in value)
    if isinstance(value, dict):
        return "[object Object]"
    return str(value)


def js_number(value: Any) -> float:
    """JS `Number(v)` mirror, with the SAME deliberate divergence the Perl
    runtime documents: `None` and non-numeric strings yield real NaN (not
    0), so an unset prop / parse failure can't silently zero downstream
    arithmetic."""
    if value is None:
        return float("nan")
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        return parse_number_literal(value) if looks_like_number(value) else float("nan")
    return float("nan")  # list / dict


def _coerce_flat_depth(depth: Any) -> int:
    """JS `ToIntegerOrInfinity` for a dynamic `.flat(depth)` argument
    (#2094), returning an int in `flat`'s own contract (`-1` = unbounded,
    `>= 0` = that many levels). Mirrors Go's `coerceFlatDepth` /
    `flatDepthToFloat`: reuses `js_number` (the module's existing JS
    `Number(v)` mirror -- `None` and non-numeric strings already yield NaN
    there, and `bool` is already checked before the numeric branch, which is
    exactly right here too since Python's `bool` is a subclass of `int`) and
    then applies `ToIntegerOrInfinity`'s NaN/Infinity/truncation rules on
    top: NaN (incl. `None` / non-numeric strings) -> 0; truncate toward
    zero; negative -> 0; +Infinity or a huge finite value -> `-1` (`flat`'s
    "flatten fully" sentinel, matching the golden `flat_dynamic` vectors)."""
    f = js_number(depth)
    if f != f:  # NaN
        return 0
    if f == float("inf"):
        return -1  # flat's "flatten fully" sentinel
    if f == float("-inf"):
        return 0
    trunc = math.trunc(f)
    if trunc < 0:
        return 0
    # A huge finite depth behaves identically to "flatten fully" in
    # practice -- real data bottoms out at its actual nesting depth long
    # before a counter this large would ever reach zero (mirrors Go's cap).
    if trunc > 1_000_000:
        return -1
    return int(trunc)


def js_truthy(value: Any) -> bool:
    """JS truthiness: `[]` / `{}` are truthy; only `None`, `False`, `0`,
    `0.0`, `''`, and NaN are falsy.

    A template-engine "this variable was never bound" sentinel (Jinja's
    `Undefined` under `ChainableUndefined`, e.g. an optional prop a caller
    never passed and that isn't listed in the caller's props dict at all --
    NOT the same as a prop explicitly set to `None`) is not one of the
    isinstance branches below, so it falls through to the final line. It
    must NOT hit the list/dict/tuple `True` short-circuit -- that would make
    `bf.truthy(unset_var)` true, silently flipping every
    `props.optionalFlag`-style condition on an unset prop (`asChild`-style
    branches, `<Slot>` composition, ...) to its truthy branch. Kept
    engine-agnostic (no jinja2 import here -- see the module divergence
    notes): Jinja's `Undefined.__bool__` already returns `False`, matching
    JS's own `Boolean(undefined) === false`, so routing the true catch-all
    through Python's `bool(value)` does the right thing for both an
    unrecognised engine sentinel AND any other unhandled type, while list /
    dict / tuple keep the explicit JS-truthy-even-when-empty override."""
    if value is None or value is False:
        return False
    if value is True:
        return True
    if isinstance(value, (int, float)):
        if isinstance(value, float) and value != value:  # NaN
            return False
        return value != 0
    if isinstance(value, str):
        return value != ""  # incl. the JS-truthy "0"
    if isinstance(value, (list, dict, tuple)):
        return True  # JS objects/arrays are always truthy, even when empty
    return bool(value)


def js_bool_str(value: Any) -> str:
    """Map a boolean-shaped value to the JS `String(bool)` form. Contract is
    boolean-only (mirrors BarefootJS.pm::bool_str): callers must have
    classified the expression as boolean-result before routing through this
    helper; non-boolean attribute bindings stay on the plain interpolation
    path and never reach this function."""
    return "true" if value else "false"


def _scalar_or_empty(value: Any) -> str:
    """String receivers arriving as a list/dict coerce to '' (Perl: `ref($recv)
    ? '' : "$recv"`); anything else (including None) goes through
    `js_string`. Shared by every string-method helper below."""
    if isinstance(value, (list, dict)):
        return ""
    return js_string(value)


# ---------------------------------------------------------------------------
# Context (SSR mirror of the client `provideContext` / `useContext`) -- a
# module-level store (like Perl's package-level `%CONTEXT_STACKS`), not
# per-instance: a parent template and the child templates it renders via
# `render_child` are separate `BarefootJS` instances that don't share one.
# SSR rendering is synchronous, and push/pop are perfectly balanced, so the
# per-name stack always unwinds to empty at the end of each provider
# subtree, keeping concurrent root renders isolated.
# ---------------------------------------------------------------------------

_CONTEXT_STACKS: dict[str, list[Any]] = {}


# ---------------------------------------------------------------------------
# spread_attrs support (JSX intrinsic-element spread, #1407) -- mirrors the
# JS `spreadAttrs` runtime and the Go/Perl adapters' equivalents so SSR
# output stays byte-equal across adapters.
# ---------------------------------------------------------------------------

_SVG_CAMEL_CASE_ATTRS = frozenset(
    {
        "allowReorder", "attributeName", "attributeType", "autoReverse",
        "baseFrequency", "baseProfile", "calcMode", "clipPathUnits",
        "contentScriptType", "contentStyleType", "diffuseConstant", "edgeMode",
        "externalResourcesRequired", "filterRes", "filterUnits", "glyphRef",
        "gradientTransform", "gradientUnits", "kernelMatrix", "kernelUnitLength",
        "keyPoints", "keySplines", "keyTimes", "lengthAdjust", "limitingConeAngle",
        "markerHeight", "markerUnits", "markerWidth", "maskContentUnits",
        "maskUnits", "numOctaves", "pathLength", "patternContentUnits",
        "patternTransform", "patternUnits", "pointsAtX", "pointsAtY", "pointsAtZ",
        "preserveAlpha", "preserveAspectRatio", "primitiveUnits", "refX", "refY",
        "repeatCount", "repeatDur", "requiredExtensions", "requiredFeatures",
        "specularConstant", "specularExponent", "spreadMethod", "startOffset",
        "stdDeviation", "stitchTiles", "surfaceScale", "systemLanguage",
        "tableValues", "targetX", "targetY", "textLength", "viewBox", "viewTarget",
        "xChannelSelector", "yChannelSelector", "zoomAndPan",
    }
)

_CAMEL_TO_KEBAB_RE = re.compile(r"([A-Z])")

# A `<` the HTML tokenizer could take as the start of markup (one followed
# by an ASCII letter, `/`, `!` or `?`), or an `&` it could take as the start
# of a character reference (one followed by an ASCII letter or `#`), and what
# `raw_text` writes in its place.
# The run of backslashes directly before it is captured too: an odd run means
# the last backslash already escapes the character (`"\\<b"` is `<b`), so the
# escape replaces that pair instead of following the backslash.
_RAW_TEXT_MARKUP_OPEN_RE = re.compile(r"(?<!\\)(\\*)(<(?=[A-Za-z/!?])|&(?=[A-Za-z#]))")
_RAW_TEXT_STYLE_ESCAPE = {"<": "\\3c ", "&": "\\26 "}
_RAW_TEXT_SCRIPT_ESCAPE = {"<": "\\u003c", "&": "\\u0026"}


def _to_attr_name(key: str) -> str:
    if key == "className":
        return "class"
    if key == "htmlFor":
        return "for"
    if key in _SVG_CAMEL_CASE_ATTRS:
        return key
    # camelCase -> kebab-case, with a leading `-` for an initial uppercase
    # letter (JS-reference parity, even though that case produces an
    # HTML-invalid attribute name -- same documented behaviour as the Go /
    # Perl adapters' `toAttrName` / `_to_attr_name`).
    return _CAMEL_TO_KEBAB_RE.sub(lambda m: "-" + m.group(1).lower(), key)


_FORM_SAFE_BYTES = frozenset(
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789*-._ "
)


def _form_escape(s: Any) -> str:
    """application/x-www-form-urlencoded serialisation, matching the
    browser's `URLSearchParams` (which the SSR query render must equal):
    keep ASCII alphanumerics and `* - . _`; encode every other byte as `%XX`
    (UPPER hex); space -> `+`. Non-ASCII is encoded byte-wise over its UTF-8
    bytes."""
    text = js_string(s)
    raw = text.encode("utf-8")
    out: list[str] = []
    for byte in raw:
        if byte in _FORM_SAFE_BYTES:
            out.append(chr(byte))
        else:
            out.append(f"%{byte:02X}")
    return "".join(out).replace(" ", "+")


def _child_items(items: Any) -> Iterator[Any]:
    """The values a JSX array child prints, nested arrays flattened."""
    for item in items:
        if isinstance(item, (list, tuple)):
            yield from _child_items(item)
        elif isinstance(item, (str, numbers.Number)) and not isinstance(item, bool) or hasattr(item, "__html__"):
            yield item


def _html_escape(value: Any) -> str:
    """HTML attribute-value escape for SSR string emission -- covers `&`,
    `<`, `>`, `"`, `'` (matches Go's `template.HTMLEscapeString` semantics
    byte-for-byte, using `&#34;` / `&#39;` for quotes rather than the named
    entities, so SSR output stays identical across adapters)."""
    s = js_string(value)
    if isinstance(s, Markup):
        # A plain copy: `Markup.replace` escapes its replacement text, which
        # would encode each entity written below a second time.
        s = str.__str__(s)
    s = s.replace("&", "&amp;")
    s = s.replace("<", "&lt;")
    s = s.replace(">", "&gt;")
    s = s.replace('"', "&#34;")
    s = s.replace("'", "&#39;")
    return s


# Markup bound into an attribute (`attr_value`).
_MARKUP_TAG_RE = re.compile(r"(<[^<>]*>)")
_MARKUP_START_TAG_RE = re.compile(r"<([A-Za-z][^\s/>]*)")
_AMP_NOT_REFERENCE_RE = re.compile(r"&(?!(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);)")
_VOID_ELEMENTS = frozenset(
    ("area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr")
)


def _escape_markup_attr(html: str) -> str:
    """Rendered markup as the text of an attribute value. `<`, `>`, `"` and
    `'` are always escaped. `&` is escaped inside a tag and inside an element,
    so the value reads back as the markup itself; text outside any element is
    already escaped, so its character references are kept and it is not
    encoded twice. Shared cases: `adapter-tests/vectors/attr-markup.json`."""
    out: list[str] = []
    depth = 0
    for index, part in enumerate(_MARKUP_TAG_RE.split(html)):
        if index % 2:
            if part.startswith("</"):
                depth = max(depth - 1, 0)
            else:
                start = _MARKUP_START_TAG_RE.match(part)
                if start and not part.endswith("/>") and start.group(1).lower() not in _VOID_ELEMENTS:
                    depth += 1
            out.append(_html_escape(part))
        elif depth:
            out.append(_html_escape(part))
        else:
            text = _AMP_NOT_REFERENCE_RE.sub("&amp;", part)
            out.append(
                text.replace("<", "&lt;").replace(">", "&gt;").replace('"', "&#34;").replace("'", "&#39;")
            )
    return "".join(out)


def _has_unsafe_style_value(value: str) -> bool:
    """Mirrors Hono's own CSS-injection guard (`hono/jsx/utils.ts`'s
    `hasUnsafeStyleValue` -- the ORACLE a dynamic `style={{...}}` value
    must match, #2261): a hand-rolled structural scan for characters that
    could break out of a CSS declaration, NOT real CSSOM property
    validation. Ported character-for-character (codepoint comparisons,
    consistently, throughout -- every tested character is ASCII, so a
    multibyte codepoint can never spuriously match one of these
    single-character comparisons regardless of scan unit). Skips the
    reference implementation's regex fast-path (a pure optimization -- the
    scan below already returns `False` promptly for a clean value)."""
    quote = ""
    block_stack: list[str] = []
    i = 0
    length = len(value)
    while i < length:
        c = value[i]
        if c == "\\":
            if i == length - 1:
                return True
            i += 1
        elif quote:
            if c in ("\n", "\f", "\r"):
                return True
            if c == quote:
                quote = ""
        elif c == "/" and i + 1 < length and value[i + 1] == "*":
            end = value.find("*/", i + 2)
            if end == -1:
                return True
            i = end + 1
        elif c in ('"', "'"):
            quote = c
        elif c == "(":
            block_stack.append(")")
        elif c == "[":
            block_stack.append("]")
        elif c in ("{", "}"):
            return True
        elif c in (")", "]"):
            if not block_stack or block_stack[-1] != c:
                return True
            block_stack.pop()
        elif c == ";" and not block_stack:
            return True
        i += 1
    return bool(quote) or bool(block_stack)


# A character Hono's `isValidStylePropertyName` rejects.
_UNSAFE_STYLE_NAME_RE = re.compile(
    r"""[\x00-\x20"'():;\\/\[\]{}\x7f-\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]"""
)


# The style-value rule, a port of packages/shared/src/style-value.ts, held to
# it by adapter-tests/vectors/style-values.json: a number gets `px` as Hono
# writes it, unless the property is a custom property, matches Hono's unitless
# pattern, or is one React treats as unitless (vendor-prefixed included).
_HONO_UNITLESS_STYLE_RE = re.compile(
    r"^(?:a|border-im|column(?:-c|s)|flex(?:\Z|-[^b])|grid-(?!.*gap)(?:ar|[^a])|font-w|li|or|sca|st|ta|wido|z)"
    r"|ty\Z"
)
_STYLE_VENDOR_PREFIX_RE = re.compile(r"^-?(?:webkit|web-kit|moz|ms|o)-")
_REACT_UNITLESS_STYLE = frozenset(
    {
        "animation-iteration-count", "aspect-ratio", "border-image-outset",
        "border-image-slice", "border-image-width", "box-flex", "box-flex-group",
        "box-ordinal-group", "column-count", "columns", "flex", "flex-grow", "flex-positive",
        "flex-shrink", "flex-negative", "flex-order", "grid-area", "grid-row", "grid-row-end",
        "grid-row-span", "grid-row-start", "grid-column", "grid-column-end", "grid-column-span",
        "grid-column-start", "font-weight", "line-clamp", "line-height", "opacity", "order",
        "orphans", "scale", "tab-size", "widows", "z-index", "zoom", "fill-opacity",
        "flood-opacity", "stop-opacity", "stroke-dasharray", "stroke-dashoffset",
        "stroke-miterlimit", "stroke-opacity", "stroke-width",
    }
)


def _style_value_text(name: str, value: Any) -> str:
    """The CSS text of the style value `value` on the property `name`. Only a
    number gets a unit; a string is never changed."""
    text = js_string(value)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return text
    if (
        name.startswith("--")
        or _HONO_UNITLESS_STYLE_RE.search(name)
        or _STYLE_VENDOR_PREFIX_RE.sub("", name) in _REACT_UNITLESS_STYLE
    ):
        return text
    return f"{text}px"


def _style_to_css(value: Any) -> Optional[str]:
    if is_nullish(value):
        return None
    if not isinstance(value, dict):
        # Non-dict values pass through stringified -- matches the JS
        # `typeof value !== 'object'` branch in `styleToCss`.
        s = js_string(value)
        return s if len(s) else None
    parts = []
    for key in sorted(value.keys()):
        v = value[key]
        if is_nullish(v):
            continue
        prop = _CAMEL_TO_KEBAB_RE.sub(lambda m: "-" + m.group(1).lower(), key)
        text = _style_value_text(prop, v)
        # A dict is data: a declaration Hono would leave out is left out.
        if not prop or _UNSAFE_STYLE_NAME_RE.search(prop) or _has_unsafe_style_value(text):
            continue
        parts.append(f"{prop}:{text}")
    return ";".join(parts) if parts else None


def _compare_sort_key(av: Any, bv: Any, compare_type: str) -> int:
    """Compare two projected sort keys, ascending orientation (-1/0/1); the
    caller negates for 'desc'. 'auto' compares numerically when both keys
    look like numbers, else lexically (matches Go/Perl's `bf_sort`). None
    coalesces to '' / 0 so the order stays total."""
    if compare_type == "string":
        a = js_string(av) if av is not None else ""
        b = js_string(bv) if bv is not None else ""
        return -1 if a < b else (1 if a > b else 0)
    if compare_type == "auto":
        if _is_numeric_like(av) and _is_numeric_like(bv):
            an, bn = _numeric_value(av), _numeric_value(bv)
            return -1 if an < bn else (1 if an > bn else 0)
        a = js_string(av) if av is not None else ""
        b = js_string(bv) if bv is not None else ""
        return -1 if a < b else (1 if a > b else 0)
    # numeric: `a - b` over an `undefined` key is NaN, which the sort reads
    # as "equal".
    if is_undefined(av) or is_undefined(bv):
        return 0
    an = _numeric_value(av) if av is not None else 0.0
    bn = _numeric_value(bv) if bv is not None else 0.0
    return -1 if an < bn else (1 if an > bn else 0)


def _is_numeric_like(v: Any) -> bool:
    if v is None or isinstance(v, bool):
        return False
    if isinstance(v, (int, float)):
        return True
    if isinstance(v, str):
        return looks_like_number(v)
    return False


def _numeric_value(v: Any) -> float:
    if v is None or isinstance(v, (list, dict)):
        return 0.0
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        return parse_number_literal(v) if looks_like_number(v) else 0.0
    return 0.0


# Epoch anchor for `date()`'s `getTime` -- an aware UTC `datetime` so
# subtraction from any other aware `datetime` (any tzinfo) yields the correct
# instant delta regardless of the operand's own offset.
_DATE_EPOCH = datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)


def _derive_stash_from_defaults(defaults: dict, props: dict) -> dict:
    """Derive template-stash kvs from a manifest entry's `ssrDefaults`
    section. See BarefootJS.pm's `_derive_stash_from_defaults` docstring for
    the full field-shape contract.

    `props` arrives ALREADY keyword-mangled (`render_child` / the manifest
    renderer closure both mangle every prop key via `jinja_ident` before
    calling in -- see their docstrings), but `defaults`' own keys and each
    entry's `propName` are the RAW (un-mangled) spellings `extractSsrDefaults`
    emitted. For a reserved-word prop (`as`, `for`, `class`, ...) an
    unmangled lookup/output key misses the mangled `props` map entirely --
    silently falling back to the static default even when the caller DID
    supply a value -- and then writes the stash under the RAW key, which a
    subsequent mangling pass (or the template itself, keyed by the mangled
    name) never reads. Both the output key and the `propName` lookup are
    mangled here so this resolves correctly regardless of whether the prop
    name happens to collide with a reserved word (#2524 follow-up)."""
    extra: dict = {}
    for name, d in (defaults or {}).items():
        key = jinja_ident(name)
        if not isinstance(d, dict):
            extra[key] = decode_undefined(d)
            continue
        if d.get("isRestProps"):
            extra[key] = props[key] if key in props else decode_undefined(d.get("value"))
            continue
        prop_name = d.get("propName")
        mangled_prop_name = jinja_ident(prop_name) if prop_name is not None else None
        if mangled_prop_name is not None and mangled_prop_name in props and not is_undefined(props[mangled_prop_name]):
            # A present prop keeps its value; host `None` is JS `null`.
            extra[key] = props[mangled_prop_name]
        else:
            extra[key] = _static_fallback(d)
    return extra


def _static_fallback(d: dict) -> Any:
    """An `ssrDefaults` entry's seed when the caller's prop is absent or
    `undefined`: its default, or `UNDEF` when the prop has none (the
    manifest writes no `value` then). A signal / memo entry always carries
    its `value`, in which a `{"$undef": true}` sentinel is `UNDEF`
    (`decode_undefined`)."""
    return decode_undefined(d["value"]) if "value" in d else undefined()


_STRIPPED_TEMPLATE_SUFFIXES = (".html.ep", ".tx", ".jinja")
_MANIFEST_ENTRY_RE = re.compile(r"^ui/([^/]+)/index$")


def _template_name_from_marked(marked: Any) -> str:
    """A manifest `markedTemplate` path as `render_named`'s name: the
    `templates/` prefix and the engine extension stripped
    (`templates/ui/button/index.jinja` -> `ui/button/index`)."""
    name = marked if isinstance(marked, str) else ""
    if name.startswith("templates/"):
        name = name[len("templates/") :]
    for suffix in _STRIPPED_TEMPLATE_SUFFIXES:
        if name.endswith(suffix):
            return name[: -len(suffix)]
    return name


def _snake_case(name: str) -> str:
    """PascalCase -> snake_case, the child name the compiled templates call
    (`ToggleItem` -> `toggle_item`), mirroring the adapter's `toTemplateName`."""
    return re.sub(r"([A-Z])", r"_\1", name).lower().lstrip("_")


def _island_entry(manifest: dict, name: str) -> Optional[dict]:
    """The manifest row for component `name`: the per-component row of a
    source file named after it (`Counter` -> `Counter.components.Counter`),
    the file's own row when it has no `components` map, or else the
    per-component row of whichever source file exports it (`ToggleItem`
    inside `Toggle.tsx`). None when no source file exports `name`."""
    entry = manifest.get(name)
    if isinstance(entry, dict):
        components = entry.get("components")
        own = components.get(name) if isinstance(components, dict) else None
        return own if isinstance(own, dict) else entry
    for key in sorted(manifest):
        row = manifest[key]
        components = row.get("components") if isinstance(row, dict) else None
        own = components.get(name) if isinstance(components, dict) else None
        if isinstance(own, dict):
            return own
    return None


# ---------------------------------------------------------------------------
# Dual-purpose (get/set) accessor factory -- mirrors the Perl accessor base
# (`for my $attr (qw(...)) { *{"BarefootJS::$attr"} = sub {...} }`): calling
# with no args reads (building the default on first access), calling with
# one positional arg writes and returns `self` for chaining.
# ---------------------------------------------------------------------------


def _dual_accessor(attr: str, default: Any = None) -> Callable:
    def accessor(self: "BarefootJS", *args: Any) -> Any:
        if args:
            self._attrs[attr] = args[0]
            return self
        if attr not in self._attrs:
            self._attrs[attr] = default(self) if callable(default) else default
        return self._attrs.get(attr)

    accessor.__name__ = attr
    return accessor


def _expand_replacement(s: str, start: int, end: int, replacement: str) -> str:
    """JS GetSubstitution for a string pattern that matched `s[start:end]`:
    `$$`, `$&`, `` $` `` and `$'` expand. A string pattern has no captures,
    so `$1` and `$<name>` stay literal. A function repl is inserted as is,
    so nothing in it is read as `re` replacement syntax."""

    def expand(match: re.Match[str]) -> str:
        token = match.group(1)
        if token == "$":
            return "$"
        if token == "&":
            return s[start:end]
        if token == "`":
            return s[:start]
        return s[end:]

    return re.sub(r"\$([$&`'])", expand, replacement)


class BarefootJS:
    """The `bf` object generated Jinja templates call."""

    _scripts = _dual_accessor("_scripts", lambda self: [])
    _script_seen = _dual_accessor("_script_seen", lambda self: {})
    _preloads = _dual_accessor("_preloads", lambda self: [])
    _preload_seen = _dual_accessor("_preload_seen", lambda self: {})
    _portal_elements = _dual_accessor("_portal_elements", lambda self: [])
    _child_renderers = _dual_accessor("_child_renderers", lambda self: {})
    _is_child = _dual_accessor("_is_child", False)
    _scope_id = _dual_accessor("_scope_id")
    _bf_parent = _dual_accessor("_bf_parent")
    _bf_mount = _dual_accessor("_bf_mount")
    _props = _dual_accessor("_props")
    _data_key = _dual_accessor("_data_key")
    # True once `client_root` made this instance a hydration root: its
    # `_props` are then the caller's own props, every key of them included.
    _caller_props = _dual_accessor("_caller_props", False)
    # The `Name_xxxxxx` bases this render has minted (spec/scope-ids.md,
    # "Occurrence number"): one set per render of one response, shared by
    # reference with every child and island of the render.
    _used = _dual_accessor("_used", lambda self: set())
    # The scope unit this instance renders in (`scope_id.py`): its root's own
    # unit, else the one it was called in. Its children compare theirs with it.
    _unit = _dual_accessor("_unit", lambda self: DOCUMENT_UNIT)
    # What a compiled parent passed this instance (`child_of`); `None` for a
    # root, which nothing compiled placed.
    _recv = _dual_accessor("_recv")
    # The row path this instance passes to the calls it makes: the one it
    # received when it took its host's scope, else empty (`_row_keys` extend it).
    _row_base = _dual_accessor("_row_base", "")
    _row_keys = _dual_accessor("_row_keys", lambda self: [])
    # `bf-call` of an independent root: the id its host would have given it.
    _call_site = _dual_accessor("_call_site")
    # True once `client_root` / `server_root` settled this instance's id.
    _entered = _dual_accessor("_entered", False)

    def __init__(self, c: Any = None, config: Optional[dict] = None):
        self._attrs: dict = {}
        self.c = c
        self.config = config or {}
        # See the module divergence notes: no lazy framework-backend
        # fallback (Perl falls back to BarefootJS::Backend::Mojo). A host
        # MUST inject one.
        self.backend = self.config.get("backend")

    # -----------------------------------------------------------------
    # search_params(query='')
    # -----------------------------------------------------------------
    #
    # Build a request-scoped reader for the reactive searchParams()
    # environment signal from a raw query string. Callable as
    # `BarefootJS.search_params(...)` (class-level, mirroring Perl's
    # `BarefootJS->search_params(...)`) or as an instance method.

    @staticmethod
    def search_params(query: str = "") -> SearchParams:
        return SearchParams(query)

    # -----------------------------------------------------------------
    # Scope & Props
    # -----------------------------------------------------------------

    def scope_attr(self) -> str:
        # bf-s is the addressable scope id only (#1249).
        return self._scope_id() or ""

    def hydration_attrs(self, hydratable: bool = True) -> str:
        """Emits `bf-h="<host>" bf-m="<slot>" bf-call="<call site>" bf-r=""`
        conditionally (`bf-call` only on an independent root, see
        `client_root`). See
        spec/compiler.md "Slot identity". A server component's template
        passes `hydratable=False`: it is never a root (no `bf-r`), and it
        names its host only below a `"use client"` component, at any depth.
        Its scope id then starts with that component's id, and `bf-h` is
        what keeps the hydration walk from resolving it as a second
        instance of that component. With no client component above it, it
        has no host (#4100)."""
        parts = []
        host, mount = self._host_link(hydratable)
        if host:
            parts.append(f'bf-h="{js_string(host).replace(chr(34), "&quot;")}"')
        if mount:
            parts.append(f'bf-m="{js_string(mount).replace(chr(34), "&quot;")}"')
        call_site = self._call_site()
        if hydratable and call_site:
            parts.append(f'bf-call="{js_string(call_site).replace(chr(34), "&quot;")}"')
        if hydratable and not self._is_child():
            parts.append('bf-r=""')
        return " ".join(parts)

    def _host_link(self, hydratable: bool) -> tuple:
        """The `(host, slot)` this render names. None for a server component
        (`hydratable=False`) with no `"use client"` component above it:
        its scope id does not start with a client component's."""
        if not hydratable:
            stack = _caller_keys_stack()
            if stack and not stack[-1].linked:
                return (None, None)
        return (self._bf_parent(), self._bf_mount())

    def data_key_attr(self) -> str:
        """Emits ` data-key="<key>"` for a keyed loop item, else ''."""
        k = self._data_key()
        if is_nullish(k):
            return ""
        k_str = js_string(k).replace("&", "&amp;").replace('"', "&quot;")
        return f' data-key="{k_str}"'

    def props_attr(self) -> str:
        props = self._props()
        if not props:
            return ""
        # Exclude the internal `scope_id` key from the client hydration
        # payload: it is a server-side render detail (already carried by
        # `_scope_id` for bf-s/bf-h/bf-m emission) with zero client runtime
        # consumers -- the only bf-p parser
        # (packages/client/src/runtime/hydrate.ts's parseProps -> runInit)
        # never reads it back out. Filtered here, the single marshal
        # boundary for bf-p, so it's excluded no matter how a `scope_id`
        # key ends up in the props dict (found via the bf-p semantic-
        # comparison audit against the Hono reference adapter, which never
        # emits it).
        # A root a server component rendered holds the caller's props and
        # nothing a host added, so a prop the caller named `scope_id` stays.
        if self._caller_props():
            client_props = props
        else:
            client_props = {k: v for k, v in props.items() if str(k) != "scope_id"}
        if not client_props:
            return ""
        # The JSON must be attribute-escaped: a raw `'` inside a string value
        # (e.g. a blog paragraph) terminates the single-quoted attribute and
        # truncates the hydration payload. The browser entity-decodes the
        # attribute value, so the client's JSON.parse sees the original text.
        j = _html_escape(self.backend.encode_json(_json_ready(client_props)))
        return f" bf-p='{j}'"

    # -----------------------------------------------------------------
    # Context (SSR mirror of the client `provideContext` / `useContext`)
    # -----------------------------------------------------------------

    def provide_context(self, name: str, value: Any) -> str:
        _CONTEXT_STACKS.setdefault(name, []).append(value)
        return ""

    def revoke_context(self, name: str) -> str:
        stack = _CONTEXT_STACKS.get(name)
        if stack:
            stack.pop()
        return ""

    def use_context(self, name: str, default: Any = None) -> Any:
        stack = _CONTEXT_STACKS.get(name)
        if not stack:
            return default
        return stack[-1]

    # -----------------------------------------------------------------
    # Comment Markers
    # -----------------------------------------------------------------

    def comment(self, text: str) -> str:
        return f"<!--bf-{text}-->"

    def escape_comment_key(self, value: Any) -> str:
        """Neutralize a value for splicing into `comment`'s HTML comment
        content (#2795 follow-up). `comment` itself does no escaping --
        fine for every other caller (marker IDs like "cond-start:s0",
        "loop:l0", ...), which are entirely compiler-generated, but the
        whole-item-conditional loop's "loop-i:<key>" anchor carries a
        user-controlled key. Standard HTML escaping doesn't help inside a
        comment -- only the literal sequence "-->" terminates it early, and
        &/</>/"/' are not special there. The key's exact text doesn't need
        to round-trip (the client's mapArrayAnchored matches items
        positionally and by its own JS-computed key, never by re-parsing
        the anchor Comment.nodeValue), so replacing every "-" with the
        visually-similar U+2010 is sufficient and needs no decoding.
        """
        return self.string(value).replace("-", "‐")

    # -----------------------------------------------------------------
    # JS-equivalent value stringification
    # -----------------------------------------------------------------

    def bool_str(self, value: Any) -> str:
        return js_bool_str(value)

    def display(self, value: Any) -> Any:
        """A JSX text child's value: JSX renders nothing for a boolean
        (#3824 step 5). Any other value passes through to the text sink."""
        return "" if isinstance(value, bool) else value

    def child_text(self, value: Any, raw: bool = False) -> Any:
        """The text of a JSX child whose value is or may be an array: its
        items one after another, nested arrays flattened, each printed as a
        child on its own (nothing for `None`, `undefined`, a boolean or an
        object). Any other value prints as `string(display(value))`. Markup
        among the items (a captured slot) stays markup, and the string items
        beside it are escaped; not for `raw`, whose result goes to `raw_text`,
        the sink that encodes the text of a `<style>` / `<script>`."""
        if not isinstance(value, (list, tuple)):
            return self.string(self.display(value))
        items = [js_string(item) for item in _child_items(value)]
        if raw or not any(hasattr(item, "__html__") for item in items):
            return "".join(items)
        return self.backend.mark_raw("".join(item if hasattr(item, "__html__") else _html_escape(item) for item in items))

    def text_start(self, slot_id: str) -> str:
        return f"<!--bf:{slot_id}-->"

    def text_end(self) -> str:
        return "<!--/-->"

    def scope_comment(self, hydratable: bool = True) -> str:
        """See spec/compiler.md "Slot identity" for the comment-scope wire
        format. A server component's template passes `hydratable=False`:
        its comment never carries props, and it names its host only when a
        `"use client"` component rendered it (see `hydration_attrs`). `<`
        and `>` in the JSON are written as `\\u003c` / `\\u003e`: nothing
        is decoded inside an HTML comment, and a value holding `-->` would
        end it."""
        scope_id = self._scope_id() or ""
        host_segment = ""
        host, mount = self._host_link(hydratable)
        if host:
            host_segment = f"|h={host}|m={mount or ''}"
        props_json = ""
        props = self._props() if hydratable else None
        if props:
            encoded = self.backend.encode_json(_json_ready(props))
            props_json = "|" + encoded.replace("<", "\\u003c").replace(">", "\\u003e")
        return f"<!--bf-scope:{scope_id}{host_segment}{props_json}-->"

    def scope_comment_end(self) -> str:
        """Paired end marker for `scope_comment`, emitted after the
        fragment's last top-level node. No host/props segments -- the
        client only needs the scope id to close the boundary (#2289)."""
        scope_id = self._scope_id() or ""
        return f"<!--bf-/scope:{scope_id}-->"

    # -----------------------------------------------------------------
    # Script Registration
    # -----------------------------------------------------------------

    def register_script(self, path: str) -> None:
        seen = self._script_seen()
        if seen.get(path):
            return
        seen[path] = True
        self._scripts().append(path)

    def register_preload(self, path: str) -> None:
        """Register a `<link rel="modulepreload">` hint (a component's
        resolved TRANSITIVE-chunk preload URL, per
        `AdapterGenerateOptions.preloadAssets`) -- mirrors `register_script`
        above exactly. Kept as a SEPARATE `_preloads`/`_preload_seen` pair
        -- a preload URL and a script URL are never the same concern, so
        there is no cross-dedup to do between the two. Python lists/dicts
        are mutable REFERENCE types (unlike PHP arrays), so
        `child_bf._preloads(parent._preloads())` shares the SAME underlying
        list -- no `ArrayObject`-style wrapper is needed for cross-instance
        propagation the way the PHP port requires (see that port's
        `register_preload` docblock)."""
        seen = self._preload_seen()
        if seen.get(path):
            return
        seen[path] = True
        self._preloads().append(path)

    # -----------------------------------------------------------------
    # SSR Portal Element Registration (#3119)
    # -----------------------------------------------------------------

    def register_portal_element(self, content: str) -> None:
        """Collects an `ssrPortalOwnerScope`-flagged element's already-
        rendered, fully-evaluated markup (`jinja-adapter.ts`'s
        `wrapSsrPortalElement` captures it via a Jinja `{% set %}` set-block
        before calling here) so it can be emitted at the `portals()` outlet
        near `</body>` instead of at its source position -- the `ref`-
        callback SSR-portal pattern the dialog-style primitives use
        (`DialogOverlay`/`DialogContent`, `DropdownMenuContent`,
        `PopoverContent`, the explicit `<Portal>` component). `content`
        already carries its own `bf-po` attribute (stamped directly on its
        own tag by the compiler, matching exactly what the client
        `createPortal(el, document.body, { ownerScope })` stamps onto the
        SAME element at hydrate time), so unlike a hypothetical "wrap
        arbitrary children" collector this appends `content` UNWRAPPED -- no
        extra `bf-pi`/`bf-po` container element, which would diverge from
        what the client stamps directly onto the element itself. Returns
        `None` -- the caller sinks it through `{% set _ = ... %}`, never
        `{{ }}`, so nothing prints at the source position."""
        self._portal_elements().append(content)
        return None

    def portals(self) -> str:
        """Emits every collected SSR-portal element, in registration order.
        Place `{{ bf.portals() | safe }}` once near `</body>` in the app's
        own layout -- mirrors `scripts()` above (same "collect during
        render, emit at a single outlet" shape) and the Hono reference
        adapter's `<BfPortals />`."""
        return "\n".join(self._portal_elements())

    # -----------------------------------------------------------------
    # Child Component Rendering
    # -----------------------------------------------------------------

    def register_child_renderer(self, name: str, renderer: Callable) -> None:
        self._child_renderers()[name] = renderer

    def render_child(self, name: str, *args: Any, **kwargs: Any) -> Any:
        """Renderer contract (#1897): the renderer is invoked with TWO
        arguments -- the props dict and the INVOKING instance. A renderer
        registered on the root may be called from a nested child render, and
        the grandchild's scope/slot identity must chain off the CALLER's
        scope id, not the registrant's.

        Accepts both the kwargs form -- `bf.render_child(name, k=v, ...)` --
        and the single-dict form -- `bf.render_child(name, {'k': v})` -- the
        latter mirroring the Perl port's hashref form for callers that can't
        splat a hash into positional/keyword args."""
        return self._render_child(name, args, kwargs, from_server=False)

    def render_from_server(self, name: str, *args: Any, **kwargs: Any) -> Any:
        """`render_child` as the template of a component without
        `"use client"` calls it (#4100). Such a component never runs in the
        browser, so nothing will hydrate the child on its behalf: a
        `"use client"` child becomes a hydration root of its own, carrying
        the props of this call (see `client_root`). A child that is itself a
        server component renders as with `render_child`."""
        return self._render_child(name, args, kwargs, from_server=True)

    # -----------------------------------------------------------------
    # Scope ids (spec/scope-ids.md)
    # -----------------------------------------------------------------
    #
    # Every compiled template starts with `client_root` (a `"use client"`
    # component) or `server_root` (a component without the directive), which
    # settle the instance's scope id from where it renders:
    #
    #   * a CHILD (`child_of`: a compiled parent called it): the id the parent
    #     gave it when that id belongs to the instance's own unit, else an id
    #     minted from the parent's slot scope, the row path of the loops
    #     around the call, and the name;
    #   * a ROOT (nothing compiled placed it: the page's own component, an
    #     `island`): minted from its name and an EMPTY call path. A template
    #     runtime cannot track the sibling ordinals a hand-written tree has, so
    #     (spec "Positions") roots of one name are told apart by the occurrence
    #     number alone, which follows render order. Template rendering is
    #     synchronous, so render order is source order.
    #
    # There is no host input for a scope id: the runtime always mints.

    def region_unit(self, region_id: Any) -> dict:
        """The unit a `<Region id>` opens."""
        return {"kind": "region", "id": _attr_text(region_id)}

    def permanent_unit(self, marker: Any, id_: Any = None) -> Optional[dict]:
        """The permanent unit a node with `data-bf-permanent={marker}` and
        `id={id_}` opens, or `None` when it names no key (the router reads such
        a node as ordinary content). The key is evaluated here, at render, so a
        per-row key works."""
        key = permanent_key_of(_attr_text(marker), _attr_text(id_))
        return None if key is None else {"kind": "permanent", "key": key}

    def row_push(self, key: Any) -> str:
        """Called at the start of a loop row that renders a component call:
        `key` (the row's key, else its index) joins the row path of the calls
        inside. A key that is not a string or an integer is stringified as JS
        `String()` does; a non-finite number is refused. Returns ''."""
        row_key_text(key)
        self._row_keys().append(key)
        return ""

    def row_pop(self) -> str:
        """Called at the end of the row `row_push` began. Returns ''."""
        self._row_keys().pop()
        return ""

    def _row_path(self) -> str:
        return row_path(self._row_base() or "", *self._row_keys())

    def client_root(self, name: str, own: Optional[dict] = None) -> str:
        """Called by the template of every `"use client"` component, after
        its seeds. `own` is the unit its root element opens
        (`region_unit` / `permanent_unit`), if any. Settles the instance's
        scope id (see above).

        An instance that renders in another unit than the component that
        called it (a child written inside a `<Region>` or a permanent node of
        its host, or whose root opens one), or that a server component's
        template renders, is an independent root: it initializes itself, so
        it carries no host link, a root marker, its own `bf-p` (the props of
        the call, as the caller passed them) and, when its host is another
        client component, `bf-call` naming the call site. Rendered any other
        way (a page root, an island, a child of a `"use client"` component in
        its host's unit) it only gets its id. Returns ''."""
        independent = self._enter(name, own, host_scope=False)
        stack = _caller_keys_stack()
        call = stack[-1] if stack else None
        if not independent or call is None or call.island_props is None:
            return ""
        props = call.island_props
        call.island_props = None
        self._is_child(False)
        self._bf_parent(None)
        self._bf_mount(None)
        self._props(props)
        self._caller_props(True)
        return ""

    def server_root(self, name: str, own: Optional[dict] = None) -> str:
        """`client_root` for the template of a component without
        `"use client"`: such a component takes its host's scope instead of
        minting its own, unless it renders in another unit than its host (its
        root element opens one) or nothing placed it. Never a hydration root.
        Returns ''."""
        self._enter(name, own, host_scope=True)
        return ""

    def _enter(self, name: str, own: Optional[dict], host_scope: bool) -> bool:
        """Settle this instance's unit and scope id. Returns whether it is an
        independent root (a client component that renders in another unit
        than its host, or that a server component rendered)."""
        # A template whose root varies names its scope where each root
        # element is written, and two of them may render (a fragment of
        # roots): the first settles the instance.
        if self._entered():
            return False
        self._entered(True)
        recv = self._recv()
        unit = own if own is not None else (recv["unit"] if recv else DOCUMENT_UNIT)
        self._unit(unit)
        if recv is None:
            # Nothing compiled placed it. A scope id set by hand (a test
            # harness) stays; otherwise the runtime mints a root.
            if self._scope_id() is None:
                self._scope_id(mint_scope_id(self._used(), name, {"kind": "root", "unit": unit, "path": ""}))
            return False
        crossed = unit_tag(recv["caller_unit"]) != unit_tag(unit)
        if crossed and not host_scope:
            _refuse_unsendable(name, unit, recv)
        base = recv["base"]
        # `instance` is what a client caller hands a slot child to adopt;
        # `scope` is the position of one the caller leaves to mint (a row
        # root, or any child of a server component).
        gives_scope = recv["from_server"] or recv["own"]
        instance = None if gives_scope else base
        scope = base if gives_scope else None
        parent = (scope or instance) if host_scope else (instance or scope)
        adoptable = parent if host_scope else instance
        if adoptable and not crossed:
            self._scope_id(adoptable)
            self._row_base(recv["row"])
        else:
            position = (
                {"kind": "child", "unit": unit, "parent": parent, "row": recv["row"]}
                if parent
                else {"kind": "root", "unit": unit, "path": ""}
            )
            self._scope_id(mint_scope_id(self._used(), name, position))
            self._row_base("")
        independent = crossed or (not host_scope and recv["from_server"])
        if crossed:
            self._bf_parent(None)
            self._bf_mount(None)
            if not host_scope:
                self._call_site(instance or scope)
        return independent

    def child_of(self, caller: Optional["BarefootJS"], props: dict) -> "BarefootJS":
        """The instance a child renderer renders a child component with, for a
        call `caller`'s template made with `props` (the dict `render_child`
        hands the renderer). The one place that turns what a compiled call
        passes into the child's position: its host scope and slot, the row
        path of the loops around the call, the unit the call is written in and
        the props that cannot cross a unit. Takes those keys, and the JSX
        `key`, off `props`; the child's template then settles its id
        (`client_root` / `server_root`). `self` is the instance that holds the
        render's registry and collectors (the page root). A host's own child
        renderer calls this instead of building the child by hand."""
        host = caller or self
        child = BarefootJS(self.c, {"backend": self.backend})
        slot_id = props.pop("_bf_slot", None)
        takes_position = bool(props.pop("_bf_own", False))
        call_unit = props.pop("_bf_unit", None)
        unsendable = props.pop("_bf_unsendable", None) or {}
        # JSX `key` (a reserved prop) -> data-key on the child's scope root for
        # keyed-loop reconciliation.
        data_key = props.pop("key", None)
        if not is_nullish(data_key):
            child._data_key(data_key)
        host_scope = host._scope_id()
        stack = _caller_keys_stack()
        child._recv(
            {
                "base": f"{host_scope}_{slot_id}" if slot_id else host_scope,
                "from_server": bool(stack) and stack[-1].from_server,
                "own": takes_position,
                "row": host._row_path(),
                "unit": call_unit or host._unit(),
                "caller_unit": host._unit(),
                "unsendable": unsendable,
                "received": dict(props),
                "host": host_scope,
            }
        )
        child._is_child(True)
        if slot_id:
            child._bf_parent(host_scope)
            child._bf_mount(slot_id)
        self.share_with(child)
        return child

    def share_with(self, other: "BarefootJS") -> None:
        """Hand `other` this render's registry and collectors, by reference: a
        child's `register_script`, a nested `render_child` and every mint land
        in the one page they belong to (#1897, #3119)."""
        other._child_renderers(self._child_renderers())
        other._used(self._used())
        for attr in ("_scripts", "_script_seen", "_preloads", "_preload_seen", "_portal_elements"):
            getattr(other, attr)(getattr(self, attr)())

    def _render_child(self, name: str, args: tuple, kwargs: dict, from_server: bool) -> Any:
        renderer = self._child_renderers().get(name)
        if renderer is None:
            raise RuntimeError(f"No renderer registered for child component '{name}'")
        if len(args) == 1 and isinstance(args[0], dict) and not kwargs:
            props = dict(args[0])
        else:
            props = {}
            it = iter(args)
            for k, v in zip(it, it):
                props[k] = v
            props.update(kwargs)
        # Guard on `in` so a childless invocation doesn't gain a spurious
        # `children: None` key -- preserves the historical "only touch
        # children when present" behaviour.
        if "children" in props:
            props["children"] = self.backend.materialize(props["children"])
        # Record the keys this call passes for the child's `passed` while its
        # template renders. The renderer builds the child's own instance, so
        # the record rides on a per-thread stack rather than on that object;
        # rendering is synchronous, so its top is always the keys of the
        # component whose template is running.
        stack = _caller_keys_stack()
        # A client component's template (`render_child`) links what it
        # renders. A server component's (`render_from_server`) passes on the
        # link it has itself: the call that is rendering it is the top of
        # the stack, and a page root has none.
        linked = not from_server or (bool(stack) and stack[-1].linked)
        stack.append(
            _ChildCall(frozenset(str(k) for k in props), _island_props(props), linked, from_server)
        )
        try:
            # Keyword mangling applied wherever a props dict becomes template
            # variables -- see the module docstring's divergence notes.
            props = {jinja_ident(k): v for k, v in props.items()}
            return renderer(props, self)
        finally:
            stack.pop()

    def passed(self, name: str, fallback: Any) -> bool:
        """Whether this component's caller passed the prop `name`, even as
        None: JS's `name in props`, which a template can't ask of its vars
        (every declared prop is seeded, so an omitted one reads as its
        default or `UNDEF`, as a present `undefined` one does). A `{...props}` spread onto a child carries a param only
        when this is true. The keys are those `render_child` recorded for a
        child and `_props` for the root; with neither recorded (a root
        rendered without `_props`), `fallback`, the template's own "not
        nil" test, decides."""
        stack = _caller_keys_stack()
        if stack:
            return name in stack[-1].keys
        root_props = self._props()
        if isinstance(root_props, dict):
            return name in root_props
        return bool(fallback)

    # -----------------------------------------------------------------
    # Bulk registration from build manifest
    # -----------------------------------------------------------------

    def register_components_from_manifest(
        self, manifest: dict, signal_init: Optional[dict] = None
    ) -> None:
        """`vite build` (via `@barefootjs/jinja/vite`'s `barefoot()` plugin)
        emits a manifest describing every component the page might invoke.
        This walks that manifest and registers one child
        renderer per UI registry entry -- the path shape `ui/<name>/index`
        maps to the `<name>` slot key -- and one per export the entry's
        `components` map lists, under the snake_case key the generated
        template invokes via `bf.render_child('<key>', ...)`.

        `signal_init` is an opt-in override dict keyed by slot key
        (`{slot_key: props -> dict}`) for cases the static ssrDefaults
        extractor can't see through."""
        signal_inits = signal_init or {}
        self._attrs["_manifest_children_registered"] = True
        # A key registered before this call keeps its renderer, in both
        # passes: the first `island` call runs this registration on a host
        # that may already hold one, or that already ran it.
        held = set(self._child_renderers())
        exports = []
        for entry_name, entry in (manifest or {}).items():
            # `__barefoot__` is the runtime entry, not a component.
            if entry_name == "__barefoot__":
                continue
            m = _MANIFEST_ENTRY_RE.match(entry_name)
            if not m:
                continue
            slot_key = m.group(1)
            marked = (entry or {}).get("markedTemplate", "") if isinstance(entry, dict) else ""
            if not marked:
                continue
            template_name = _template_name_from_marked(marked)

            signal_init_fn = signal_inits.get(slot_key)
            manifest_defaults = (entry or {}).get("ssrDefaults") if isinstance(entry, dict) else None

            if slot_key not in held:
                self.register_child_renderer(
                    slot_key,
                    self._manifest_child_renderer(template_name, signal_init_fn, manifest_defaults),
                )
            components = entry.get("components")
            if isinstance(components, dict):
                exports.extend(components.items())

        # Each export of a module under the snake_case key the compiled
        # templates call (`bf.render_child('toggle_group', ...)` for
        # `ui/toggle-group/index`), with its own template, defaults and scope
        # name. Registered after every directory key and winning over them,
        # as the Perl runtime does: for `ui/toast/index` the key `toast` is
        # Toast's own row, not the module's first template, and an export
        # `Header` of `ui/cards/index` is not shadowed by `ui/header/index`.
        for component, row in sorted(exports, key=lambda e: e[0]):
            if not isinstance(row, dict) or not row.get("markedTemplate"):
                continue
            key = _snake_case(component)
            if key in held:
                continue
            self.register_child_renderer(
                key,
                self._manifest_child_renderer(
                    _template_name_from_marked(row["markedTemplate"]),
                    signal_inits.get(key),
                    row.get("ssrDefaults"),
                ),
            )

    def _manifest_child_renderer(
        self,
        template_name: str,
        signal_init_fn: Optional[Callable],
        manifest_defaults: Optional[dict],
    ) -> Callable:
        """A child renderer for `bf.render_child` that renders
        `template_name` with `manifest_defaults` (or `signal_init_fn`) seeding
        the template vars, sharing this instance's registry and collectors.
        The child's position comes from `child_of`; its template names the
        component (`client_root` / `server_root`), which is what the client
        hydrates a root by."""
        parent = self  # see module divergence notes re: no weakref needed

        def renderer(props: dict, caller: Optional["BarefootJS"] = None) -> str:
            child_bf = parent.child_of(caller, props)

            extra: dict = {}
            if signal_init_fn:
                extra = signal_init_fn(props)
            elif manifest_defaults:
                extra = _derive_stash_from_defaults(manifest_defaults, props)

            html = parent.backend.render_named(
                template_name, child_bf, {**props, **extra}
            )
            if isinstance(html, str) and html.endswith("\n"):
                html = html[:-1]  # chomp: remove at most one trailing newline
            return html

        return renderer

    # -----------------------------------------------------------------
    # Islands: a component rendered inside a host template the app owns
    # -----------------------------------------------------------------

    def island(self, name: str, *args: Any, **kwargs: Any) -> Any:
        """Render the compiled component `name` as a self-contained
        hydration root and return the HTML as `Markup`, so a host template
        drops any number of components into markup it renders itself:

            {{ bf.island('LikeButton', {'id': 1, 'initial': 12}) }}
            {{ bf.island('LikeButton', id=1, initial=12) }}

        Each call gives the island its own scope id (`<Name>_<suffix>`, minted
        from the render's used-set, so the ids of one render are distinct and
        a second render of the same page gives the same ones), records the props for `bf-p` (so the client hydrates with the values
        the server rendered, including props no DOM attribute carries), seeds
        the component's `ssrDefaults` from the build manifest
        (`config["manifest"]`, a dict or a callable returning one) for every
        template variable the caller did not pass, registers the manifest's
        child renderers once, and shares this instance's script / preload /
        portal collectors, so one `scripts()` / `portals()` in the layout
        emits each asset once.

        Without a manifest the component's template is rendered under its
        own name with no seeded defaults; with one, a name the manifest does
        not list raises rather than rendering a silently empty island."""
        if len(args) == 1 and isinstance(args[0], dict) and not kwargs:
            props = dict(args[0])
        else:
            props = {}
            it = iter(args)
            for k, v in zip(it, it):
                props[k] = v
            props.update(kwargs)
        props = {k: self.backend.materialize(v) for k, v in props.items()}

        template = name
        defaults = None
        manifest = self._manifest()
        if manifest is not None:
            found = _island_entry(manifest, name)
            if found is None:
                raise LookupError(f'BarefootJS: island "{name}" is not a component in the build manifest')
            template = _template_name_from_marked(found.get("markedTemplate")) or name
            defaults = found.get("ssrDefaults")
            if not self._attrs.get("_manifest_children_registered"):
                self.register_components_from_manifest(manifest)
            self._register_manifest_components_once(manifest)

        # The island is a root: nothing compiled placed it. Its template mints
        # its id (`client_root`) from the name and an empty call path, so two
        # islands of one name get their ids from the occurrence number, in the
        # order the host's template renders them.
        island = BarefootJS(self.c, {**self.config, "backend": self.backend})
        island._props(props)
        self.share_with(island)

        variables = {**props, **(_derive_stash_from_defaults(defaults, props) if isinstance(defaults, dict) else {})}
        if "searchParams" not in variables:
            request_query = getattr(self.backend, "request_query", None)
            variables["searchParams"] = self.search_params(request_query() if callable(request_query) else "")

        # The island is a root: `passed` answers from its own props, not from
        # an enclosing `render_child` call that happens to be on the stack.
        # It also starts unlinked: a server component it renders names a host
        # only once a client component's template has rendered something
        # (`render_child`).
        stack = _caller_keys_stack()
        stack.append(_ChildCall(frozenset(str(k) for k in props), linked=False))
        try:
            html = self.backend.render_named(template, island, variables)
        finally:
            stack.pop()
        if isinstance(html, str) and html.endswith("\n"):
            html = html[:-1]
        return self.backend.mark_raw(html)

    def _register_manifest_components_once(self, manifest: dict) -> None:
        """Register every component the build manifest lists as a child
        renderer, under the snake_case key the compiled templates call, once
        per request, so an island's `render_child` calls resolve: a component
        imported from another source file (`Parent.tsx` -> `Child.tsx`) as
        well as one exported from the island's own file (`ToggleItem` in
        `Toggle.tsx`). Each export's own `components` row supplies its
        template and `ssrDefaults`; a file built without that map registers
        its single row. `register_components_from_manifest` covers only the
        `ui/<name>/index` registry. A renderer already held under a key is
        kept."""
        if self._attrs.get("_manifest_components_registered"):
            return
        self._attrs["_manifest_components_registered"] = True
        registry = self._child_renderers()
        for entry_name in sorted(manifest):
            entry = manifest[entry_name]
            if entry_name == "__barefoot__" or not isinstance(entry, dict):
                continue
            components = entry.get("components")
            if isinstance(components, dict):
                rows = components
            elif "/" in entry_name:
                rows = {}
            else:
                rows = {entry_name: entry}
            for component in sorted(rows):
                row = rows[component]
                if not isinstance(row, dict) or not row.get("markedTemplate"):
                    continue
                key = _snake_case(component)
                if key in registry:
                    continue
                template_name = _template_name_from_marked(row["markedTemplate"])
                self.register_child_renderer(
                    key, self._manifest_child_renderer(template_name, None, row.get("ssrDefaults"))
                )

    def _manifest(self) -> Optional[dict]:
        """The manifest `island` resolves against: `config["manifest"]`, or
        the dict a callable there returns (None when absent)."""
        m = self.config.get("manifest")
        if callable(m):
            m = m()
        return m if isinstance(m, dict) else None

    # -----------------------------------------------------------------
    # Script Output
    # -----------------------------------------------------------------

    def scripts(self) -> str:
        """Renders every collected `<link rel="modulepreload">` hint, THEN
        every collected `<script type="module">` tag -- preloads always
        precede the scripts they describe, or the hint is useless. Preloads
        carry no execution-order constraint the way scripts do (they are
        just hints, not code that runs), so registration order is emitted
        as-is."""
        tags = [f'<link rel="modulepreload" crossorigin href="{path}">' for path in self._preloads()]
        tags += [f'<script type="module" src="{path}"></script>' for path in self._scripts()]
        return "\n".join(tags)

    # -----------------------------------------------------------------
    # Streaming SSR (Out-of-Order)
    # -----------------------------------------------------------------

    def streaming_bootstrap(self) -> str:
        return (
            "<script>(function(){function s(id){"
            "var a=document.querySelector('[bf-async=\"'+id+'\"]');"
            "var t=document.querySelector('template[bf-async-resolve=\"'+id+'\"]');"
            "if(!a||!t)return;"
            "a.replaceChildren(t.content.cloneNode(true));"
            "a.removeAttribute('bf-async');"
            "t.remove();"
            "requestAnimationFrame(function(){if(window.__bf_hydrate)window.__bf_hydrate()})"
            "};window.__bf_swap=s})()</script>"
        )

    def async_boundary(self, id_: str, fallback_html: Any) -> str:
        fallback_html = self.backend.materialize(fallback_html)
        return f'<div bf-async="{id_}">{fallback_html}</div>'

    def async_resolve(self, id_: str, content_html: Any) -> str:
        return f'<template bf-async-resolve="{id_}">{content_html}</template><script>__bf_swap("{id_}")</script>'

    # -----------------------------------------------------------------
    # JS-compat callees (#1189) -- invoked from generated Jinja templates as
    # `{{ bf.json(val) }}`, `{{ bf.floor(val) }}`, etc.
    # -----------------------------------------------------------------

    def json(self, value: Any) -> str:
        """JS `JSON.stringify`. A number is written as JS writes it
        (`_format_js_number`): an integral float has no `.0`, `-0` is `0`,
        an exponent is unpadded (`-4e-8`, `-4e+21`), and NaN / Infinity are
        `null`, at any depth (#3787); `json.dumps` would write `-2.0` /
        `-4e-08`. Lists and dicts are walked here with sorted keys, as the
        default encoder does; strings and other leaves go through the
        backend's encoder. `undefined` follows `JSON.stringify` too: a member
        holding it is skipped, an element is written as `null`, and at the
        top level the result is `UNDEF` itself (no string), which prints
        nothing and omits an attribute."""
        if is_undefined(value):
            return value
        if _evaluator._is_number(value):
            n = float(value)
            return "null" if math.isnan(n) or math.isinf(n) else _format_js_number(n)
        if isinstance(value, (list, tuple)):
            return "[" + ",".join("null" if is_undefined(v) else self.json(v) for v in value) + "]"
        if isinstance(value, dict):
            members = sorted(((str(k), v) for k, v in value.items() if not is_undefined(v)), key=lambda kv: kv[0])
            return "{" + ",".join(
                self.backend.encode_json(k) + ":" + self.json(v) for k, v in members
            ) + "}"
        return self.backend.encode_json(value)

    def string(self, value: Any) -> str:
        return js_string(value)

    def attr_value(self, value: Any) -> Any:
        """The print of a dynamic attribute value. Markup a component
        received (JSX children, a JSX-valued prop) is marked safe for element
        content, which autoescape would leave as it is inside an attribute
        too, so it is escaped here. Any other value is returned unchanged for
        autoescape."""
        if self.is_undefined(value) or not hasattr(value, "__html__"):
            return value
        return self.backend.mark_raw(_escape_markup_attr(str.__str__(value.__html__())))

    def raw_text(self, tag: str, parts: Any) -> str:
        """The text of a `<style>` / `<script>` element (`tag`).

        The HTML parser decodes no character reference there, so the value
        is NOT HTML-escaped (`a[href="x"]` must reach the CSS parser as
        written); the template prints the result with `| safe`. Each `<`
        that could begin markup and each `&` that could begin a character
        reference is rewritten instead, in a form CSS / JS reads back as the
        same character: `\\3c ` / `\\26 ` in a `<style>`, `\\u003c` /
        `\\u0026` in a `<script>`. That leaves no end tag, no `<!--` /
        `<script`, no tag and no reference at all, so the text is the same
        both as raw text and where the element lands in foreign content
        (inside an `<svg>`). Mirrors `escapeRawText` in `@barefootjs/shared`.

        `parts` is the element's WHOLE text as the list of its pieces (static
        text and each expression's value): they are joined first and encoded
        once, because markup can be spelled across pieces
        (`['<', '/style>']`).
        """
        if isinstance(parts, (list, tuple)):
            text = "".join(str(js_string(part)) for part in parts)
        else:
            text = str(js_string(parts))
        escapes = _RAW_TEXT_STYLE_ESCAPE if tag == "style" else _RAW_TEXT_SCRIPT_ESCAPE

        def rewrite(match: "re.Match[str]") -> str:
            run = match.group(1)
            return (run[1:] if len(run) % 2 else run) + escapes[match.group(2)]

        return _RAW_TEXT_MARKUP_OPEN_RE.sub(rewrite, text)

    def number(self, value: Any) -> float:
        return js_number(value)

    def truthy(self, value: Any) -> bool:
        return js_truthy(value)

    # Boxes for a value-position JS `l || r` / `l && r` (#3824): the adapter
    # spells `l || r` as `(bf.keep_truthy(l) or [r])[0]` and `l && r` as
    # `(bf.keep_falsy(l) or [r])[0]`. `keep_truthy` is the one-element list
    # `[value]` when `value` is JS-truthy and `[]` otherwise (`keep_falsy`
    # the reverse), so Jinja's `or` stops at `value`'s box exactly when JS
    # returns `value` itself and builds `[r]` only otherwise (the short
    # circuit); `[0]` unboxes the operand. Each operand appears once, so a
    # chain grows linearly.
    def keep_truthy(self, value: Any) -> list[Any]:
        return [value] if js_truthy(value) else []

    def keep_falsy(self, value: Any) -> list[Any]:
        return [] if js_truthy(value) else [value]

    # The box for a value-position JS `l ?? r` (#3839): the adapter spells it
    # as `(bf.keep_nonnil(l) or [r])[0]`, so each operand appears once and a
    # chain grows linearly. `l` is absent when it is `None` or the template
    # engine's undefined sentinel (a var or key that was never set, which JS
    # reads as `undefined`). This module does not import the engine, so the
    # backend answers which values are its sentinel (`is_undefined`).
    def keep_nonnil(self, value: Any) -> list[Any]:
        return [] if self.is_nullish(value) else [value]

    @property
    def undefined(self) -> Any:
        """JS `undefined`, the runtime's `UNDEF`: how a template spells the
        `undefined` identifier, an omitted method argument's default and a
        `?.` over a nullish receiver (`bf.undefined`)."""
        return undefined()

    # The nil tests (spec/js-undefined-value.md, "Decisions" (3)): JS
    # `x === undefined`, `x === null` and the loose `x == null`. A template
    # spells a nil-test plan through them. `undefined` is `UNDEF` or any
    # other Jinja `Undefined` the backend reports (a host Environment built
    # with another `undefined` class); `null` is host `None`.
    def is_undefined(self, value: Any) -> bool:
        return is_undefined(value) or self._backend_undefined(value)

    def is_null(self, value: Any) -> bool:
        return is_null(value)

    def is_nullish(self, value: Any) -> bool:
        return value is None or self.is_undefined(value)

    def _backend_undefined(self, value: Any) -> bool:
        test = getattr(self.backend, "is_undefined", None)
        return bool(test(value)) if test is not None else False

    def sub(self, a: Any, b: Any) -> float:
        """JS binary `-`: ToNumber of both operands (`undefined` is NaN,
        `null` is 0)."""
        return _evaluator._binary("-", a, b)

    def mul(self, a: Any, b: Any) -> float:
        """JS binary `*`: ToNumber of both operands."""
        return _evaluator._binary("*", a, b)

    # JS primitive helpers (spec/js-primitive-semantics.md, "Operation
    # table"): ToNumber, ToString, `===`, the relational operators, binary
    # `+` and unary `-`. Each delegates to the callback evaluator's primitive
    # of the same operation, so a template helper call and a callback body
    # share one implementation. Unlike `number` and `string` (display
    # helpers: None -> NaN / ""), None reads as JS null here (0 / "null").

    def to_number(self, value: Any) -> float:
        return _evaluator._to_number(value)

    def to_string(self, value: Any) -> str:
        return _evaluator._to_string(value)

    def strict_eq(self, a: Any, b: Any) -> bool:
        return _evaluator._strict_eq(a, b)

    def lt(self, a: Any, b: Any) -> bool:
        return _evaluator._relational("<", a, b)

    def le(self, a: Any, b: Any) -> bool:
        return _evaluator._relational("<=", a, b)

    def gt(self, a: Any, b: Any) -> bool:
        return _evaluator._relational(">", a, b)

    def ge(self, a: Any, b: Any) -> bool:
        return _evaluator._relational(">=", a, b)

    def plus(self, a: Any, b: Any) -> Any:
        return _evaluator._binary("+", a, b)

    def neg(self, value: Any) -> Any:
        return _evaluator._unary("-", value)

    def div(self, a: Any, b: Any) -> float:
        """JS `/` (#3474): IEEE division. The quotient keeps its fraction,
        and a zero divisor gives NaN or an infinity signed by both operands,
        the zero's included (`1 / -0` is -Infinity, and the int
        `NEGATIVE_ZERO` converts to -0.0), where Python's `/` raises
        `ZeroDivisionError`."""
        an, bn = _evaluator._to_number(a), _evaluator._to_number(b)
        if bn == 0:
            if an == 0 or an != an:
                return float("nan")
            return math.copysign(math.inf, an) * math.copysign(1.0, bn)
        return an / bn

    def mod(self, a: Any, b: Any) -> Any:
        """JS `%`: remainder with the dividend's sign. Python's `math.fmod`
        implements the same C-style fmod semantics as JS `%` for finite
        operands (sign-of-dividend remainder); domain errors (zero divisor,
        infinite dividend) map to NaN, matching JS. Two int operands with a
        non-zero divisor keep an int result, as Python's own `%` did, so a
        template-emitted remainder (#3474) still indexes a list. A zero
        remainder of a negative dividend is JS's `-0`, the int
        `NEGATIVE_ZERO`."""
        if _is_int(a) and _is_int(b) and b != 0:
            r = abs(a) % abs(b)
            if r == 0 and (a < 0 or isinstance(a, _NegativeZero)):
                return NEGATIVE_ZERO
            return -r if a < 0 else r
        an, bn = _evaluator._to_number(a), _evaluator._to_number(b)
        try:
            return math.fmod(an, bn)
        except (ValueError, OverflowError):
            return float("nan")

    def floor(self, value: Any) -> float:
        n = _evaluator._to_number(value)
        if _is_nan(n) or _is_inf(n):
            return n
        return float(math.floor(n))

    def ceil(self, value: Any) -> float:
        n = _evaluator._to_number(value)
        if _is_nan(n) or _is_inf(n):
            return n
        return float(math.ceil(n))

    def round(self, value: Any) -> float:
        return _evaluator._math_round(_evaluator._to_number(value))

    def min(self, a: Any, b: Any) -> float:
        """`Math.min(a, b)` -- two-arg form only (#2168 math-methods).
        JS returns NaN if either operand is NaN."""
        x, y = _evaluator._to_number(a), _evaluator._to_number(b)
        if _is_nan(x):
            return x
        if _is_nan(y):
            return y
        return x if x < y else y

    def max(self, a: Any, b: Any) -> float:
        x, y = _evaluator._to_number(a), _evaluator._to_number(b)
        if _is_nan(x):
            return x
        if _is_nan(y):
            return y
        return x if x > y else y

    def abs(self, value: Any) -> float:
        """`Math.abs()` (#2168 math-methods)."""
        n = _evaluator._to_number(value)
        return n if _is_nan(n) else abs(n)

    def date(self, recv: Any, op: str) -> Any:
        """`date(recv, op)` -- zero-arg `Date.prototype` method lowering
        (#2274, spec entry "date"). `recv` arrives as either this runtime's
        own `datetime` or an ISO-8601 string (a template prop may carry
        either depending on how the host populated it). A naive `datetime`
        is treated as already-UTC (this runtime never produces one); an
        aware one converts via `astimezone` so a non-UTC-offset input still
        dispatches against the right instant. `.month` is 1-based in
        Python; only `getUTCMonth` subtracts 1 to match JS's 0-based month.
        `getTime` divides the exact `timedelta` from the epoch by a 1ms
        `timedelta` (floor division on an exact `timedelta` ratio) rather
        than rounding a float ms value, so a pre-epoch instant stays
        exact."""
        if isinstance(recv, datetime.datetime):
            dt = recv
        else:
            # `fromisoformat` only learned the bare `Z` suffix in 3.11 but
            # accepts an explicit `+00:00` offset since 3.7, so a `>=3.10`
            # install parses the same string once rewritten. A nil or
            # unparseable receiver degrades to the zero value the Go / Rust
            # / Perl helpers document, not a render-time crash.
            s = str(recv)
            if s.endswith("Z"):
                s = s[:-1] + "+00:00"
            try:
                dt = datetime.datetime.fromisoformat(s)
            except ValueError:
                return "" if op == "toISOString" else 0
        dt = dt.replace(tzinfo=datetime.timezone.utc) if dt.tzinfo is None else dt.astimezone(datetime.timezone.utc)
        if op == "getUTCFullYear":
            return dt.year
        if op == "getUTCMonth":
            return dt.month - 1
        if op == "getUTCDate":
            return dt.day
        if op == "getUTCHours":
            return dt.hour
        if op == "getUTCMinutes":
            return dt.minute
        if op == "getUTCSeconds":
            return dt.second
        if op == "getTime":
            return (dt - _DATE_EPOCH) // datetime.timedelta(milliseconds=1)
        if op == "toISOString":
            return (
                f"{dt.year:04d}-{dt.month:02d}-{dt.day:02d}T"
                f"{dt.hour:02d}:{dt.minute:02d}:{dt.second:02d}."
                f"{dt.microsecond // 1000:03d}Z"
            )
        return 0

    # Range-valid fixed offset ±HH:MM — hours 00-23, minutes 00-59 (#2344,
    # mirrors OFFSET_RE in packages/client/src/format-date.ts). An
    # out-of-range shape ('+25:00') falls through to the tzdata lookup,
    # fails it, and raises — matching the JS reference's RangeError.
    _FORMAT_DATE_TZ_RE = re.compile(r"^([+-])([01]\d|2[0-3]):([0-5]\d)$")
    _FORMAT_DATE_TOKEN_RE = re.compile(r"YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D")

    # `names`-table section offsets (spec/template-helpers.md "format_date",
    # #2334) -- mirrors packages/client/src/format-date.ts's
    # MONTHS_WIDE/MONTHS_ABBR/WEEKDAYS_WIDE/WEEKDAYS_ABBR constants.
    _FORMAT_DATE_MONTHS_WIDE = 0
    _FORMAT_DATE_MONTHS_ABBR = 12
    _FORMAT_DATE_WEEKDAYS_WIDE = 24
    _FORMAT_DATE_WEEKDAYS_ABBR = 31

    def format_date(
        self, recv: Any, pattern: str, tz: str, names: Optional[list] = None
    ) -> str:
        """`format_date(recv, pattern, tz, names)` -- the lowering target for
        a `formatDate(date, pattern, timeZone, names)` call (#2324 numeric
        tokens, #2334 name tokens; spec entry "format_date"). `recv` follows
        the same receiver contract as `date` above -- this runtime's own
        `datetime` or an ISO-8601 string; a nil or unparseable receiver
        renders `''` (never a crash, never "now"). Mirrors
        packages/client/src/format-date.ts byte-for-byte. Canonical arity is
        4 -- the lowering always supplies `tz` and `names` (defaulting
        `'UTC'` and `[]`).

        `tz` (#2344) is `'UTC'`, a range-valid fixed offset `±HH:MM`, or a
        canonical IANA zone name ('Asia/Tokyo') resolved through tzdata
        via `zoneinfo` -- the zone's UTC offset AT THE INSTANT being
        formatted (DST-aware, historical-transition-aware, seconds
        precision: pre-standard LMT offsets like Tokyo's +09:18:59 count).
        Any other value -- an unknown zone, a non-canonical spelling, a
        malformed or out-of-range offset ('+9:00', '+25:00') -- raises
        ValueError, aborting the render loudly: the JS reference throws a
        RangeError there, and a silently substituted timezone is the one
        failure mode this helper must not have (the pre-#2344
        normalize-to-UTC total function is gone). The receiver contract
        still precedes tz validation (nil/unparseable -> '' first). The
        shifted instant's UTC calendar fields are what the pattern tokens
        read -- the shifted UTC clock face IS the local clock face in that
        zone. The shift and field derivation run on
        integers (Hinnant civil-from-days), NOT on a shifted `datetime`:
        a positive offset on 9999-12-31 lands in year 10000, past
        `datetime.max`, and must render `10000-…` like the JS reference
        instead of overflowing (golden vector "positive offset pushes the
        far-future instant past year 9999"). The weekday used by `dddd`/
        `ddd` comes from the SAME integer path -- `(shifted_ms // 86_400_000
        + 4) % 7` (Python floor division; `+4` because epoch day 0,
        1970-01-01, is a Thursday, and the table is Sunday-first so
        `weekday == 0` must mean Sunday) -- rather than re-deriving it from
        `yoe`/`doy`, so it stays correct across the same year-10000
        overflow boundary the civil-from-days math above already handles.

        `pattern` is scanned longest-match over
        `YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D` (`_FORMAT_DATE_TOKEN_RE`,
        alternation ordered so longer tokens win before their shorter
        prefixes); every other character -- including multi-byte ones like
        年/月/日 -- passes through literally. `YYYY` is `abs(year)`
        zero-padded to 4 digits, `-`-prefixed for a negative year; `MM`/`DD`
        zero-pad to 2; `M`/`D` are bare. `MMMM`/`MMM` read `names[month-1]`
        / `names[12+month-1]` (wide/abbreviated month name); `dddd`/`ddd`
        read `names[24+weekday]` / `names[31+weekday]` (wide/abbreviated
        weekday name, Sunday-first) -- `names` is the flat table documented
        on the module's `formatDate` JS sibling: `[0..11]` wide months,
        `[12..23]` abbreviated months, `[24..30]` wide weekdays, `[31..37]`
        abbreviated weekdays. An index past the end of (or an altogether
        missing) `names` table renders `''` for that token, never an
        `IndexError`."""
        names = names or []

        def _name_at(index: int) -> str:
            return names[index] if 0 <= index < len(names) else ""

        if isinstance(recv, datetime.datetime):
            dt = recv
        else:
            s = str(recv)
            if s.endswith("Z"):
                s = s[:-1] + "+00:00"
            try:
                dt = datetime.datetime.fromisoformat(s)
            except ValueError:
                return ""
        dt = dt.replace(tzinfo=datetime.timezone.utc) if dt.tzinfo is None else dt.astimezone(datetime.timezone.utc)
        offset_ms = 0
        if tz != "UTC":
            m = self._FORMAT_DATE_TZ_RE.match(tz)
            if m:
                offset_ms = (-1 if m.group(1) == "-" else 1) * (
                    int(m.group(2)) * 3_600 + int(m.group(3)) * 60
                ) * 1_000
            else:
                offset_ms = self._format_date_zone_offset_ms(tz, dt)
        delta = dt - _DATE_EPOCH
        epoch_ms = (delta.days * 86_400 + delta.seconds) * 1_000 + delta.microseconds // 1_000
        shifted_ms = epoch_ms + offset_ms
        # Hinnant civil-from-days over Python's floor division (exact for
        # negative epochs and for days past datetime.max).
        z = shifted_ms // 86_400_000 + 719_468
        era = z // 146_097
        doe = z - era * 146_097
        yoe = (doe - doe // 1_460 + doe // 36_524 - doe // 146_096) // 365
        doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
        mp = (5 * doy + 2) // 153
        day = doy - (153 * mp + 2) // 5 + 1
        month = mp + 3 if mp < 10 else mp - 9
        year = yoe + era * 400 + (1 if month <= 2 else 0)
        yyyy = ("-" if year < 0 else "") + f"{abs(year):04d}"
        # Weekday from the SAME integer path as the civil-from-days fields
        # above (NOT re-derived from yoe/doy) -- 0=Sunday, matching the
        # table's Sunday-first layout. `(shifted_ms // 86_400_000)` is the
        # signed epoch-day count (Python floor division, exact for negative
        # epochs); `+4` anchors it since epoch day 0 (1970-01-01) is a
        # Thursday.
        days = shifted_ms // 86_400_000
        weekday = (days + 4) % 7

        def _sub(match: "re.Match[str]") -> str:
            token = match.group(0)
            if token == "YYYY":
                return yyyy
            if token == "MMMM":
                return _name_at(self._FORMAT_DATE_MONTHS_WIDE + month - 1)
            if token == "MMM":
                return _name_at(self._FORMAT_DATE_MONTHS_ABBR + month - 1)
            if token == "MM":
                return f"{month:02d}"
            if token == "M":
                return str(month)
            if token == "DD":
                return f"{day:02d}"
            if token == "D":
                return str(day)
            if token == "dddd":
                return _name_at(self._FORMAT_DATE_WEEKDAYS_WIDE + weekday)
            if token == "ddd":
                return _name_at(self._FORMAT_DATE_WEEKDAYS_ABBR + weekday)
            return token

        return self._FORMAT_DATE_TOKEN_RE.sub(_sub, pattern)

    @staticmethod
    def _format_date_zone_offset_ms(tz: str, dt: datetime.datetime) -> int:
        """Resolve a canonical IANA zone ID's UTC offset (whole ms, always
        second-granular) at instant `dt` through `zoneinfo` (#2344). An
        unresolvable id raises ValueError — loud, never a silent UTC
        fallback. `astimezone` on an instant within ~14h of `datetime.max`
        overflows year 9999 while the SHIFTED rendering must not (the
        civil-from-days integer path handles year 10000); no real zone
        transitions in the final days of December, so the offset two days
        earlier is the same offset — the retry keeps the far-future vector
        inside `datetime`'s range without changing the resolved offset."""
        try:
            zone = zoneinfo.ZoneInfo(tz)
        except (zoneinfo.ZoneInfoNotFoundError, ValueError, KeyError, OSError):
            raise ValueError(f"format_date: unresolvable timeZone {tz!r}") from None
        try:
            offset = dt.astimezone(zone).utcoffset()
        except OverflowError:
            offset = (dt - datetime.timedelta(days=2)).astimezone(zone).utcoffset()
        assert offset is not None  # ZoneInfo always yields a concrete offset
        return (offset.days * 86_400 + offset.seconds) * 1_000

    # -----------------------------------------------------------------
    # Array / String method helpers (#1448 Tier A)
    # -----------------------------------------------------------------

    def includes(self, recv: Any, elem: Any) -> bool:
        # `Array.prototype.includes(x)` + `String.prototype.includes(sub)`
        # lower to the same `bf.includes(recv, elem)` shape -- see #1448
        # Tier A. Dispatch on `recv`'s Python type: a `list` scans elements
        # with `evaluator._same_value_zero` (#2075) -- SameValueZero
        # membership, matching `Array.prototype.includes`'s semantics (no
        # cross-type coercion, e.g. `[2].includes("2")` is false; NaN
        # matches NaN) and the evaluator's serialized-callback `.includes`
        # arm, so both positions agree. A `dict` (JS has no `.includes` on
        # plain objects) and anything else falls through to the string
        # branch: substring search via `js_string` coercion.
        if isinstance(recv, list):
            return any(_evaluator._same_value_zero(item, elem) for item in recv)
        if isinstance(recv, dict):
            return False
        s = js_string(recv)
        e = _evaluator._to_string(elem)
        return e in s

    def filter(self, recv: Any, pred: Callable[[Any], Any]) -> list:
        if not isinstance(recv, list):
            return []
        return [x for x in recv if pred(x)]

    def every(self, recv: Any, pred: Callable[[Any], Any]) -> bool:
        if not isinstance(recv, list):
            return True
        return all(pred(x) for x in recv)

    def some(self, recv: Any, pred: Callable[[Any], Any]) -> bool:
        if not isinstance(recv, list):
            return False
        return any(pred(x) for x in recv)

    def find(self, recv: Any, pred: Callable[[Any], Any]) -> Any:
        if not isinstance(recv, list):
            return undefined()
        for item in recv:
            if pred(item):
                return item
        return undefined()

    def find_index(self, recv: Any, pred: Callable[[Any], Any]) -> int:
        if not isinstance(recv, list):
            return -1
        for i, item in enumerate(recv):
            if pred(item):
                return i
        return -1

    def find_last(self, recv: Any, pred: Callable[[Any], Any]) -> Any:
        if not isinstance(recv, list):
            return undefined()
        for item in reversed(recv):
            if pred(item):
                return item
        return undefined()

    def find_last_index(self, recv: Any, pred: Callable[[Any], Any]) -> int:
        if not isinstance(recv, list):
            return -1
        for i in range(len(recv) - 1, -1, -1):
            if pred(recv[i]):
                return i
        return -1

    def style_object(self, *pairs: Any) -> Markup:
        """Builds the CSS string for a `style={{...}}` JSX object-literal
        attribute (#2261) -- `pairs` alternates CSS key (always a
        compile-time-known literal), then value. A value that fails
        `_has_unsafe_style_value` (after JS-`String()`-style
        stringification) is DROPPED -- the whole `key:value` pair is
        omitted -- matching Hono's oracle behavior exactly. The final
        joined string is STILL HTML-escaped (mirroring Hono's own
        `escapeToBuffer` call on its accumulated style string) -- a "safe"
        value can still carry a literal `"`/`'`/`&` (e.g. a BALANCED-quote
        CSS string value like `"hello"` passes the structural scan) that
        would otherwise break out of the double-quoted `style="..."`
        attribute. Returns `Markup` so Jinja's autoescape treats the
        (already-escaped) result as safe instead of double-escaping it."""
        parts = []
        for i in range(0, len(pairs) - 1, 2):
            key, value = pairs[i], pairs[i + 1]
            v = _style_value_text(str(key), value)
            if _has_unsafe_style_value(v):
                continue
            parts.append(f"{_html_escape(key)}:{_html_escape(v)}")
        return Markup(";".join(parts))

    def is_element(self, v: Any) -> bool:
        """`isValidElement(x)` -- the framework "is this a renderable
        element (not plain text)?" predicate `Slot`'s `asChild` pattern
        uses (#2266, #3012). Mirrors JS's `'tag' in x && 'props' in x`:
        true only for a dict carrying both keys (case-insensitively,
        matching the case-tolerant lookups elsewhere in this runtime and
        the Perl / Go / Ruby ports' own `is_element`/`IsValidElement`). A
        passed-through JSX child is represented as pre-rendered markup (a
        plain str) on this SSR model, so a non-empty STRING child is NOT
        a valid element -- routing `isValidElement` through bare
        truthiness here would wrongly take the element-merge branch."""
        if not isinstance(v, dict):
            return False
        has_tag = False
        has_props = False
        for k in v.keys():
            key = str(k).lower()
            if key == "tag":
                has_tag = True
            if key == "props":
                has_props = True
        return has_tag and has_props

    def lc(self, s: Any) -> str:
        return js_string(s).lower()

    def uc(self, s: Any) -> str:
        return js_string(s).upper()

    def join(self, recv: Any, sep: Any = _OMITTED) -> str:
        # An omitted or `undefined` separator is `,`; any other one is
        # ToString'd, so `null` joins with `"null"`. A nil element joins as
        # `""`.
        if not isinstance(recv, list):
            return ""
        sep_s = "," if _is_omitted(sep) else _evaluator._to_string(sep)
        return sep_s.join(js_string(x) for x in recv)

    def get(self, recv: Any, key: Any) -> Any:
        return _evaluator._read_index(recv, key)

    def length(self, recv: Any) -> Any:
        if isinstance(recv, list):
            return len(recv)
        # An object's `.length` is its own `length` property
        # (`{ length: 3 }`), `undefined` when it has none (#3449).
        if isinstance(recv, dict):
            return recv["length"] if "length" in recv else undefined()
        # JS `String.prototype.length` counts UTF-16 CODE UNITS, not
        # Python's codepoint-counting `len(str)` (#2255). A codepoint
        # outside the Basic Multilingual Plane (astral, U+10000-U+10FFFF —
        # e.g. '👍') is a surrogate PAIR in UTF-16, so it counts as 2, not
        # 1; '日本語' is 3 either way (BMP-only).
        return sum(2 if ord(c) > 0xFFFF else 1 for c in js_string(recv))

    def index_of(self, recv: Any, elem: Any) -> int:
        # A string receiver is `String.prototype.indexOf`, counted in
        # UTF-16 code units like JS (#3613).
        if isinstance(recv, str):
            return _utf16_index_of(recv, _evaluator._to_string(elem), reverse=False)
        return _array_index_of(recv, elem, reverse=False)

    def last_index_of(self, recv: Any, elem: Any) -> int:
        if isinstance(recv, str):
            return _utf16_index_of(recv, _evaluator._to_string(elem), reverse=True)
        return _array_index_of(recv, elem, reverse=True)

    def at(self, recv: Any, i: Any = _OMITTED) -> Any:
        # A string receiver is `String.prototype.at`, indexed in UTF-16
        # code units (#3613). Half of a surrogate pair comes back as
        # U+FFFD, not the lone surrogate JS returns: a Python str could
        # hold one, but two halves concatenated stay two code points (they
        # never rejoin into the astral character) and fail UTF-8 output
        # encoding, so the helper keeps its result valid text instead
        # (limitation `string-at-lone-surrogate`).
        # The index is ToIntegerOrInfinity'd, so an omitted, `undefined` or
        # `null` one reads element 0; a miss is `undefined`.
        if isinstance(recv, str):
            units = _utf16_units(recv)
            idx = _relative_index(i, len(units))
            if idx is None:
                return undefined()
            u = units[idx]
            return "\ufffd" if 0xD800 <= u <= 0xDFFF else chr(u)
        if not isinstance(recv, list):
            return undefined()
        idx = _relative_index(i, len(recv))
        return undefined() if idx is None else recv[idx]

    def concat(self, a: Any, b: Any) -> list:
        out: list = []
        if isinstance(a, list):
            out.extend(a)
        if isinstance(b, list):
            out.extend(b)
        return out

    def slice(self, recv: Any, start: Any = _OMITTED, end: Any = _OMITTED) -> Any:
        # `Array.prototype.slice(start, end?)` AND `String.prototype.slice`
        # (the `string-slice` divergence, #2182) -- the adapter emits the
        # same `bf.slice(recv, start, end)` call for both receiver shapes
        # (it can't disambiguate string vs. array at compile time), so
        # this dispatches on the Python type, mirroring `includes` above.
        # `str` and `list` share slicing semantics (`recv[s:e]`) and
        # `len()`, so one clamp computation serves both; `str` indexing
        # is by Unicode code point already, matching JS except for
        # astral-plane input (the same divergence boundary every other
        # adapter's pad/trim helpers already accept).
        # Both bounds are ToIntegerOrInfinity'd (`null` is 0); an omitted or
        # `undefined` end is the length.
        if not isinstance(recv, (list, str)):
            return []
        length = len(recv)
        s = _clamp_relative(_to_integer_or_infinity(start), length)
        e = length if _is_omitted(end) else _clamp_relative(_to_integer_or_infinity(end), length)
        if s >= e:
            return recv[0:0]
        return recv[s:e] if isinstance(recv, str) else list(recv[s:e])

    def reverse(self, recv: Any) -> list:
        if not isinstance(recv, list):
            return []
        return list(reversed(recv))

    def flat(self, recv: Any, depth: int = 1) -> list:
        if not isinstance(recv, list):
            return []
        out: list = []
        for el in recv:
            if depth != 0 and isinstance(el, list):
                nxt = depth - 1 if depth > 0 else depth
                out.extend(self.flat(el, nxt))
            else:
                out.append(el)
        return out

    def flat_dynamic(self, recv: Any, depth: Any) -> list:
        """`.flat(depth)` where `depth` is itself an arbitrary expression
        (#2094), e.g. a prop -- as opposed to `flat`'s compile-time-literal
        `depth` (whose `-1` is a SENTINEL baked into the template source
        meaning "the source literally said `Infinity`"). A dynamic `depth`
        value that happens to evaluate to `-1` at render time means the
        OPPOSITE in real JS (`[1,[2]].flat(-1)` never recurses -- same as
        `.flat(0)`), so this is deliberately a separate entry point rather
        than a smarter overload of `flat`: coerce `depth` via JS
        `ToIntegerOrInfinity` (truncate toward zero; negative -> 0; NaN /
        non-numeric -> 0; +Infinity or a huge finite value -> flatten fully,
        represented as `flat`'s `-1` sentinel) and delegate to `flat` with
        the now-unambiguous coerced int. Mirrors Go's
        `FlatDynamicDepth`/`coerceFlatDepth`."""
        return self.flat(recv, _coerce_flat_depth(depth))

    def flat_map(self, recv: Any, key_kind: str, key: str) -> list:
        if not isinstance(recv, list):
            return []
        projected = []
        for el in recv:
            if key_kind == "field":
                projected.append(_evaluator._read_property(el, key))
            else:
                projected.append(el)
        return self.flat(projected, 1)

    def flat_map_tuple(self, recv: Any, *specs: tuple) -> list:
        if not isinstance(recv, list):
            return []
        out: list = []
        for el in recv:
            for kind, key in specs:
                if kind == "field":
                    out.append(_evaluator._read_property(el, key))
                else:
                    out.append(el)
        return out

    def trim(self, recv: Any) -> str:
        if is_nullish(recv) or isinstance(recv, (list, dict)):
            return ""
        return js_string(recv).strip()

    def trim_start(self, recv: Any) -> str:
        """`String.prototype.trimStart()` -- the one-sided sibling of `trim`
        above (#2183 follow-up)."""
        if is_nullish(recv) or isinstance(recv, (list, dict)):
            return ""
        return js_string(recv).lstrip()

    def trim_end(self, recv: Any) -> str:
        """`String.prototype.trimEnd()` -- the one-sided sibling of `trim`
        above (#2183 follow-up)."""
        if is_nullish(recv) or isinstance(recv, (list, dict)):
            return ""
        return js_string(recv).rstrip()

    def to_fixed(self, value: Any, digits: Any = _OMITTED) -> str:
        n = self.number(value)
        if _is_nan(n):
            return "NaN"
        if _is_inf(n):
            return "-Infinity" if n < 0 else "Infinity"
        # An omitted or `undefined` digit count is 0, as ToIntegerOrInfinity
        # makes `null` too.
        digits = max(_to_integer_or_infinity(digits), 0)
        # JS rounds the exact binary value, so scaling by 10**digits first is
        # wrong. Formatting does round it exactly, but sends a midpoint to the
        # even digit: `a * 2**(digits + 1)` is an odd integer exactly then, and
        # one more decimal spells it, ending in the 5 to drop.
        a = abs(float(n))
        out = f"{a:.{digits}f}"
        if a * 2.0 ** (digits + 1) % 2 == 1:
            cut = f"{a:.{digits + 1}f}"[:-1].rstrip(".")
            if int(cut[-1]) % 2 == 0:
                out = cut[:-1] + str(int(cut[-1]) + 1)
        return f"-{out}" if n < 0 else out

    def split(self, recv: Any, sep: Any = _OMITTED, limit: Any = _OMITTED) -> list:
        # An omitted or `undefined` separator yields `[s]`; any other one is
        # ToString'd (`null` splits on `"null"`). An omitted or `undefined`
        # limit is unbounded; any other one is ToUint32'd (`null` is 0).
        s = _scalar_or_empty(recv)
        if _is_omitted(sep):
            parts = [s]
        else:
            sep_s = _evaluator._to_string(sep)
            if sep_s == "":
                parts = list(s)
            elif s == "":
                parts = [""]
            else:
                parts = s.split(sep_s)
        if not _is_omitted(limit):
            parts = parts[: _to_uint32(limit)]
        return parts

    def starts_with(self, recv: Any, prefix: Any, position: Any = _OMITTED) -> bool:
        s = _scalar_or_empty(recv)
        p = _evaluator._to_string(prefix)
        if not _is_omitted(position):
            # `position` counts UTF-16 code units, like JS (#3613).
            units = _utf16_units(s)
            n = max(0, min(_to_integer_or_infinity(position), len(units)))
            return _utf16_has_at(units, _utf16_units(p), n)
        return s.startswith(p)

    def ends_with(self, recv: Any, suffix: Any, end_position: Any = _OMITTED) -> bool:
        # An omitted or `undefined` endPosition is the length; `null` is 0.
        s = _scalar_or_empty(recv)
        x = _evaluator._to_string(suffix)
        if not _is_omitted(end_position):
            # `endPosition` counts UTF-16 code units, like JS (#3613).
            units = _utf16_units(s)
            e = max(0, min(_to_integer_or_infinity(end_position), len(units)))
            needle = _utf16_units(x)
            return _utf16_has_at(units, needle, e - len(needle))
        if x == "":
            return True
        if len(s) < len(x):
            return False
        return s[-len(x) :] == x

    def replace(self, recv: Any, pattern: Any, replacement: Any) -> str:
        """`String.prototype.replace(pattern, replacement)`, string-pattern
        form only -- the first occurrence. The pattern is literal; the
        replacement expands the `$` patterns JS does."""
        s = _scalar_or_empty(recv)
        o = _evaluator._to_string(pattern)
        n = _evaluator._to_string(replacement)
        i = s.find(o)
        if i < 0:
            return s
        end = i + len(o)
        return s[:i] + _expand_replacement(s, i, end, n) + s[end:]

    def replace_all(self, recv: Any, pattern: Any, replacement: Any) -> str:
        """`String.prototype.replaceAll(pattern, replacement)`, string-pattern
        form only (#2182) -- every occurrence, the all-occurrences sibling of
        `replace` above. An empty pattern matches at every boundary."""
        s = _scalar_or_empty(recv)
        o = _evaluator._to_string(pattern)
        n = _evaluator._to_string(replacement)
        out: list[str] = []
        copied = start = 0
        while start <= len(s):
            i = s.find(o, start)
            if i < 0:
                break
            end = i + len(o)
            out.append(s[copied:i])
            out.append(_expand_replacement(s, i, end, n))
            copied = end
            start = end if o else end + 1
        out.append(s[copied:])
        return "".join(out)

    def query(self, base: Any, *triples: Any) -> str:
        """`queryHref(base, {...})` (#2042) -- build `"$base?k=v&..."` from a
        flat list of (guard, key, value) triples. A pair is included iff its
        guard is JS-truthy AND its value is a non-empty string. A value may
        also be a list, appending one pair per non-empty member. Repeating a
        key overwrites the value at its first position."""
        b = _scalar_or_empty(base)
        pairs: list[tuple[str, str]] = []
        pos: dict[str, int] = {}
        items = list(triples)
        i = 0
        while i + 2 < len(items):
            guard, key, val = items[i], items[i + 1], items[i + 2]
            i += 3
            if not self.truthy(guard):
                continue
            key_s = _scalar_or_empty(key)
            if isinstance(val, list):
                for m in val:
                    s = _scalar_or_empty(m)
                    if s == "":
                        continue
                    pairs.append((key_s, s))
                continue
            val_s = _scalar_or_empty(val)
            if val_s == "":
                continue
            if key_s in pos:
                pairs[pos[key_s]] = (key_s, val_s)
            else:
                pos[key_s] = len(pairs)
                pairs.append((key_s, val_s))
        if not pairs:
            return b
        return b + "?" + "&".join(f"{_form_escape(k)}={_form_escape(v)}" for k, v in pairs)

    def repeat(self, recv: Any, count: Any = _OMITTED) -> str:
        s = _scalar_or_empty(recv)
        n = _to_integer_or_infinity(count)
        return s * n if n > 0 else ""

    def pad_start(self, recv: Any, target: Any = _OMITTED, pad: Any = _OMITTED) -> str:
        return _pad(_scalar_or_empty(recv), target, pad, at_start=True)

    def pad_end(self, recv: Any, target: Any = _OMITTED, pad: Any = _OMITTED) -> str:
        return _pad(_scalar_or_empty(recv), target, pad, at_start=False)

    # -----------------------------------------------------------------
    # Array.prototype.sort(cmp) / toSorted(cmp) -- structured comparator
    # dispatch (#1448 Tier B). `opts['keys']` is a priority-ordered list of
    # per-key dicts: key_kind ('self'|'field'), key, compare_type
    # ('numeric'|'string'|'auto'), direction ('asc'|'desc').
    # -----------------------------------------------------------------

    def sort(self, recv: Any, opts: Optional[dict] = None) -> list:
        if not isinstance(recv, list):
            return []
        opts = opts or {}
        spec = [
            {
                "key_kind": k.get("key_kind", "self"),
                "key": k.get("key", ""),
                "compare_type": k.get("compare_type", "numeric"),
                "direction": k.get("direction", "asc"),
            }
            for k in (opts.get("keys") or [])
        ]
        # JS moves every `undefined` element to the end without handing it
        # to the comparator.
        tail = [item for item in recv if is_undefined(item)]
        if not spec:
            return list(recv)

        keyed = []
        for item in recv:
            if is_undefined(item):
                continue
            ks = []
            for s in spec:
                if s["key_kind"] == "field" and isinstance(item, dict):
                    ks.append(_evaluator._read_property(item, s["key"]))
                else:
                    ks.append(item)
            keyed.append((ks, item))

        def cmp(a: tuple, b: tuple) -> int:
            for i, s in enumerate(spec):
                c = _compare_sort_key(a[0][i], b[0][i], s["compare_type"])
                if c == 0:
                    continue
                return -c if s["direction"] == "desc" else c
            return 0

        ordered = sorted(keyed, key=functools.cmp_to_key(cmp))
        return [item for _, item in ordered] + tail

    def reduce(self, recv: Any, opts: Optional[dict] = None) -> Any:
        """Fold via the arithmetic-fold catalogue (#1448 Tier C). Mirrors
        `Array.prototype.reduce` / `.reduceRight` for the shapes `(acc, x) =>
        acc <op> x` / `(acc, x) => acc <op> x.field`."""
        opts = opts or {}
        op = opts.get("op", "+")
        key_kind = opts.get("key_kind", "self")
        key = opts.get("key", "")
        rtype = opts.get("type", "numeric")
        direction = opts.get("direction", "left")

        items = list(recv) if isinstance(recv, list) else []
        if direction == "right":
            items = list(reversed(items))

        def project(item: Any) -> Any:
            return item.get(key) if key_kind == "field" and isinstance(item, dict) else item

        if rtype == "string":
            acc = opts.get("init")
            acc = "" if acc is None else acc
            for item in items:
                acc += self.string(project(item))
            return acc

        acc = opts.get("init")
        acc = 0 if acc is None else acc
        for item in items:
            val = project(item)
            n = _numeric_value(val) if val is not None and _is_numeric_like(val) else 0
            acc = acc * n if op == "*" else acc + n
        return acc

    # -----------------------------------------------------------------
    # JSX intrinsic-element spread (#1407)
    # -----------------------------------------------------------------

    def spread_attrs(self, bag: Any) -> Any:
        if not isinstance(bag, dict):
            return ""
        parts = []
        for key in sorted(bag.keys()):
            # Event handlers: skip when key starts `on` and the third
            # character is its own uppercase form.
            if len(key) > 2 and key[:2] == "on":
                c = key[2]
                if c.upper() == c:
                    continue
            if key == "children":
                continue
            # Caller keys must form one attribute name. Reject JS whitespace and
            # delimiters that could end the attribute or start another.
            name = _to_attr_name(key)
            if not re.fullmatch(r'[^\x09-\x0D\x20\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF"\'<>/=]+', name):
                continue
            val = bag.get(key)
            if is_nullish(val):
                continue
            if isinstance(val, bool):
                if val:
                    parts.append(name)
                continue
            if key == "style":
                css = _style_to_css(val)
                if not css:
                    continue
                parts.append(f'style="{_html_escape(css)}"')
                continue
            parts.append(f'{name}="{_html_escape(val)}"')
        if not parts:
            return ""
        return self.backend.mark_raw(" ".join(parts))

    # -----------------------------------------------------------------
    # Loop-destructure object-rest residual object (#2087 Phase B)
    # -----------------------------------------------------------------

    def omit(self, recv: Any, keys: Any) -> dict:
        """Shallow copy of `recv` with `keys` removed -- the TRUE residual
        dict for an object-rest `.map()` callback binding
        (`{ id, title, ...rest }` -> `{% set rest = bf.omit(item, ['id',
        'title']) %}`), so `rest.flag` member reads and
        `bf.spread_attrs(rest)` (forwarding `{...rest}` onto an element)
        both see exactly the sibling keys NOT already destructured -- never
        the whole item. Mirrors `spread_attrs`'s defensive non-dict
        handling: a non-dict `recv` yields `{}` rather than raising.
        """
        if not isinstance(recv, dict):
            return {}
        exclude = set(keys) if keys else set()
        return {k: v for k, v in recv.items() if k not in exclude}

    # -----------------------------------------------------------------
    # Evaluator-driven sort / reduce / higher-order predicates (#2018):
    # the comparator / reducer / predicate body rides as a
    # serialized-ParsedExpr JSON string and is evaluated per element,
    # delegating to the shared `evaluator` module.
    # -----------------------------------------------------------------

    def sort_eval(
        self, recv: Any, cmp_json: str, param_a: str, param_b: str, base_env: Optional[dict] = None
    ) -> list:
        return _evaluator.sort_by_json(recv, cmp_json, param_a, param_b, base_env or {})

    def reduce_eval(
        self,
        recv: Any,
        body_json: str,
        acc_name: str,
        item_name: str,
        init: Any,
        direction: str = "left",
        base_env: Optional[dict] = None,
    ) -> Any:
        return _evaluator.fold_json(recv, body_json, acc_name, item_name, init, direction, base_env or {})

    def filter_eval(self, recv: Any, pred_json: str, param: str, base_env: Optional[dict] = None) -> list:
        return _evaluator.filter_json(recv, pred_json, param, base_env or {})

    def every_eval(self, recv: Any, pred_json: str, param: str, base_env: Optional[dict] = None) -> bool:
        return _evaluator.every_json(recv, pred_json, param, base_env or {})

    def some_eval(self, recv: Any, pred_json: str, param: str, base_env: Optional[dict] = None) -> bool:
        return _evaluator.some_json(recv, pred_json, param, base_env or {})

    def find_eval(
        self, recv: Any, pred_json: str, param: str, forward: bool = True, base_env: Optional[dict] = None
    ) -> Any:
        return _evaluator.find_json(recv, pred_json, param, forward, base_env or {})

    def find_index_eval(
        self, recv: Any, pred_json: str, param: str, forward: bool = True, base_env: Optional[dict] = None
    ) -> int:
        return _evaluator.find_index_json(recv, pred_json, param, forward, base_env or {})

    def flat_map_eval(self, recv: Any, proj_json: str, param: str, base_env: Optional[dict] = None) -> list:
        return _evaluator.flat_map_json(recv, proj_json, param, base_env or {})

    def map_eval(self, recv: Any, proj_json: str, param: str, base_env: Optional[dict] = None) -> list:
        return _evaluator.map_json(recv, proj_json, param, base_env or {})


_MAX_SAFE_INDEX = 2**53


def _to_integer_or_infinity(value: Any) -> int:
    """JS `ToIntegerOrInfinity` for a string position or index (#3613):
    NaN -> 0, truncation toward zero, and +/-Infinity clamped to +/-2**53
    so the caller's range check treats it as out of range instead of
    `int()` raising. An omitted argument is `undefined`, NaN, so 0."""
    if _is_omitted(value):
        return 0
    n = _evaluator._to_number(value)
    if math.isnan(n):
        return 0
    if n >= _MAX_SAFE_INDEX:
        return _MAX_SAFE_INDEX
    if n <= -_MAX_SAFE_INDEX:
        return -_MAX_SAFE_INDEX
    return int(n)


def _relative_index(value: Any, length: int) -> Optional[int]:
    """`Array.prototype.at`'s index: ToIntegerOrInfinity, counted from the
    end when negative; None when it falls outside `[0, length)`."""
    idx = _to_integer_or_infinity(value)
    if idx < 0:
        idx += length
    return idx if 0 <= idx < length else None


def _clamp_relative(idx: int, length: int) -> int:
    """A `slice` bound: counted from the end when negative, clamped to
    `[0, length]`."""
    if idx < 0:
        idx += length
    return max(0, min(idx, length))


def _to_uint32(value: Any) -> int:
    """JS `ToUint32` (`split`'s limit): NaN and the infinities are 0."""
    n = _evaluator._to_number(value)
    if math.isnan(n) or math.isinf(n):
        return 0
    return int(math.trunc(n)) % 2**32


def _utf16_units(s: str) -> list:
    """`s` as JS sees it: a list of UTF-16 code units. JS string positions
    (`indexOf`, `at`, `startsWith`'s position, ...) count these, so an
    astral character such as '😀' is two units (#3613)."""
    units: list = []
    for c in s:
        o = ord(c)
        if o > 0xFFFF:
            o -= 0x10000
            units.append(0xD800 + (o >> 10))
            units.append(0xDC00 + (o & 0x3FF))
        else:
            units.append(o)
    return units


def _utf16_has_at(hay: list, needle: list, at: int) -> bool:
    """Whether `needle` occurs in `hay` at unit offset `at`."""
    if at < 0 or at + len(needle) > len(hay):
        return False
    return hay[at : at + len(needle)] == needle


def _utf16_index_of(s: str, search: str, reverse: bool) -> int:
    """`String.prototype.indexOf` / `.lastIndexOf` over UTF-16 code units."""
    hay = _utf16_units(s)
    needle = _utf16_units(search)
    last = len(hay) - len(needle)
    idxs = range(last, -1, -1) if reverse else range(0, last + 1)
    for i in idxs:
        if _utf16_has_at(hay, needle, i):
            return i
    return -1


def _array_index_of(recv: Any, elem: Any, reverse: bool) -> int:
    if not isinstance(recv, list):
        return -1
    idxs = range(len(recv) - 1, -1, -1) if reverse else range(len(recv))
    for i in idxs:
        item = recv[i]
        # Strict equality tells the nils apart: `null` matches only `null`,
        # `undefined` only `undefined`.
        if is_nullish(item) or is_nullish(elem):
            if (item is None and elem is None) or (is_undefined(item) and is_undefined(elem)):
                return i
            continue
        if item == elem:
            return i
    return -1


def _pad(s: str, target: Any, pad: Any, at_start: bool) -> str:
    # An omitted or `undefined` pad string is a space; any other one is
    # ToString'd (`null` pads with `"null"`).
    p = " " if _is_omitted(pad) else _evaluator._to_string(pad)
    if p == "":
        return s
    length = len(s)
    t = _to_integer_or_infinity(target)
    if length >= t:
        return s
    need = t - length
    reps = need // len(p) + 1
    fill = (p * reps)[:need]
    return fill + s if at_start else s + fill
