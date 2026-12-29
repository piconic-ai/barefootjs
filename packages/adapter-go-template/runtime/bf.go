// Package bf provides runtime helper functions for BarefootJS Go templates.
// These functions mirror JavaScript behavior for consistent SSR output.
package bf

import (
	"bytes"
	"encoding"
	"encoding/json"
	"fmt"
	"html/template"
	"math"
	"net/url"
	"os"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

// FuncMap returns a template.FuncMap with all BarefootJS helper functions.
// Usage:
//
//	tmpl := template.New("").Funcs(bf.FuncMap())
func FuncMap() template.FuncMap {
	return template.FuncMap{
		// Nullish coalescing (#2248): JS `??` semantics — fall back only on
		// nil, keeping present-but-falsy values (`""`, `0`, `false`) that
		// Go's truthiness-based `or` would replace.
		"bf_nullish": Nullish,

		// JS `undefined` and `null` as two values (spec/js-undefined-value.md,
		// U8): the constant, and the `x === undefined` / `x === null` /
		// `x == null` tests. html/template's own `eq x nil` reads both as
		// nil.
		"bf_undefined":    func() any { return Undefined },
		"bf_is_undefined": IsUndefined,
		"bf_is_null":      IsNull,
		"bf_is_nullish":   IsNullish,
		// The JS value of a struct field the template reads: an optional
		// field of a generated struct is a bf.Opt, read as Undefined, nil or
		// its value; any other value is itself.
		"bf_js":   JSValue,
		"bf_iter": Iter,
		// The rows of `Object.entries/keys/values(o)`, in JS key order.
		"bf_js_order": jsOrder,
		// The same over a generated struct that writes the authored keys.
		"bf_struct_order": structOrder,
		// `o?.k`: Undefined over a nullish receiver, `o[k]` otherwise.
		"bf_get_opt": GetOpt,
		// Whether a map holds key: the caller-passed check of a `{...props}`
		// spread's key (`BfCallerProps`, JS `'k' in props`).
		"bf_has": Has,

		// Arithmetic
		"bf_add":        Add,
		"bf_concat_str": ConcatStr,
		"bf_sub":        Sub,
		"bf_mul":        Mul,
		"bf_div":        Div,
		"bf_mod":        Mod,
		"bf_neg":        Neg,
		"bf_min":        Min,
		"bf_max":        Max,

		// JS comparison operators (#3330): html/template's `eq`/`lt`/… refuse
		// a float64 against an int ("incompatible types for comparison").
		"bf_eq": Eq,
		"bf_ne": Ne,
		"bf_lt": Lt,
		"bf_le": Le,
		"bf_gt": Gt,
		"bf_ge": Ge,

		// JS primitive helpers (spec/js-primitive-semantics.md, #3824):
		// ToNumber, ToString and binary `+`, each over the evaluator's
		// primitive of the same operation.
		"bf_to_number": ToNumber,
		"bf_to_string": ToString,
		"bf_plus":      Plus,

		// ToString of one of the values of an event handler (#4008).
		"bf_handler_value": handlerValue,

		// String
		"bf_lower":       Lower,
		"bf_upper":       Upper,
		"bf_trim":        Trim,
		"bf_trim_start":  TrimStart,
		"bf_trim_end":    TrimEnd,
		"bf_contains":    Contains,
		"bf_join":        Join,
		"bf_split":       Split,
		"bf_starts_with": StartsWith,
		"bf_ends_with":   EndsWith,
		"bf_replace":     Replace,
		"bf_replace_all": ReplaceAll,
		"bf_repeat":      Repeat,
		"bf_pad_start":   PadStart,
		"bf_pad_end":     PadEnd,
		"bf_string":      String,
		"bf_text":        Text,
		"bf_display":     Display,
		"bf_child_text":  ChildText,
		"bf_raw_html":    RawHTML,
		"bf_ternary":     Ternary,
		"bf_truthy":      Truthy,
		"bf_keep_truthy": KeepTruthy,
		"bf_keep_nonnil": KeepNonNil,
		"bf_keep_falsy":  KeepFalsy,

		// URL query builder (#1897 PostList href helpers): conditional
		// (include, key, value) triples → "base?k=v&…", mirroring a
		// URLSearchParams builder with guarded `.set()` calls.
		"bf_query": Query,

		// Date method lowering (#2274, spec entry "date"): the lowering
		// target for a zero-arg call on a Date-typed prop.
		"bf_date": Date,

		// formatDate(date, pattern, tz) lowering (#2324, spec entry
		// "format_date"): the total, locale-free date-pattern formatter —
		// see FormatDate's docstring for the full contract.
		"bf_format_date": FormatDate,

		// JSON / numeric primitives — JS-compat callees registered on
		// the Go adapter's `templatePrimitives` map (#1188).
		"bf_json":     JSON,
		"bf_number":   Number,
		"bf_floor":    Floor,
		"bf_ceil":     Ceil,
		"bf_round":    Round,
		"bf_abs":      Abs,
		"bf_to_fixed": ToFixed,

		// Array/Slice
		"bf_len":            Len,
		"bf_length":         LengthOf,
		"bf_is_element":     IsValidElement,
		"bf_style_object":   StyleObjectToCSS,
		"bf_at":             At,
		"bf_includes":       Includes,
		"bf_index_of":       IndexOf,
		"bf_last_index_of":  LastIndexOf,
		"bf_concat":         Concat,
		"bf_slice":          Slice,
		"bf_reverse":        Reverse,
		"bf_flat":           Flat,
		"bf_flat_dynamic":   FlatDynamicDepth,
		"bf_flat_map":       FlatMap,
		"bf_flat_map_tuple": FlatMapTuple,
		"bf_first":          First,
		"bf_last":           Last,
		"bf_arr":            Arr,
		// `bf_map` reuses `Env` (eval.go) — both build a `map[string]any`
		// from an alternating key/value variadic list. `Env` was written
		// for the evaluator's free-var capture map; a JS object-literal
		// lowered to a template action (the `objectLiteral` emitter,
		// #2696 Step 1) needs the exact same construction, so it's
		// registered under a second name rather than duplicated.
		"bf_map": Env,
		// `bf_merge` (eval.go) is `bf_map`'s sibling for a POPULATED
		// object-literal SPREAD (#2696 Step 2, `{ ...t, editing: false }`):
		// a variadic, null-safe shallow merge (a non-map argument is
		// skipped, matching JS's null/undefined-spread no-op), later
		// arguments winning — the `objectLiteral` emitter folds each
		// maximal run of plain properties (a `bf_map` call) and each spread
		// (its own value) through this, in source order.
		"bf_merge":         mergeObjectLiteral,
		"bf_filter_truthy": FilterTruthy,

		// Higher-order Array Methods
		"bf_every":           Every,
		"bf_some":            SomeField,
		"bf_filter":          Filter,
		"bf_find":            Find,
		"bf_find_index":      FindIndex,
		"bf_find_last":       FindLast,
		"bf_find_last_index": FindLastIndex,
		"bf_sort":            Sort,
		"bf_reduce":          Reduce,

		// Evaluator-driven higher-order folds (#2018): the comparator / reducer
		// body travels as a serialized ParsedExpr (JSON) evaluated per element,
		// generalizing bf_sort / bf_reduce beyond their fixed catalogues. The
		// adapter falls back to bf_sort for a comparator the evaluator can't
		// model (e.g. localeCompare). `bf_env` builds the captured-free-var
		// environment passed as the trailing base_env argument.
		"bf_sort_eval":   SortEval,
		"bf_reduce_eval": FoldEval,
		"bf_env":         Env,

		// Evaluator-driven higher-order predicates (#2018, P2): the predicate
		// body travels as a serialized ParsedExpr (JSON) evaluated per element,
		// generalizing bf_filter / bf_find / bf_find_index / bf_every / bf_some
		// beyond their field-equality / truthiness catalogues. `bf_find_eval` /
		// `bf_find_index_eval` take a `forward` bool (false → findLast variants).
		"bf_filter_eval":     FilterEval,
		"bf_every_eval":      EveryEval,
		"bf_some_eval":       SomeEval,
		"bf_find_eval":       FindEval,
		"bf_find_index_eval": FindIndexEval,
		// `.flatMap(proj)`: project each element through the serialized
		// projection body, then flatten one level.
		"bf_flat_map_eval": FlatMapEval,
		// Value-producing `.map(cb)` (#2073): project each element, one
		// result per element (no flatten).
		"bf_map_eval": MapEval,

		// Comment marker (for hydration)
		"bfComment":          Comment,
		"bfEscapeCommentKey": EscapeCommentKey,
		"bfTextStart":        TextStart,
		"bfTextEnd":          TextEnd,

		// Script collection
		"bfScripts": BfScripts,

		// Scope attribute value (#1249: bare scope id, no `~` prefix)
		"bfScopeAttr": ScopeAttr,

		// Slot-identity markers (#1249): bf-h, bf-m, bf-r
		"bfHydrationAttrs": HydrationAttrs,

		// Child component marker (kept for backward compatibility)
		"bfIsChild": IsChild,

		// Props attribute for hydration
		"bfPropsAttr": BfPropsAttr,

		// Portal HTML rendering (parses and executes template string)
		"bfPortalHTML": PortalHTML,

		// Data for a loop-row `ref`-callback portal element's companion
		// define (#3420), executed through bf_tmpl.
		"bf_portal_scope": PortalScope,

		// JSX children passed to an imported child component (#1896):
		// the parent renders the children fragment via a companion
		// define (executed through bf_tmpl from TemplateFuncMap) and
		// injects the result into the child's Children field.
		"bf_with_children": WithChildren,

		// Per-row props for a child component nested inside a composite
		// loop row (#2445): the parent's once-per-slot instance is shared
		// across rows, so a prop that depends on the row is reapplied as a
		// copy inside {{range}}, the props-argument sibling of
		// bf_with_children.
		"bf_with_props": WithProps,

		// A fresh ScopeID on a copy of a once-built child instance, for a
		// loop row whose row component is rendered from its slot instance.
		"bf_row_scope": RowScope,
		"bf_row":       RowPathOf,

		// Per-row/per-slot override of ONE entry in a child's rest-bag field
		// (#2805) — the dynamic-delivery route for a jsx-children prop that
		// only reaches the child through its `{ ...rest }` binding, which
		// bf_with_props cannot target (no named struct field exists for it).
		"bf_with_bag": WithBagEntry,

		// Per-row props for a child whose CONSTRUCTOR derives a field from
		// the overridden prop (#2448). bf_with_props patches fields on the
		// shared instance and cannot re-run New<Child>Props, so a memo body
		// or a signal initial value computed there would stay at the shared
		// instance's one-shot value on every row. This entry looks up the
		// component's generated rebuilder and re-runs the real constructor
		// instead. See reprops.go for why the lookup is deferred to execute
		// time rather than merged into this map.
		"bf_reprops": Reprops,

		// Server components (#4100, server.go): a root that writes no bf-r
		// and no props, and the call that makes a "use client" child a root.
		"bfServerHostAttrs":    ServerHostAttrs,
		"bfServerScopeComment": ServerScopeComment,
		"bf_from_server":       FromServer,

		// Scope comment for fragment roots
		"bfScopeComment":    ScopeComment,
		"bfScopeCommentEnd": ScopeCommentEnd,

		// JSX intrinsic-element spread lowering (#1407)
		"bf_spread_attrs": SpreadAttrs,

		// Whole-attribute emission that bypasses html/template's contextual
		// auto-escaper (#2743): see Attr's docstring.
		"bf_attr": Attr,

		// An attribute NAME emitted as an action, so html/template does not
		// classify the value by the name (#3309): see AttrName's docstring.
		"bf_attr_name": AttrName,

		// The literal text of a <style> / <script> holding a `{` the
		// template lexer would read as an action (#3967): see
		// RawTextLiteral's docstring.
		"bf_raw_text_literal": RawTextLiteral,
		// A dynamic dangerouslySetInnerHTML on a <style> / <script> (#4008):
		// see RawText's docstring.
		"bf_raw_text": RawText,

		// Reverse the loop-row field-access Go-casing before a whole-item
		// spread reaches `bf_spread_attrs` (#2490): a row's dot context is
		// necessarily keyed `ID`/`Title`/`DataKind` (the same casing that
		// makes `attrs.id` emit `{{.ID}}`), and `toAttrName`'s
		// camelCase→kebab conversion mangles an uppercase-led key
		// (`ID` → `-i-d`). See JSKeys' docstring for the recovery rule.
		"bf_js_keys": JSKeys,

		// Destructure object-rest spread-onto-element residual (#2087):
		// "every field except these" for a struct/map, keyed by json tag.
		"bf_omit": Omit,

		// Case-tolerant single-field read off a map or struct (#2087): a
		// `useContext` local whose `createContext` default is object-shaped
		// (e.g. `createContext<{ config: X }>({ config: {} })`) is typed
		// `map[string]interface{}`, and its keys are the SOURCE (JS-cased)
		// property names a `<Ctx.Provider value={{ … }}>` bakes
		// (`providerObjectValueToGoMap`, go-template-adapter.ts) — plain
		// `text/template` dot access does an exact-string `MapIndex`, so
		// `ctx.config.label` lowers to nested `bf_get` calls instead of
		// `.Ctx.Config.Label`. Reuses the same `getFieldValue` the
		// project/sort helpers already use for a dynamic field-name lookup;
		// safe on a nil map/interface (returns nil) so a missing Provider or
		// an absent key falls through to `??`'s fallback.
		"bf_get":       indexValue,
		"bf_get_exact": exactMapRead,
	}
}

// Query builds a URL from a base path plus a query string assembled from
// (include, key, value) triples, in order. A pair is considered only when its
// `include` flag is true — mirroring a JS URLSearchParams builder whose
// `.set(key, value)` calls are each guarded by an `if`. The compiler lowers a
// conditional `cond ? v : undefined` to the `include` bool and a plain `key: v`
// to a `true` include; the emptiness check is applied HERE (an included but
// empty value is dropped), matching the client `queryHref` and the Perl `query`
// helper. Keys and values use formEscape (application/x-www-form-urlencoded),
// so the rendered query is byte-for-byte identical to the browser's
// URLSearchParams. An empty query yields the bare base.
//
// A value may be a string slice ([]string or []any), which APPENDS one pair per
// non-empty member (URLSearchParams.append) — `{tag: [a, b]}` → `tag=a&tag=b`.
// A scalar value follows URLSearchParams.set() semantics: repeating a key
// overwrites the value at the key's first position rather than duplicating it
// (object literals have unique keys, so this is defensive). Trailing args that
// don't complete a triple are ignored.
//
// formEscape differs from url.QueryEscape only on `~` (kept by QueryEscape,
// `%7E` here) and `*` (`%2A` by QueryEscape, kept here).
func Query(base string, triples ...any) string {
	type kv struct{ key, val string }
	pairs := make([]kv, 0, len(triples)/3)
	pos := make(map[string]int)
	for i := 0; i+2 < len(triples); i += 3 {
		include, _ := triples[i].(bool)
		if !include {
			continue
		}
		k := String(triples[i+1])
		if members, ok := asStringSlice(triples[i+2]); ok {
			// Array value → append each non-empty member; appended pairs never
			// overwrite, so they don't participate in the set()-position map.
			for _, m := range members {
				if m == "" {
					continue
				}
				pairs = append(pairs, kv{k, m})
			}
			continue
		}
		v := String(triples[i+2])
		if v == "" {
			continue // omit an included-but-empty value (client / Perl parity)
		}
		if at, ok := pos[k]; ok {
			pairs[at].val = v // set(): overwrite the first occurrence's value
		} else {
			pos[k] = len(pairs)
			pairs = append(pairs, kv{k, v})
		}
	}
	var b strings.Builder
	for _, p := range pairs {
		if b.Len() == 0 {
			b.WriteByte('?')
		} else {
			b.WriteByte('&')
		}
		b.WriteString(formEscape(p.key))
		b.WriteByte('=')
		b.WriteString(formEscape(p.val))
	}
	return base + b.String()
}

// Attr emits one complete `name="value"` HTML attribute as a
// template.HTMLAttr, HTML-escaping value with template.HTMLEscapeString (the
// same escaper SpreadAttrs uses) and nothing else — no URL normalization, no
// scheme filter. (#2743) html/template infers a URL context from the
// attribute NAME for a `name="{{pipeline}}"` action (href/src/action/
// data-*/anything containing src|uri|url/…) and percent-encodes the whole
// value there, which the JS reference (Hono) never does — it only
// HTML-escapes. Returning HTMLAttr for the WHOLE attribute bypasses that
// contextual inference by design, the same technique SpreadAttrs /
// HydrationAttrs already use for attributes and StyleObjectToCSS uses for
// CSS. `name` is a compiler-emitted constant, never data; `value` goes
// through String (nil → "").
func Attr(name string, value any) template.HTMLAttr {
	return template.HTMLAttr(name + `="` + template.HTMLEscapeString(String(value)) + `"`)
}

// AttrName returns a compiler-emitted attribute name as a
// template.HTMLAttr, for use in attribute-name position:
// `{{bf_attr_name "data-on"}}="{{.Mode}}"`. html/template classifies a
// literal attribute name to pick the value's escaper, and strips a leading
// `data-` first, so `data-on…` is escaped as an `on…` event-handler: a
// string value renders as a quoted JS string literal (`&#34;x&#34;`), where
// the JS reference (Hono) renders plain text. A name supplied by an action
// is not classified — html/template's name filter passes an HTMLAttr through
// unchanged, and the value that follows is escaped as plain attribute text —
// so the value keeps its ordinary `"{{…}}"` form, whatever its shape. The
// compiler uses it ONLY for inert `data-…` names html/template would escape
// as non-plain — `data-on…` (script), `data-src` / `data-url` / `data-href`
// (URL), `data-style` (CSS), `data-srcset` — never for a real handler, URL
// or style attribute (`onclick`, `href`), whose value stays contextually
// escaped. `name` is a compiler-emitted constant, never data.
func AttrName(name string) template.HTMLAttr {
	return template.HTMLAttr(name)
}

// RawTextLiteral returns the compiler-emitted literal text of a <style> /
// <script> element typed for the context html/template reads at the start of
// the element body: template.CSS ("css") in a <style>, template.JS ("js") in a
// script html/template reads as JavaScript, template.HTML ("html") in a script
// whose literal type it reads as another kind of text. html/template passes
// each through unchanged there, where a `{{"{"}}` action guarding a brace in
// template text would be escaped as CSS (`ZgotmplZ`) or JS (a quoted string).
// The text is already encoded for the element (end tags rewritten), and is a
// compile-time constant, never data.
func RawTextLiteral(kind string, text string) (any, error) {
	switch kind {
	case "css":
		return template.CSS(text), nil
	case "js":
		return template.JS(text), nil
	case "html":
		return template.HTML(text), nil
	}
	return nil, fmt.Errorf("bf_raw_text_literal: unknown context %q", kind)
}

// RawText is the SSR half of a dynamic `dangerouslySetInnerHTML={{ __html:
// expr }}` on a <style> / <script> (#4008): RawHTML typed for the context
// html/template reads at the start of the element body, as RawTextLiteral
// does for literal text. A template.HTML there is escaped as CSS
// (`ZgotmplZ`) or as a JS string (a JSON-LD body printed quoted), so the
// value is typed template.CSS ("css") or template.JS ("js"), which
// html/template passes through unchanged. `kind` is a compiler-emitted
// constant; the value is the caller's, who owns its safety as for RawHTML
// (React's "dangerously" contract). A nil value renders "".
func RawText(kind string, v any) (any, error) {
	switch kind {
	case "css", "js", "html":
		return RawTextLiteral(kind, String(v))
	}
	return nil, fmt.Errorf("bf_raw_text: unknown context %q", kind)
}

// Date implements the `date` helper (spec/template-helpers.md, #2274) — the
// lowering target for a zero-arg call on a Date-typed prop
// (`createdAt.toISOString()`). recv accepts the runtime's own `time.Time` /
// `*time.Time` (however the host framework populated the prop) OR an
// ISO-8601 string (the wire form a JSON-sourced prop arrives as); either is
// normalized to UTC before dispatching op, matching the client `Date`'s own
// instant semantics regardless of which shape reaches this helper. A nil /
// unparsable receiver yields this runtime's zero value for the requested op
// (0 for every numeric accessor, "" for toISOString) rather than panicking
// mid-render — the same tolerance `String`/`Number` already extend to a nil
// prop. `getUTCMonth` subtracts 1: Go's `time.Month` is 1-based, JS's is not
// (spec entry "date" is explicit that JS wins here).
func Date(recv any, op string) any {
	t, ok := toTime(recv)
	if !ok {
		if op == "toISOString" {
			return ""
		}
		return 0
	}
	t = t.UTC()
	switch op {
	case "getUTCFullYear":
		return t.Year()
	case "getUTCMonth":
		return int(t.Month()) - 1
	case "getUTCDate":
		return t.Day()
	case "getUTCHours":
		return t.Hour()
	case "getUTCMinutes":
		return t.Minute()
	case "getUTCSeconds":
		return t.Second()
	case "getTime":
		return t.UnixMilli()
	case "toISOString":
		return t.Format("2006-01-02T15:04:05.000Z")
	default:
		return 0
	}
}

// tzOffsetRE matches a fixed UTC offset `±HH:MM` within ECMA-402's valid
// range — hours 00–23, minutes 00–59 (`'+09:00'`, `'-05:30'`) — one of the
// three `tz` shapes FormatDate accepts (mirrors OFFSET_RE in
// packages/client/src/format-date.ts). An out-of-range shape (`'+25:00'`)
// falls through to the tzdata lookup, fails it, and errors — matching the
// JS reference's RangeError (#2344).
var tzOffsetRE = regexp.MustCompile(`^([+-])([01][0-9]|2[0-3]):([0-5][0-9])$`)

// formatDateTokenRE is the longest-match pattern-token alternation (mirrors
// TOKEN_RE in packages/client/src/format-date.ts). Order matters: MMMM
// before MMM before MM before M (and dddd before ddd, DD before D) so the
// longer token wins at a position where a shorter one could also match —
// Go's regexp, like JS's, resolves alternation leftmost-first (not POSIX
// leftmost-longest), so listing the longer alternative first is what makes
// e.g. "MMMM" consume all four characters instead of "MM" + "MM".
var formatDateTokenRE = regexp.MustCompile(`YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D`)

// nameTable section offsets (#2334, mirrors MONTHS_WIDE / MONTHS_ABBR /
// WEEKDAYS_WIDE / WEEKDAYS_ABBR in packages/client/src/format-date.ts).
const (
	monthsWide   = 0
	monthsAbbr   = 12
	weekdaysWide = 24
	weekdaysAbbr = 31
)

// formatDateName reads a name-token table entry: index out of range, or a
// non-string element, both render "" — the same total, zero-value
// discipline as an unparseable date (mirrors the JS reference's
// `names[index] ?? ""` fallback, where every table element the vectors ever
// carry is a string).
func formatDateName(names []any, index int) string {
	if index < 0 || index >= len(names) {
		return ""
	}
	s, ok := names[index].(string)
	if !ok {
		return ""
	}
	return s
}

// FormatDate implements the `format_date` helper (#2324, #2334, spec entry
// "format_date") — the lowering target for
// `formatDate(date, pattern, tz, names)`
// (packages/client/src/format-date.ts, the JS-normative reference this must
// match byte-for-byte). Total and deterministic: no locale, no host
// timezone, no "now".
//
// recv: same receiver contract as the `date` helper above — the runtime's
// own `time.Time` / `*time.Time`, or an ISO-8601 string — normalized via
// `toTime`. A nil / unparseable receiver returns "" (never panics).
//
// tz (#2344): "UTC", a range-valid fixed offset `±HH:MM` (shifts by
// sign*(HH*60+MM) minutes), or a canonical IANA zone name ("Asia/Tokyo")
// resolved through tzdata via time.LoadLocation — the zone's UTC offset AT
// THE INSTANT being formatted (DST-aware, historical-transition-aware,
// seconds precision: pre-standard LMT offsets like Tokyo's +09:18:59
// count). ANY other value — an unknown zone, a malformed or out-of-range
// offset ("+9:00", "+25:00"), the empty string or "Local" (LoadLocation's
// implicit-environment aliases) — returns an ERROR, aborting template
// execution loudly: the JS reference throws a RangeError there, and a
// silently substituted timezone is the one failure mode this helper must
// not have (the pre-#2344 normalize-to-UTC total function is gone). The
// shifted instant's UTC calendar fields (not the original instant's) are
// what pattern tokens read — the shifted UTC clock face IS the local clock
// face in that zone, same reasoning as the JS reference.
//
// names (#2334): a flat name table in fixed layout — `[0..11]` wide month
// names, `[12..23]` abbreviated month names, `[24..30]` wide weekday names
// (Sunday-first), `[31..37]` abbreviated weekday names. The caller owns the
// values; this helper only indexes the table.
//
// pattern: longest-match token substitution
// (`YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D`); every other character — including
// multi-byte ones like 年/月/日 — passes through literally. `YYYY` is
// `abs(year)` zero-padded to 4 digits, `-`-prefixed for a negative year;
// `MM`/`DD` zero-pad to 2; `M`/`D` are bare; `MMMM`/`MMM` and `dddd`/`ddd`
// read the `names` table (weekday computed on the offset-shifted instant,
// Sunday-first, matching `time.Time.Weekday()`'s own Sunday=0 encoding).
func FormatDate(recv any, pattern string, tz string, names []any) (string, error) {
	t, ok := toTime(recv)
	if !ok {
		// Receiver contract precedes tz validation (spec receiver-first
		// discipline, mirrored by every port).
		return "", nil
	}
	offsetSeconds := 0
	if tz != "UTC" {
		if m := tzOffsetRE.FindStringSubmatch(tz); m != nil {
			hh, _ := strconv.Atoi(m[2])
			mm, _ := strconv.Atoi(m[3])
			offsetSeconds = (hh*60 + mm) * 60
			if m[1] == "-" {
				offsetSeconds = -offsetSeconds
			}
		} else if tz == "" || tz == "Local" {
			// LoadLocation("") is UTC and LoadLocation("Local") is the host
			// zone — both implicit-environment reads the contract refuses.
			return "", fmt.Errorf("format_date: unresolvable timeZone %q", tz)
		} else {
			loc, err := time.LoadLocation(tz)
			if err != nil {
				return "", fmt.Errorf("format_date: unresolvable timeZone %q", tz)
			}
			_, offsetSeconds = t.UTC().In(loc).Zone()
		}
	}
	shifted := t.UTC().Add(time.Duration(offsetSeconds) * time.Second)
	year := shifted.Year()
	month := int(shifted.Month())
	day := shifted.Day()
	weekday := int(shifted.Weekday()) // time.Sunday == 0, matching the table's Sunday-first layout
	absYear := year
	if absYear < 0 {
		absYear = -absYear
	}
	yyyy := fmt.Sprintf("%04d", absYear)
	if year < 0 {
		yyyy = "-" + yyyy
	}
	out := formatDateTokenRE.ReplaceAllStringFunc(pattern, func(token string) string {
		switch token {
		case "YYYY":
			return yyyy
		case "MMMM":
			return formatDateName(names, monthsWide+month-1)
		case "MMM":
			return formatDateName(names, monthsAbbr+month-1)
		case "MM":
			return fmt.Sprintf("%02d", month)
		case "M":
			return strconv.Itoa(month)
		case "DD":
			return fmt.Sprintf("%02d", day)
		case "D":
			return strconv.Itoa(day)
		case "dddd":
			return formatDateName(names, weekdaysWide+weekday)
		case "ddd":
			return formatDateName(names, weekdaysAbbr+weekday)
		default:
			return token
		}
	})
	return out, nil
}

// toTime normalizes a `Date` helper receiver to a `time.Time`: the runtime's
// own `time.Time` / `*time.Time`, or an ISO-8601 string parsed with
// `time.RFC3339Nano` (accepts both the `Z`-suffixed and numeric-offset
// forms, and any sub-second precision — including the millisecond precision
// every value this runtime itself ever produces via `toISOString` above).
// Anything else (nil, an unparsable string, an unrelated type) reports !ok
// so `Date` can apply its documented zero-value fallback instead of
// panicking.
func toTime(recv any) (time.Time, bool) {
	switch v := recv.(type) {
	case time.Time:
		return v, true
	case *time.Time:
		if v == nil {
			return time.Time{}, false
		}
		return *v, true
	case string:
		t, err := time.Parse(time.RFC3339Nano, v)
		if err != nil {
			return time.Time{}, false
		}
		return t, true
	default:
		return time.Time{}, false
	}
}

// asStringSlice reports whether v is a query *array* value and, if so, returns
// its members stringified. A compiled template passes a `[]string` field; the
// golden conformance vectors decode JSON arrays to `[]any`. Anything else is a
// scalar (false), handled by the set() path.
func asStringSlice(v any) ([]string, bool) {
	switch s := v.(type) {
	case []string:
		return s, true
	case []any:
		out := make([]string, len(s))
		for i, m := range s {
			out[i] = String(m)
		}
		return out, true
	default:
		return nil, false
	}
}

const hexUpper = "0123456789ABCDEF"

// formEscape percent-encodes s with the application/x-www-form-urlencoded byte
// set, matching the browser's URLSearchParams serialization (and the Perl
// `query` helper) so SSR query strings render byte-for-byte identically across
// adapters. The unreserved set kept verbatim is A-Z a-z 0-9 and `* - . _`; a
// space becomes `+`; every other byte is `%XX` with uppercase hex. Encoding is
// byte-wise, so multi-byte UTF-8 is percent-encoded per byte (`é` → `%C3%A9`).
//
// This differs from url.QueryEscape only for `~` (kept by QueryEscape, encoded
// to `%7E` here) and `*` (encoded to `%2A` by QueryEscape, kept here).
func formEscape(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9',
			c == '*', c == '-', c == '.', c == '_':
			b.WriteByte(c)
		case c == ' ':
			b.WriteByte('+')
		default:
			b.WriteByte('%')
			b.WriteByte(hexUpper[c>>4])
			b.WriteByte(hexUpper[c&0x0F])
		}
	}
	return b.String()
}

// ScopeAttr returns the bare bf-s scope id (#1249).
func ScopeAttr(props interface{}) string {
	return getStringField(props, "ScopeID")
}

// HydrationAttrs emits `bf-h="<host>" bf-m="<slot>" bf-r=""` conditionally.
// See spec/compiler.md "Slot identity".
func HydrationAttrs(props interface{}) template.HTMLAttr {
	parts := []string{}
	// The slot an instance is mounted at is its host link's second half: an
	// independent root keeps its BfMount (the walk reads it again on a second
	// render of the same props) but names no host, so writes neither.
	if host := getStringField(props, "BfParent"); host != "" {
		parts = append(parts, fmt.Sprintf(`bf-h="%s"`, template.HTMLEscapeString(host)))
		if mount := getStringField(props, "BfMount"); mount != "" {
			parts = append(parts, fmt.Sprintf(`bf-m="%s"`, template.HTMLEscapeString(mount)))
		}
	}
	// An independent root (spec/scope-ids.md "Ownership across units") names
	// the call site its host would have given it, for the client.
	if call := getStringField(props, "BfCall"); call != "" {
		parts = append(parts, fmt.Sprintf(`bf-call="%s"`, template.HTMLEscapeString(call)))
	}
	if !getBoolField(props, "BfIsChild") {
		parts = append(parts, `bf-r=""`)
	}
	if len(parts) == 0 {
		return ""
	}
	return template.HTMLAttr(strings.Join(parts, " "))
}

// IsChild is a deprecated no-op stub. Child status is signalled by bf-h
// presence (#1249); use HydrationAttrs instead.
func IsChild(props interface{}) template.HTMLAttr {
	return ""
}

// svgCamelCaseAttrs mirrors SVG_CAMEL_CASE_ATTRS from
// packages/client/src/runtime/spread-attrs.ts. SVG XML attribute
// names are case-sensitive; the default camelCase → kebab-case
// rewrite must NOT apply to these or the SVG stops rendering
// (#1407). Coordinates with the compile-time SVG_CAMEL_TO_KEBAB
// table in packages/jsx/src/ir-to-client-js/utils.ts: presentation
// attrs (clipPath, strokeWidth, …) live there and must NOT appear
// here, or the same JSX prop would lower to clip-path via the
// explicit-attr path and stay clipPath via the spread path.
var svgCamelCaseAttrs = map[string]struct{}{
	"allowReorder": {}, "attributeName": {}, "attributeType": {}, "autoReverse": {},
	"baseFrequency": {}, "baseProfile": {}, "calcMode": {}, "clipPathUnits": {},
	"contentScriptType": {}, "contentStyleType": {}, "diffuseConstant": {}, "edgeMode": {},
	"externalResourcesRequired": {}, "filterRes": {}, "filterUnits": {}, "glyphRef": {},
	"gradientTransform": {}, "gradientUnits": {}, "kernelMatrix": {}, "kernelUnitLength": {},
	"keyPoints": {}, "keySplines": {}, "keyTimes": {}, "lengthAdjust": {}, "limitingConeAngle": {},
	"markerHeight": {}, "markerUnits": {}, "markerWidth": {}, "maskContentUnits": {},
	"maskUnits": {}, "numOctaves": {}, "pathLength": {}, "patternContentUnits": {},
	"patternTransform": {}, "patternUnits": {}, "pointsAtX": {}, "pointsAtY": {}, "pointsAtZ": {},
	"preserveAlpha": {}, "preserveAspectRatio": {}, "primitiveUnits": {}, "refX": {}, "refY": {},
	"repeatCount": {}, "repeatDur": {}, "requiredExtensions": {}, "requiredFeatures": {},
	"specularConstant": {}, "specularExponent": {}, "spreadMethod": {}, "startOffset": {},
	"stdDeviation": {}, "stitchTiles": {}, "surfaceScale": {}, "systemLanguage": {},
	"tableValues": {}, "targetX": {}, "targetY": {}, "textLength": {}, "viewBox": {}, "viewTarget": {},
	"xChannelSelector": {}, "yChannelSelector": {}, "zoomAndPan": {},
}

// toAttrName mirrors the JSX→HTML attribute-name rewrite from
// packages/client/src/runtime/spread-attrs.ts. className → class,
// htmlFor → for, SVG camelCase attrs preserved, other camelCase
// keys lowered to kebab-case.
func toAttrName(key string) string {
	if key == "className" {
		return "class"
	}
	if key == "htmlFor" {
		return "for"
	}
	if _, ok := svgCamelCaseAttrs[key]; ok {
		return key
	}
	// camelCase → kebab-case: mirror the JS reference exactly
	// (`key.replace(/([A-Z])/g, '-$1').toLowerCase()`). The JS shape
	// produces a leading `-` for an initial uppercase letter
	// (`XData` → `-x-data`); both this Go path and the matching JS
	// runtime are wrong-by-construction for that case (the resulting
	// HTML attribute name is invalid), but keeping them byte-equal
	// avoids silent SSR/CSR divergence (#1411 review).
	var b strings.Builder
	for _, r := range key {
		if r >= 'A' && r <= 'Z' {
			b.WriteByte('-')
			b.WriteRune(r + 32)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// hasUnsafeStyleValue mirrors Hono's own CSS-injection guard
// (`hono/jsx/utils.ts`'s `hasUnsafeStyleValue` — the ORACLE this adapter's
// dynamic `style={{...}}` values must match, #2261): a hand-rolled
// structural scan for characters that could break out of a CSS
// declaration, NOT real CSSOM property validation. Ported byte-for-byte —
// every character this scan tests is ASCII, so scanning by byte (Go
// string indexing) agrees with Hono's UTF-16-code-unit scan for every
// input; a multibyte UTF-8 sequence has no byte in the ASCII range, so it
// can never spuriously match one of these single-byte comparisons. Skips
// the reference implementation's regex fast-path (a pure optimization —
// the scan below already returns `false` promptly for a clean value).
func hasUnsafeStyleValue(value string) bool {
	quote := byte(0)
	blockStack := make([]byte, 0, 4)
	for i := 0; i < len(value); i++ {
		c := value[i]
		switch {
		case c == '\\':
			if i == len(value)-1 {
				return true
			}
			i++
		case quote != 0:
			if c == '\n' || c == '\f' || c == '\r' {
				return true
			}
			if c == quote {
				quote = 0
			}
		case c == '/' && i+1 < len(value) && value[i+1] == '*':
			end := strings.Index(value[i+2:], "*/")
			if end == -1 {
				return true
			}
			i = i + 2 + end + 1
		case c == '"' || c == '\'':
			quote = c
		case c == '(':
			blockStack = append(blockStack, ')')
		case c == '[':
			blockStack = append(blockStack, ']')
		case c == '{' || c == '}':
			return true
		case c == ')' || c == ']':
			if len(blockStack) == 0 || blockStack[len(blockStack)-1] != c {
				return true
			}
			blockStack = blockStack[:len(blockStack)-1]
		case c == ';' && len(blockStack) == 0:
			return true
		}
	}
	return quote != 0 || len(blockStack) != 0
}

// The style-value rule, a port of packages/shared/src/style-value.ts, held to
// it by adapter-tests/vectors/style-values.json: a number gets `px` as Hono
// writes it, unless the property is a custom property, matches Hono's
// unitless pattern, or is one React treats as unitless (vendor-prefixed
// spellings included).
var (
	// Hono's pattern without its `grid-(?!.*gap)` branch, which RE2 can't
	// express (see isUnitlessStyleProperty).
	honoUnitlessStyle = regexp.MustCompile(`^(?:a|border-im|column(?:-c|s)|flex(?:$|-[^b])|font-w|li|or|sca|st|ta|wido|z)|ty$`)
	styleVendorPrefix = regexp.MustCompile(`^-?(?:webkit|web-kit|moz|ms|o)-`)
)

var reactUnitlessStyle = map[string]struct{}{
	"animation-iteration-count": {}, "aspect-ratio": {}, "border-image-outset": {},
	"border-image-slice": {}, "border-image-width": {}, "box-flex": {}, "box-flex-group": {},
	"box-ordinal-group": {}, "column-count": {}, "columns": {}, "flex": {}, "flex-grow": {},
	"flex-positive": {}, "flex-shrink": {}, "flex-negative": {}, "flex-order": {}, "grid-area": {},
	"grid-row": {}, "grid-row-end": {}, "grid-row-span": {}, "grid-row-start": {},
	"grid-column": {}, "grid-column-end": {}, "grid-column-span": {}, "grid-column-start": {},
	"font-weight": {}, "line-clamp": {}, "line-height": {}, "opacity": {}, "order": {},
	"orphans": {}, "scale": {}, "tab-size": {}, "widows": {}, "z-index": {}, "zoom": {},
	"fill-opacity": {}, "flood-opacity": {}, "stop-opacity": {}, "stroke-dasharray": {},
	"stroke-dashoffset": {}, "stroke-miterlimit": {}, "stroke-opacity": {}, "stroke-width": {},
}

func isUnitlessStyleProperty(name string) bool {
	if strings.HasPrefix(name, "--") || honoUnitlessStyle.MatchString(name) {
		return true
	}
	if rest, ok := strings.CutPrefix(name, "grid-"); ok && !strings.Contains(rest, "gap") &&
		rest != "" && (rest[0] != 'a' || strings.HasPrefix(rest, "ar")) {
		return true
	}
	_, ok := reactUnitlessStyle[styleVendorPrefix.ReplaceAllString(name, "")]
	return ok
}

// styleValueText is the CSS text of the style value v on the property name.
// Only a number gets a unit; a string is never changed, nor is the text a value
// writes for itself (a `time.Duration`, a numeric type with `String` or `Error`).
func styleValueText(name string, v any) string {
	switch v.(type) {
	case fmt.Stringer, fmt.Formatter, error:
		return String(v)
	}
	rv := reflect.ValueOf(v)
	for rv.Kind() == reflect.Pointer && !rv.IsNil() {
		rv = rv.Elem()
		v = rv.Interface()
	}
	text := String(v)
	switch v.(type) {
	case fmt.Stringer, fmt.Formatter, error:
		return text
	}
	if (rv.CanInt() || rv.CanUint() || rv.CanFloat()) && !isUnitlessStyleProperty(name) {
		return text + "px"
	}
	return text
}

// StyleObjectToCSS builds the CSS string for a `style={{...}}` JSX
// object-literal attribute (#2261) — `pairs` alternates CSS key (always a
// compile-time-known literal), then value (`any`, possibly a runtime
// expression's result). A value that fails `hasUnsafeStyleValue` (after
// JS-`String()`-style stringification) is DROPPED — the whole `key:value`
// pair is omitted — matching Hono's oracle behavior exactly, rather than
// html/template's own contextual CSS auto-escaper (which instead emits its
// `ZgotmplZ` unsafe-content sentinel for the same input). The final joined
// string is STILL HTML-escaped (mirroring Hono's own `escapeToBuffer` call
// on its accumulated style string) — a "safe" value can still carry a
// literal `"`/`'`/`&` (e.g. a BALANCED-quote CSS string value like
// `"hello"` passes the structural scan; the quote chars survive into the
// value) that would otherwise break out of the double-quoted `style="..."`
// attribute. Returns `template.CSS` (over the escaped result) so
// html/template treats it as trusted CSS content instead of ALSO applying
// its own contextual CSS auto-escaper (which would re-derive the exact
// `ZgotmplZ` divergence this function exists to avoid).
func StyleObjectToCSS(pairs ...any) template.CSS {
	parts := make([]string, 0, len(pairs)/2)
	for i := 0; i+1 < len(pairs); i += 2 {
		key := fmt.Sprint(pairs[i])
		value := styleValueText(key, pairs[i+1])
		if hasUnsafeStyleValue(value) {
			continue
		}
		parts = append(parts, template.HTMLEscapeString(key)+":"+template.HTMLEscapeString(value))
	}
	return template.CSS(strings.Join(parts, ";"))
}

// isValidStylePropertyName is a port of Hono's (`hono/jsx/utils`).
func isValidStylePropertyName(name string) bool {
	return name != "" && strings.IndexFunc(name, func(r rune) bool {
		return r <= 0x20 || (r >= 0x7F && r <= 0x9F) || isJSWhitespace(r) || strings.ContainsRune(`"'():;\/[]{}`, r)
	}) < 0
}

// StyleToCss mirrors styleToCss from
// packages/client/src/runtime/style.ts. Accepts a string passthrough,
// or a map (JSON-deserialized object) whose camelCase keys are
// lowered to kebab-case and joined with `;`, leaving out each declaration
// Hono would leave out. Returns ("", false) for
// nullish/empty input so callers can omit the attribute entirely.
func StyleToCss(v any) (string, bool) {
	if v == nil {
		return "", false
	}
	rv := reflect.ValueOf(v)
	for rv.Kind() == reflect.Interface || rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return "", false
		}
		rv = rv.Elem()
	}
	if rv.Kind() != reflect.Map {
		// Non-object: stringify and return as-is, matching the JS
		// `typeof value !== 'object'` branch. `String` spells a float64 (a
		// TS `number` field) as JS does.
		s := String(v)
		if s == "" {
			return "", false
		}
		return s, true
	}
	keys := rv.MapKeys()
	sorted := make([]string, 0, len(keys))
	for _, k := range keys {
		if k.Kind() == reflect.String {
			sorted = append(sorted, k.String())
		}
	}
	sort.Strings(sorted)
	parts := make([]string, 0, len(sorted))
	for _, k := range sorted {
		val := rv.MapIndex(reflect.ValueOf(k))
		// Skip nil entries (matches the JS `if (v == null) continue`).
		if !val.IsValid() {
			continue
		}
		if val.Kind() == reflect.Interface || val.Kind() == reflect.Pointer {
			if val.IsNil() {
				continue
			}
			val = val.Elem()
		}
		prop := toAttrName(k)
		text := styleValueText(prop, val.Interface())
		// A map is data: a declaration Hono would leave out is left out.
		if !isValidStylePropertyName(prop) || hasUnsafeStyleValue(text) {
			continue
		}
		parts = append(parts, prop+":"+text)
	}
	if len(parts) == 0 {
		return "", false
	}
	return strings.Join(parts, ";"), true
}

// SpreadAttrs lowers a JSX intrinsic-element spread bag (#1407) to
// an HTML attribute string. Mirrors spreadAttrs from
// packages/client/src/runtime/spread-attrs.ts so SSR output matches
// what CSR's `applyRestAttrs` writes at hydration.
//
// Skip rules: nil/false values, event handlers (`on[A-Z]*`),
// `children`, `ref`.
//
// Key remap: className → class, htmlFor → for, SVG camelCase
// preserved, other camelCase → kebab-case.
//
// `style` is routed through StyleToCss so object literals serialize
// to a real CSS string instead of Go's default `map[k:v]` form.
//
// Booleans: true → bare attribute name, false → omitted.
// Other scalar values are HTML-escaped via template.HTMLEscapeString.
// Returns a `template.HTMLAttr` so html/template emits the result
// verbatim (the function does its own escaping).
//
// Keys are sorted alphabetically before emission for deterministic
// output. SSR/CSR attribute-order divergence is acceptable per the
// rest-destructure-object-spread-in-map fixture's documented policy
// — browsers honor the LAST value when a key is duplicated, so
// pairing with static attrs (`<div class="x" {...rest}>`) is
// last-wins regardless of order.
func SpreadAttrs(bag any) template.HTMLAttr {
	if bag == nil {
		return ""
	}
	rv := reflect.ValueOf(bag)
	for rv.Kind() == reflect.Interface || rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return ""
		}
		rv = rv.Elem()
	}
	if rv.Kind() != reflect.Map {
		return ""
	}
	keys := rv.MapKeys()
	sortedKeys := make([]string, 0, len(keys))
	for _, k := range keys {
		if k.Kind() == reflect.String {
			sortedKeys = append(sortedKeys, k.String())
		}
	}
	sort.Strings(sortedKeys)
	parts := make([]string, 0, len(sortedKeys))
	for _, key := range sortedKeys {
		// Event handlers — skip at SSR the same way
		// packages/client/src/runtime/spread-attrs.ts does at
		// hydration. The JS predicate is
		// `key.startsWith('on') && key.length > 2 && key[2] === key[2].toUpperCase()`,
		// which is true for any character whose uppercase form is
		// itself: ASCII A-Z, digits, underscore, and non-letter
		// symbols. Mirror that here by skipping when key[2] is NOT
		// a lowercase ASCII letter — so `onClick`, `on_custom`, and
		// `on0` all match (#1411 review).
		if len(key) > 2 && key[0] == 'o' && key[1] == 'n' && !(key[2] >= 'a' && key[2] <= 'z') {
			continue
		}
		// `children` is a JSX construct rendered inside the element,
		// never a DOM attribute. `ref` is intentionally NOT filtered
		// here so output stays byte-equal with the JS reference
		// `spreadAttrs` in packages/client/src/runtime/spread-attrs.ts
		// (which only filters null/false, event handlers, and
		// children) — aligning Go's filter set diverges from JS in
		// the opposite direction. Filtering `ref` consistently across
		// both SSR runtimes is a separate concern tracked alongside
		// the JS `applyRestAttrs` vs `spreadAttrs` mismatch (#1411
		// review).
		if key == "children" {
			continue
		}
		// The caller's keys are data: a key whose attribute name is not one
		// name to the HTML parser is dropped, as the JS reference drops it
		// (`SAFE_ATTR_NAME` in spread-attrs.ts), so it cannot close the
		// attribute or open a new element. Every emit branch below writes
		// this name.
		name := toAttrName(key)
		if !isSafeAttrName(name) {
			continue
		}
		val := rv.MapIndex(reflect.ValueOf(key))
		if !val.IsValid() {
			continue
		}
		// Unwrap interface wrappers (json.Unmarshal produces
		// interface{}-wrapped values for map[string]any).
		v := val
		for v.Kind() == reflect.Interface || v.Kind() == reflect.Pointer {
			if v.IsNil() {
				// Skip null entries.
				v = reflect.Value{}
				break
			}
			v = v.Elem()
		}
		if !v.IsValid() {
			continue
		}
		// Boolean values: true → bare attribute, false → omitted.
		if v.Kind() == reflect.Bool {
			if !v.Bool() {
				continue
			}
			parts = append(parts, name)
			continue
		}
		// `style` routes through StyleToCss so object literals get a
		// real CSS string. The JS side does the same.
		if key == "style" {
			css, ok := StyleToCss(v.Interface())
			if !ok {
				continue
			}
			parts = append(parts, fmt.Sprintf(`style="%s"`, template.HTMLEscapeString(css)))
			continue
		}
		// Stringify and escape. `String` spells numbers as JS does (a
		// float64 TS `number` field never in exponent form below 1e21) and
		// otherwise prints bools and arbitrary stringer types the way the
		// JS `String(value)` coercion does for the analogous cases.
		s := String(v.Interface())
		parts = append(parts, fmt.Sprintf(`%s="%s"`, name, template.HTMLEscapeString(s)))
	}
	if len(parts) == 0 {
		return ""
	}
	return template.HTMLAttr(strings.Join(parts, " "))
}

// isSafeAttrName reports whether the HTML parser reads name as one
// attribute name: non-empty, with no whitespace, quote, `<`, `>`, `/` or
// `=`. It mirrors `SAFE_ATTR_NAME` (`/^[^\s"'<>/=]+$/`) in
// packages/client/src/runtime/spread-attrs.ts, with JS's `\s` set, so SSR
// and CSR keep and drop the same keys.
func isSafeAttrName(name string) bool {
	if name == "" {
		return false
	}
	for _, r := range name {
		switch r {
		case '"', '\'', '<', '>', '/', '=':
			return false
		}
		if isJSWhitespace(r) {
			return false
		}
	}
	return true
}

// isJSWhitespace reports whether r is in a JS RegExp `\s` class: the
// WhiteSpace and LineTerminator code points of ECMA-262 (U+FEFF and the
// Unicode Zs category included, U+0085 not).
func isJSWhitespace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF:
		return true
	}
	return r >= 0x2000 && r <= 0x200A
}

// Omit builds a `map[string]any` residual bag from a struct or map value,
// excluding the given keys — powers the `{...rest}` spread-onto-element
// lowering for a destructured `.map()` loop-item's object-rest binding
// (#2087): `.map(({ id, title, ...rest }) => <li {...rest}>)` needs "every
// field EXCEPT the ones the pattern already destructured out", and a static
// Go struct type has no way to express "minus a field" — the exclude set is
// known at COMPILE TIME (the sibling keys the destructure pattern names), so
// the compiler passes them here and this does the per-item field-vs-key
// matching a static type can't. The result feeds `bf_spread_attrs`
// (`SpreadAttrs`), same as a top-level `{...attrs()}` bag.
//
// Struct receiver: iterates exported fields via reflection, keyed by each
// field's `json` struct tag (falling back to the Go field name when absent)
// — the generated struct's json tag is always the ORIGINAL source property
// name (see `structFieldsFor` / `typeDefinitionToGo` in the Go adapter), so
// this reproduces the exact JS key `SpreadAttrs`'s `toAttrName` expects
// (`"data-priority"`, not a re-derived `"DataPriority"`). A tag of `"-"`
// (opt-out) is skipped like `encoding/json` does.
//
// Map receiver: copies string keys through directly, same exclude/skip
// rules.
//
// Anything else (nil, a non-struct/non-map interface) returns an empty map.
func Omit(item any, excludeKeys ...string) map[string]any {
	exclude := make(map[string]struct{}, len(excludeKeys))
	for _, k := range excludeKeys {
		exclude[k] = struct{}{}
	}
	out := map[string]any{}
	rv := reflect.ValueOf(item)
	for rv.Kind() == reflect.Interface || rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return out
		}
		rv = rv.Elem()
	}
	switch rv.Kind() {
	case reflect.Struct:
		rt := rv.Type()
		for i := 0; i < rt.NumField(); i++ {
			field := rt.Field(i)
			if !field.IsExported() {
				continue
			}
			key := field.Name
			if tag, ok := field.Tag.Lookup("json"); ok {
				if comma := strings.Index(tag, ","); comma >= 0 {
					tag = tag[:comma]
				}
				if tag == "-" {
					continue
				}
				if tag != "" {
					key = tag
				}
			}
			if _, skip := exclude[key]; skip {
				continue
			}
			if val, present := structMember(rv.Field(i)); present {
				out[key] = val
			}
		}
	case reflect.Map:
		for _, k := range rv.MapKeys() {
			if k.Kind() != reflect.String {
				continue
			}
			key := k.String()
			if _, skip := exclude[key]; skip {
				continue
			}
			val := rv.MapIndex(k)
			if val.IsValid() {
				out[key] = val.Interface()
			}
		}
	}
	return out
}

// structMember is a struct field as a JS object member: an Opt field reads
// as its JS value, and is no member at all when it is absent.
func structMember(field reflect.Value) (any, bool) {
	val := field.Interface()
	if o, ok := val.(interface{ Passed() bool }); ok && !o.Passed() {
		return nil, false
	}
	return jsValue(val), true
}

// goInitialisms mirrors GO_INITIALISMS
// (packages/adapter-go-template/src/adapter/lib/go-naming.ts) — the Go-side
// copy `jsKeyFromGoCasedKey` needs to recognize a whole-word initialism run
// the same way the TS-side `capitalizeFieldName` produced it (#2490). Keep
// both lists in sync by hand; there is no shared source between the two
// languages.
var goInitialisms = map[string]struct{}{
	"id": {}, "url": {}, "http": {}, "https": {}, "api": {}, "json": {}, "xml": {},
	"html": {}, "css": {}, "sql": {}, "ip": {}, "tcp": {}, "udp": {}, "dns": {},
	"ssh": {}, "tls": {}, "ssl": {}, "uri": {}, "uid": {}, "uuid": {}, "ascii": {},
	"utf8": {}, "eof": {}, "grpc": {}, "rpc": {}, "cpu": {}, "gpu": {}, "ram": {}, "os": {},
}

// jsKeyFromGoCasedKey inverts `capitalizeFieldName` (go-naming.ts): recovers
// the JS-original property name from a Go-cased map key produced by the
// row's field-access contract (#2490). A leading run of 2+ uppercase ASCII
// letters that, lowercased, is a whole-word Go initialism lowers as a
// block (`ID` → `id`, matching `capitalizeFieldName`'s `id` → `ID`
// whole-word branch); otherwise only the first rune lowers (`Title` →
// `title`, `DataKind` → `dataKind` — kebab-casing that back to
// `data-kind` is `toAttrName`'s job, not this function's). A key whose
// first rune is already lowercase (not Go-cased) is returned unchanged.
func jsKeyFromGoCasedKey(key string) string {
	if key == "" {
		return key
	}
	first, _ := utf8.DecodeRuneInString(key)
	if !unicode.IsUpper(first) {
		return key
	}
	runLen := 0
	for runLen < len(key) && key[runLen] >= 'A' && key[runLen] <= 'Z' {
		runLen++
	}
	// An initialism may carry trailing digits (`utf8` → `UTF8`); without
	// consuming them the lookup misses and `UTF8` decapitalizes to the
	// wrong `uTF8`.
	for runLen < len(key) && key[runLen] >= '0' && key[runLen] <= '9' {
		runLen++
	}
	if runLen >= 2 {
		if _, ok := goInitialisms[strings.ToLower(key[:runLen])]; ok {
			return strings.ToLower(key[:runLen]) + key[runLen:]
		}
	}
	return decapitalize(key)
}

// JSKeys reverses the loop-row Go-casing described above for a WHOLE
// receiver, keyed by ORIGINAL JS property name — the counterpart to
// `SpreadAttrs`' `bf_js_keys` registration, applied ONLY to the loop-row
// whole-item spread path (`{...row}` where `row` is the bare `.map()`
// param, #2490).
//
// Struct receiver: prefer each field's `json` tag when present (same
// json-tag recovery `Omit` already does above — the tag carries the
// ORIGINAL source property name verbatim, robust to composite/hyphenated
// names a pure un-casing can't reconstruct); fall back to
// `jsKeyFromGoCasedKey` on the bare field name when no tag is set.
//
// Map receiver: `jsKeyFromGoCasedKey` per key.
//
// Anything else (nil, a non-struct/non-map interface) returns an empty
// map rather than panicking.
func JSKeys(item any) map[string]any {
	out := map[string]any{}
	rv := reflect.ValueOf(item)
	for rv.Kind() == reflect.Interface || rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return out
		}
		rv = rv.Elem()
	}
	switch rv.Kind() {
	case reflect.Struct:
		rt := rv.Type()
		for i := 0; i < rt.NumField(); i++ {
			field := rt.Field(i)
			if !field.IsExported() {
				continue
			}
			key := jsKeyFromGoCasedKey(field.Name)
			if tag, ok := field.Tag.Lookup("json"); ok {
				if comma := strings.Index(tag, ","); comma >= 0 {
					tag = tag[:comma]
				}
				if tag == "-" {
					continue
				}
				if tag != "" {
					key = tag
				}
			}
			if val, present := structMember(rv.Field(i)); present {
				out[key] = val
			}
		}
	case reflect.Map:
		for _, k := range rv.MapKeys() {
			if k.Kind() != reflect.String {
				continue
			}
			key := jsKeyFromGoCasedKey(k.String())
			val := rv.MapIndex(k)
			if val.IsValid() {
				out[key] = val.Interface()
			}
		}
	}
	return out
}

// bfHydrationPayload returns the value to actually `json.Marshal` for a
// props struct's hydration attribute (#2684): when `props` exposes a
// non-nil `BfCallerProps map[string]interface{}` field (populated by
// `NewXxxProps` with exactly the keys the caller passed — see that
// field's doc comment in the generated Props struct for the two-consumers
// rationale), that map is marshaled INSTEAD OF the struct itself, so the
// wire payload carries only caller-supplied data — matching the
// reference (Hono's `serializeHydrationProps`), which only ever
// serializes caller-passed keys. `ok` is false for a `props` value with
// no such field (a hand-built Props value, or code generated before this
// field existed) — callers fall back to marshaling `props` whole,
// unchanged from the pre-#2684 behavior. Reused by both `BfPropsAttr` and
// `ScopeComment` so the two hydration-payload emission sites can't drift.
func bfHydrationPayload(props interface{}) (payload interface{}, ok bool) {
	v := reflect.ValueOf(props)
	for v.Kind() == reflect.Ptr {
		if v.IsNil() {
			return nil, false
		}
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return nil, false
	}
	field := v.FieldByName("BfCallerProps")
	if !field.IsValid() || field.Kind() != reflect.Map || field.IsNil() {
		return nil, false
	}
	m, isMap := field.Interface().(map[string]interface{})
	if !isMap {
		return nil, false
	}
	return m, true
}

// BfPropsAttr returns the bf-p attribute with the JSON-serialized
// props in flat format. Output format: `bf-p='{"propName":value,...}'`.
// Only emits the attribute for root components (BfIsRoot == true);
// child components receive props from their parent via initChild().
//
// Returns the marshal error so a `template.Execute` call fails
// loudly on cycles / unsupported props rather than silently
// dropping the bf-p attribute and breaking client-side hydration.
// Same loud-failure policy as `JSON` — user data going through
// `encoding/json` shouldn't fail invisibly.
func BfPropsAttr(props interface{}) (template.HTMLAttr, error) {
	// Only root components should emit bf-p
	if !getBoolField(props, "BfIsRoot") {
		return "", nil
	}

	// #2684: NOT gated on emptiness — the reference (Hono) still emits a
	// literal `bf-p="{}"` for a root component that has declared
	// client-tracked props but received none of them from the caller
	// (`JSON.stringify({x: undefined})` drops the key but the object
	// itself, and the attribute, are still real). It skips the attribute
	// for a component that declares no props at all: the generated template
	// does not call bfPropsAttr there (`renderScopeMarker`). A component
	// whose declared props the client never reads still writes `{}`, a
	// distinction this runtime gate does not draw.
	payload, hasCallerProps := bfHydrationPayload(props)
	if !hasCallerProps {
		payload = props
	}

	// JSON.stringify, as Hono's bf-p: an `undefined` member is dropped.
	propsJSON, err := marshalJS(payload)
	if err != nil {
		return "", err
	}

	escaped := template.HTMLEscapeString(string(propsJSON))
	return template.HTMLAttr(`bf-p="` + escaped + `"`), nil
}

// =============================================================================
// Arithmetic Operations
// =============================================================================

// Add returns a + b. Supports int and float64.
func Add(a, b any) any {
	av, bv := toFloat64(a), toFloat64(b)
	result := av + bv
	// Return int if both inputs were int-like
	if isIntLike(a) && isIntLike(b) && result == float64(int(result)) {
		return int(result)
	}
	return result
}

// ConcatStr returns a and b concatenated as strings — the string-typed half
// of JS `+` (#2168 string-concat-plus). JS `+` is addition when BOTH
// operands are numeric and concatenation when EITHER is a string; `Add`
// (above) covers the numeric case, this covers the string one — `Add`
// itself can't (`toFloat64` returns 0 for a string operand, so `'Hello, ' +
// name` silently rendered "0" before this existed).
func ConcatStr(a, b any) string {
	return toString(a) + toString(b)
}

// Sub returns a - b. Supports int and float64.
func Sub(a, b any) any {
	av, bv := ToNumber(a), ToNumber(b)
	result := av - bv
	if isIntLike(a) && isIntLike(b) && result == float64(int(result)) {
		return int(result)
	}
	return result
}

// Mul returns a * b. Supports int and float64.
func Mul(a, b any) any {
	av, bv := ToNumber(a), ToNumber(b)
	result := av * bv
	if isIntLike(a) && isIntLike(b) && result == float64(int(result)) {
		return int(result)
	}
	return result
}

// Div returns JS `a / b`, IEEE float64 division (#3692): a zero divisor
// gives `+Inf` / `-Inf` by the signs of both operands (`1 / -0` is `-Inf`)
// and `NaN` for a zero or NaN dividend, which `numberString` spells
// "Infinity" / "-Infinity" / "NaN". Go's runtime float64 `/` does not
// panic on a zero divisor. A nil operand reads as 0, as in the other
// arithmetic helpers, so `2 / null` is `+Inf`.
func Div(a, b any) any {
	return ToNumber(a) / ToNumber(b)
}

// Min returns the smaller of a and b (two-arg `Math.min`). Like Mul, it keeps
// an integer result when both operands are int-like so a CSS value such as
// `bf_min 100 x` stays `100` rather than `100.000000`. Uses `Number` (not
// `toFloat64`, which silently zeroes an unrecognized type like a non-numeric
// string) plus explicit NaN checks, since IEEE-754 `<`/`>` comparisons
// against NaN are always false and would otherwise let a non-NaN operand
// win instead of propagating NaN like JS `Math.min`/`Math.max` do.
func Min(a, b any) any {
	av, bv := ToNumber(a), ToNumber(b)
	if math.IsNaN(av) {
		return av
	}
	if math.IsNaN(bv) {
		return bv
	}
	r := av
	if bv < av {
		r = bv
	}
	if isIntLike(a) && isIntLike(b) && r == float64(int(r)) {
		return int(r)
	}
	return r
}

// Max returns the larger of a and b (two-arg `Math.max`), with the same
// int-preserving rule and NaN-propagation as Min.
func Max(a, b any) any {
	av, bv := ToNumber(a), ToNumber(b)
	if math.IsNaN(av) {
		return av
	}
	if math.IsNaN(bv) {
		return bv
	}
	r := av
	if bv > av {
		r = bv
	}
	if isIntLike(a) && isIntLike(b) && r == float64(int(r)) {
		return int(r)
	}
	return r
}

// Mod returns JS `a % b`, the truncated remainder (#3474, #3574): the result
// takes the dividend's sign (`-7 % 2` is -1), keeps a fraction (`7.5 % 2` is
// 1.5), and is NaN for a zero divisor or a NaN / infinite dividend, as
// `math.Mod` computes. Two int-like operands with a non-zero divisor keep
// Go's int `%`, which truncates too, so the result stays an int like `Sub`'s
// and `Mul`'s, except for a zero remainder of a negative dividend: JS gives
// -0 there (`-4 % 2`), which shows through later arithmetic (`1 / (-4 % 2)`
// is -Infinity), so it is the float64 -0. `bf_get` still takes it as index
// 0 and `numberString` spells it "0". A nil operand reads as 0, as in the
// other arithmetic helpers.
func Mod(a, b any) any {
	if isIntLike(a) && isIntLike(b) {
		if bv := toInt(b); bv != 0 {
			av := toInt(a)
			if r := av % bv; r != 0 || av >= 0 {
				return r
			}
			return math.Copysign(0, -1)
		}
	}
	return math.Mod(ToNumber(a), ToNumber(b))
}

// Neg is JS unary `-` (#3824 step 6): `-ToNumber(a)`, the evaluator's
// primitive, so a numeric string coerces and a zero keeps its sign (`Neg(0)`
// is -0.0, which an int cannot hold). A non-zero int stays an int.
func Neg(a any) any {
	if v, ok := a.(int); ok && v != 0 {
		return -v
	}
	return -ToNumber(a)
}

// =============================================================================
// String Operations
// =============================================================================

// The string helpers take their receiver as `any` and read it through
// String: an optional-chained call `x?.toUpperCase()` lowers to
// `bf_ternary <x is nil> "" (bf_upper .X)`, and template pipelines evaluate
// both branches, so the call also runs on an absent (nil) receiver whose
// result is then discarded (#3435).

// Lower returns the lowercase version of s.
func Lower(recv any) string {
	s := String(recv)
	return strings.ToLower(s)
}

// Upper returns the uppercase version of s.
func Upper(recv any) string {
	s := String(recv)
	return strings.ToUpper(s)
}

// Trim returns s with leading and trailing whitespace removed.
func Trim(recv any) string {
	s := String(recv)
	return strings.TrimSpace(s)
}

// TrimStart returns s with leading whitespace removed
// (String.prototype.trimStart, #2183) — the one-sided sibling of
// Trim above, using the same unicode.IsSpace predicate strings.TrimSpace
// applies to both sides.
func TrimStart(recv any) string {
	s := String(recv)
	return strings.TrimLeftFunc(s, unicode.IsSpace)
}

// TrimEnd returns s with trailing whitespace removed
// (String.prototype.trimEnd, #2183) — the one-sided sibling of Trim.
func TrimEnd(recv any) string {
	s := String(recv)
	return strings.TrimRightFunc(s, unicode.IsSpace)
}

// Contains returns true if s contains substr.
func Contains(recv any, substr any) bool {
	s := String(recv)
	return strings.Contains(s, searchString(substr))
}

// Split lowers `String.prototype.split(sep, limit?)` (#1448 Tier B). It
// wraps `strings.Split` and normalises the result to `[]any` so the
// slice composes with the array-method surface downstream (`bf_join`,
// range loops, `bf_len`, …) the same way `bf_slice` / `bf_reverse`
// results do. Like JS, an empty separator splits into individual UTF-8
// characters and trailing empty fields are preserved (`"a,".split(",")`
// → `["a", ""]`). An optional `limit` caps the number of returned
// pieces (`"a,b,c".split(",", 2)` → `["a", "b"]`); a negative limit is
// ignored (JS would also return every piece — its ToUint32 wrap makes
// the limit effectively unbounded). The no-separator form is handled by
// the adapter (it emits `bf_arr` for the whole-string single element).
//
// An `undefined` separator (JS's omitted argument) yields the whole string
// as one piece, and an `undefined` limit does not cap; any other separator
// is its ToString (`null` splits on "null").
func Split(recv any, sep any, limit ...any) []any {
	s := String(recv)
	var parts []string
	if isUndefined(sep) {
		parts = []string{s}
	} else {
		parts = strings.Split(s, evalToString(sep))
	}
	if len(limit) > 0 && !isUndefined(limit[0]) {
		if l := integerArg(limit[0]); l >= 0 && l < len(parts) {
			parts = parts[:l]
		}
	}
	out := make([]any, len(parts))
	for i, p := range parts {
		out[i] = p
	}
	return out
}

// StartsWith lowers `String.prototype.startsWith(prefix, position?)`
// (#1448 Tier B). Wraps `strings.HasPrefix`; an empty prefix is always
// true (JS parity). The optional `position` re-anchors the test to start
// at that index, counted in UTF-16 code units like JS (#3613) and
// clamped to `[0, len]` so it never panics: `"abc".startsWith("b", 1)`
// and `"日本語".startsWith("本", 1)` are both true.
func StartsWith(recv any, search any, position ...any) bool {
	s := String(recv)
	prefix := searchString(search)
	if len(position) == 0 {
		return strings.HasPrefix(s, prefix)
	}
	units := utf16Units(s)
	p := clampUnitPos(integerArg(position[0]), len(units))
	return hasUnitsAt(units, utf16Units(prefix), p)
}

// EndsWith lowers `String.prototype.endsWith(suffix, endPosition?)`
// (#1448 Tier B). Wraps `strings.HasSuffix`; an empty suffix is always
// true (JS parity). The optional `endPosition` treats the string as if
// it were only that many UTF-16 code units long (#3613; clamped to
// `[0, len]`), matching JS `"abc".endsWith("b", 2) === true`.
func EndsWith(recv any, search any, endPosition ...any) bool {
	s := String(recv)
	suffix := searchString(search)
	if len(endPosition) == 0 || isUndefined(endPosition[0]) {
		return strings.HasSuffix(s, suffix)
	}
	units := utf16Units(s)
	e := clampUnitPos(integerArg(endPosition[0]), len(units))
	needle := utf16Units(suffix)
	return hasUnitsAt(units, needle, e-len(needle))
}

// searchString is a string method's search argument as JS reads it: its
// ToString, so `null` searches for "null" and `undefined` for "undefined".
func searchString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return evalToString(v)
}

// Replace lowers the string-pattern form of `String.prototype.replace`
// (#1448 Tier B). JS replaces only the FIRST occurrence for a string
// pattern; `ReplaceAll` below is the every-occurrence sibling. The pattern
// is literal, and the replacement expands the same `$` patterns JS does
// (see `expandReplacement`).
func Replace(recv any, old, new string) string {
	s := String(recv)
	i := strings.Index(s, old)
	if i < 0 {
		return s
	}
	end := i + len(old)
	return s[:i] + expandReplacement(s, i, end, new) + s[end:]
}

// ReplaceAll lowers the string-pattern form of
// `String.prototype.replaceAll` (#2182): every occurrence. An empty pattern
// matches at every rune boundary, including both ends.
func ReplaceAll(recv any, old, new string) string {
	s := String(recv)
	if !strings.Contains(new, "$") {
		return strings.ReplaceAll(s, old, new)
	}
	var out strings.Builder
	copied, from := 0, 0
	for {
		i := strings.Index(s[from:], old)
		if i < 0 {
			break
		}
		start := from + i
		end := start + len(old)
		out.WriteString(s[copied:start])
		out.WriteString(expandReplacement(s, start, end, new))
		copied, from = end, end
		if old == "" {
			if end == len(s) {
				break
			}
			_, size := utf8.DecodeRuneInString(s[end:])
			from += size
		}
	}
	out.WriteString(s[copied:])
	return out.String()
}

var replacementPatternRE = regexp.MustCompile("\\$[$&`']")

// expandReplacement is JS GetSubstitution for a string pattern that matched
// `s[start:end]`: a dollar followed by a dollar, `&`, a backquote or an
// apostrophe expands. A string pattern has no captures, so `$1` and `$<name>`
// stay literal.
func expandReplacement(s string, start, end int, replacement string) string {
	return replacementPatternRE.ReplaceAllStringFunc(replacement, func(token string) string {
		switch token[1] {
		case '$':
			return "$"
		case '&':
			return s[start:end]
		case '`':
			return s[:start]
		default:
			return s[end:]
		}
	})
}

// Repeat lowers `String.prototype.repeat(n)` (#1448 Tier B): the
// receiver concatenated n times. JS throws RangeError for a negative
// count and `strings.Repeat` panics, so a negative count clamps to the
// empty string — SSR templates degrade rather than crash the render.
// A zero count is the empty string (JS parity).
func Repeat(recv any, count any) string {
	s := String(recv)
	n := integerArg(count)
	if n <= 0 {
		return ""
	}
	return strings.Repeat(s, n)
}

// padTo lowers the shared body of `String.prototype.padStart` /
// `padEnd` (#1448 Tier B): pad `s` to `target` code points using `pad`
// repeated and truncated to fill, prepended (atStart) or appended.
// Length is measured in runes (not bytes) so the result matches the
// Perl `bf->pad_*` helpers — this diverges from JS's UTF-16-unit length
// only for astral-plane input. An empty pad, or a receiver already at
// least `target` long, returns `s` unchanged (JS parity).
func padTo(s string, target int, pad string, atStart bool) string {
	if pad == "" {
		return s
	}
	sLen := utf8.RuneCountInString(s)
	if sLen >= target {
		return s
	}
	need := target - sLen
	padRunes := []rune(pad)
	fill := make([]rune, 0, need)
	for len(fill) < need {
		for _, r := range padRunes {
			if len(fill) >= need {
				break
			}
			fill = append(fill, r)
		}
	}
	if atStart {
		return string(fill) + s
	}
	return s + string(fill)
}

// PadStart lowers `String.prototype.padStart(target, pad?)` (#1448 Tier
// B). The pad string defaults to a single space when omitted or
// `undefined`; any other pad is its ToString (`null` pads with "null").
func PadStart(recv any, target any, pad ...any) string {
	return padTo(String(recv), integerArg(target), padString(pad), true)
}

// PadEnd lowers `String.prototype.padEnd(target, pad?)` (#1448 Tier B).
func PadEnd(recv any, target any, pad ...any) string {
	return padTo(String(recv), integerArg(target), padString(pad), false)
}

// padString is the pad argument of PadStart / PadEnd: " " when it is
// omitted or `undefined`, its ToString otherwise.
func padString(pad []any) string {
	if len(pad) == 0 || isUndefined(pad[0]) {
		return " "
	}
	return evalToString(pad[0])
}

// Join concatenates elements of a slice with sep. Accepts both
// reflect.Slice (the common case — `bf_arr` and `bf_filter_truthy`
// both return `[]any`) AND reflect.Array (fixed-size Go arrays like
// `[3]string{...}`), mirroring JS `Array.prototype.join` which
// doesn't distinguish between the two. Pre-fix this returned "" for
// fixed-size arrays passed through template data (Copilot review on
// #1445).
//
// The separator is JS's: `undefined` (an omitted argument) is ",", and any
// other value is its ToString (`null` joins with "null").
func Join(items any, sep any) string {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return ""
	}
	separator := ","
	if !isUndefined(sep) {
		separator = evalToString(sep)
	}

	parts := make([]string, v.Len())
	for i := 0; i < v.Len(); i++ {
		parts[i] = toString(v.Index(i).Interface())
	}
	return strings.Join(parts, separator)
}

// Ternary returns a when cond is true, else b — the pipeline-position
// counterpart of a template {{if}} action. Go templates have no
// expression-level conditional, so a conditional value sitting in
// ARGUMENT position (a lowering-node helper arg, e.g. the #2324 union
// stage's locale→pattern ternary) cannot be emitted as an {{if}}
// fragment; the adapter renders it as `(bf_ternary <cond> <a> <b>)`
// instead. Both branches are evaluated (function-call semantics) —
// fine for the value shapes the emitter feeds it, wrong for anything
// with side effects, which template values never have.
func Ternary(cond bool, a, b any) any {
	if cond {
		return a
	}
	return b
}

// Text is the text and attribute sink for a value whose Go type the
// compiler cannot pin down: a float64 (any TS `number` field) is spelled
// as JS `String(n)` does (`1500000`, not `fmt`'s `1.5e+06`), and every
// other value is returned unchanged, so html/template prints it exactly as
// it would print the bare value (a `template.HTML` stays trusted markup, a
// nil stays nil, a string is escaped as before). A typed nil slice, map or
// pointer is JS null too, which renders nothing, as an untyped nil does
// (html/template would print it as `[]` / `map[]`).
func Text(v any) any {
	switch n := v.(type) {
	case float64:
		return numberString(n)
	case float32:
		return numberString(float64(n))
	}
	if v != nil && isNull(v) {
		return nil
	}
	return v
}

// Display is a JSX text child's value: JSX renders nothing for a boolean
// (#3824 step 5). Any other value is returned unchanged for the text sink.
func Display(v any) any {
	if _, ok := v.(bool); ok {
		return ""
	}
	return v
}

// ChildText is the text of a JSX child whose value is or may be an array:
// its items one after another, nested arrays flattened, each printed as a
// child on its own (nothing for null, undefined, a boolean or an object). Any
// other value goes to the text sink as Text(Display(v)) does, and a nullish
// one prints nothing. Markup among the items (a captured slot, a
// template.HTML) stays markup.
func ChildText(v any) any {
	v = jsValue(v)
	if isNullish(v) {
		return ""
	}
	list := reflect.ValueOf(v)
	if !isChildList(list) {
		return Text(Display(v))
	}
	items := childItems(list, nil)
	markup := false
	for _, item := range items {
		if _, ok := item.(template.HTML); ok {
			markup = true
		}
	}
	var out strings.Builder
	for _, item := range items {
		if html, ok := item.(template.HTML); ok {
			out.WriteString(string(html))
		} else if markup {
			out.WriteString(template.HTMLEscapeString(String(item)))
		} else {
			out.WriteString(String(item))
		}
	}
	if markup {
		return template.HTML(out.String())
	}
	return out.String()
}

func isChildList(v reflect.Value) bool { return v.Kind() == reflect.Slice || v.Kind() == reflect.Array }

// childItems appends the values a JSX array child prints to out, nested
// arrays flattened. A non-nil pointer reads through to its pointee.
func childItems(list reflect.Value, out []any) []any {
	for i := 0; i < list.Len(); i++ {
		item := jsValue(list.Index(i).Interface())
		if isNullish(item) {
			continue
		}
		rv := reflect.ValueOf(item)
		if rv.Kind() == reflect.Ptr {
			rv = rv.Elem()
			item = rv.Interface()
		}
		switch rv.Kind() {
		case reflect.Slice, reflect.Array:
			out = childItems(rv, out)
		case reflect.Bool, reflect.Map, reflect.Struct:
		default:
			out = append(out, item)
		}
	}
	return out
}

// String returns the string form of v. Mirrors JS `String(v)` for
// numeric values using JS's decimal/exponent thresholds. Other non-nil
// values retain their existing `fmt.Sprintf("%v", ...)` behavior. Diverges on
// nil: JS `String(null)` is "null", but the template path renders
// `nil` as the empty string here so an unset prop doesn't surface
// as a literal "null"/"undefined" in user-facing HTML. Document the
// divergence explicitly so callers don't rely on JS-exact parity.
func String(v any) string {
	// A typed nil slice, map or pointer is nil too.
	if v == nil || isNull(v) {
		return ""
	}
	if number, ok := v.(float64); ok {
		return numberString(number)
	}
	return fmt.Sprintf("%v", v)
}

// numberString owns float-to-text conversion for both template String and
// arithmetic/string helpers. JS uses decimal notation in [1e-6, 1e21),
// unlike Go's default %v, and never pads an exponent with leading zeroes.
func numberString(number float64) string {
	if math.IsNaN(number) {
		return "NaN"
	}
	if math.IsInf(number, 1) {
		return "Infinity"
	}
	if math.IsInf(number, -1) {
		return "-Infinity"
	}
	if number == 0 {
		return "0"
	}
	abs := math.Abs(number)
	if abs >= 1e-6 && abs < 1e21 {
		return strconv.FormatFloat(number, 'f', -1, 64)
	}
	text := strconv.FormatFloat(number, 'e', -1, 64)
	parts := strings.SplitN(text, "e", 2)
	exponent, _ := strconv.Atoi(parts[1])
	return parts[0] + fmt.Sprintf("e%+d", exponent)
}

// RawHTML marks a value as trusted, pre-formatted HTML so html/template's
// contextual escaper emits it verbatim instead of escaping it. It is the SSR
// half of a dynamic `dangerouslySetInnerHTML={{ __html: expr }}` (#2319) —
// the one raw-output sink Go lacks as bare template syntax, the counterpart
// to Blade `{!! !!}`, ERB `<%= %>`, Jinja/MiniJinja `| safe`, Twig `| raw`,
// Mojolicious `<%== %>`, and Xslate `mark_raw`. The caller owns the value's
// safety (React's "dangerously" contract); a nil value renders "".
func RawHTML(v any) template.HTML {
	return template.HTML(String(v))
}

// JSON returns the JSON encoding of v as a string. Mirrors
// JS `JSON.stringify(v)` for the V1 single-arg shape (no `replacer`
// or `space`). Object key order is determined by Go's `encoding/json`
// (alphabetical for maps, declaration order for structs) — the
// #1187 contract requires value-compat, not order-compat.
//
// NaN / ±Inf are written as `null`, as JS's `JSON.stringify(NaN)` and
// `JSON.stringify([-Infinity])` do, where Go's `encoding/json` rejects
// them with `UnsupportedValueError` (#3787). They are replaced at the top
// level and inside slices and string-keyed maps (`bf_arr` rows, decoded
// props); a NaN/Inf held in a struct field still surfaces an error.
// Finite numbers already take JS's spelling: `encoding/json` writes a
// float64 as ES6 Number::toString does (`-2`, `-4e-8`, `-4e+21`).
//
// JS `undefined` follows `JSON.stringify` too (spec/js-undefined-value.md,
// decision 5): an object member holding Undefined (or an absent Opt) is
// dropped, an array element holding it is written as `null`, and a
// top-level Undefined gives no string: JSON returns Undefined itself, which
// prints as the empty string.
//
// Returns the marshal error so a `template.Execute` call fails
// loudly on cycles / unsupported values rather than silently
// producing `""` and reintroducing the SSR data-loss class
// #1187 was filed against. Go's text/template treats a non-nil
// error return from a func as an execution failure.
func JSON(v any) (any, error) {
	if isUndefined(jsValue(v)) {
		return Undefined, nil
	}
	b, err := marshalJS(v)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// marshalJS is `JSON.stringify` of v as bytes: the JSON helper's encoding,
// shared with the bf-p hydration payload. A top-level Undefined encodes as
// `null`; JSON tells it apart first.
func marshalJS(v any) ([]byte, error) {
	prepared, err := nullNonFinite(v, nil)
	if err != nil {
		return nil, err
	}
	b, err := json.Marshal(prepared)
	if err != nil {
		return nil, err
	}
	return unsignJSONZeros(b), nil
}

// containerID identifies a map or slice on the walk's current path: its
// data pointer, plus the length for a slice (as `encoding/json` does), so
// a slice and a sub-slice sharing a backing array are told apart.
type containerID struct {
	ptr uintptr
	len int
	typ reflect.Type // a pointer's type; nil for a map or slice
}

// nullNonFinite returns v with every NaN / ±Inf float replaced by nil,
// at any depth of a slice, a string-keyed map or a struct, and JS `undefined` laid
// out as `JSON.stringify` does: an Opt reads as its JS value, a map entry
// holding Undefined is dropped, and a slice element holding it becomes nil.
// A slice or map is copied (as []any / map[string]any) only when it can
// hold a float, an interface or an Opt and does not marshal itself; v
// itself is never mutated. path holds the
// containers being walked: one met again on its own path is a cycle,
// reported with `encoding/json`'s own error instead of recursing until
// the stack overflows. A container reached twice on different paths is
// not a cycle.
//
// A struct, a pointer, and a slice or map whose element type is one of
// them go to the encoder as they are, unless a non-finite float sits
// inside (holdsNonFinite), which the encoder refuses. Only then is the
// value rebuilt, so every value the encoder accepts is still written by
// the encoder alone.
func nullNonFinite(v any, path map[containerID]bool) (any, error) {
	v = jsValue(v)
	if isUndefined(v) {
		return nil, nil
	}
	if _, ok := v.(json.Marshaler); ok {
		return v, nil // the type spells itself
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Float32, reflect.Float64:
		if f := rv.Float(); math.IsNaN(f) || math.IsInf(f, 0) {
			return nil, nil
		}
	case reflect.Slice, reflect.Array:
		if rv.Kind() == reflect.Slice && (rv.IsNil() || rv.Type().Elem().Kind() == reflect.Uint8) {
			return v, nil // nil encodes as `null`, []byte as a base64 string
		}
		if !holdsFloat(rv.Type().Elem()) && !holdsNonFinite(rv, map[containerID]bool{}) {
			return v, nil
		}
		return nullNonFiniteElems(rv, path)
	case reflect.Map:
		if rv.IsNil() || rv.Type().Key().Kind() != reflect.String {
			return v, nil
		}
		if !holdsFloat(rv.Type().Elem()) && !holdsNonFinite(rv, map[containerID]bool{}) {
			return v, nil
		}
		return nullNonFiniteEntries(rv, path)
	case reflect.Pointer:
		if rv.IsNil() || !holdsNonFinite(rv, map[containerID]bool{}) {
			return v, nil
		}
		id := pointerID(rv)
		if path[id] {
			return nil, &json.UnsupportedValueError{Value: rv, Str: fmt.Sprintf("encountered a cycle via %s", rv.Type())}
		}
		if path == nil {
			path = map[containerID]bool{}
		}
		path[id] = true
		defer delete(path, id)
		switch elem := rv.Elem(); elem.Kind() {
		case reflect.Struct:
			return nullNonFiniteFields(elem, path)
		case reflect.Array:
			return nullNonFiniteElems(elem, path) // its elements stay addressable
		}
		return nullNonFinite(rv.Elem().Interface(), path)
	case reflect.Struct:
		if !holdsNonFinite(rv, map[containerID]bool{}) {
			return v, nil
		}
		return nullNonFiniteFields(rv, path)
	}
	return v, nil
}

// pointerID identifies a pointer on a walk's path. Its length is -1, which
// no slice has, so a pointer to an array and a slice of that array differ.
// Its type tells a struct from its own first field, which share an address.
func pointerID(rv reflect.Value) containerID {
	return containerID{ptr: rv.Pointer(), len: -1, typ: rv.Type()}
}

var (
	jsonMarshalerType = reflect.TypeOf((*json.Marshaler)(nil)).Elem()
	textMarshalerType = reflect.TypeOf((*encoding.TextMarshaler)(nil)).Elem()
	anyType           = reflect.TypeOf((*any)(nil)).Elem()
)

// marshalsItself reports whether `encoding/json` writes rv through its own
// MarshalJSON / MarshalText instead of looking into it. As the encoder
// does, it counts a pointer-receiver method when rv is addressable (a
// field of a struct behind a pointer, a slice element).
func marshalsItself(rv reflect.Value) bool {
	t := rv.Type()
	if t.Implements(jsonMarshalerType) || t.Implements(textMarshalerType) {
		return true
	}
	if !rv.CanAddr() {
		return false
	}
	pt := reflect.PointerTo(t)
	return pt.Implements(jsonMarshalerType) || pt.Implements(textMarshalerType)
}

// walkOperand is rv as the `any` nullNonFinite takes. Interface() copies
// the value, and the encoder calls a pointer-receiver marshaler only on a
// value it can address. So an addressable struct or array, and an addressable value
// whose pointer marshals, go as a pointer, which the encoder writes as the
// value itself.
func walkOperand(rv reflect.Value) any {
	if !rv.CanAddr() {
		return rv.Interface()
	}
	t := rv.Type()
	if t == undefinedType || t.Implements(jsValuerType) {
		return rv.Interface() // jsValue reads these by value
	}
	if rv.Kind() == reflect.Struct || rv.Kind() == reflect.Array || marshalsItself(rv) && rv.Kind() != reflect.Pointer && rv.Kind() != reflect.Interface {
		return rv.Addr().Interface()
	}
	return rv.Interface()
}

// holdsNonFinite reports whether `encoding/json` would meet a NaN / ±Inf
// float while writing rv: at any depth of a pointer, an interface, a slice,
// an array, a map or the fields of a struct it writes. A value that spells
// itself (a Marshaler) is not looked into. seen holds the pointers, maps
// and slices already visited, so a cyclic value ends.
func holdsNonFinite(rv reflect.Value, seen map[containerID]bool) bool {
	if !rv.IsValid() {
		return false
	}
	if marshalsItself(rv) {
		return false
	}
	switch rv.Kind() {
	case reflect.Float32, reflect.Float64:
		f := rv.Float()
		return math.IsNaN(f) || math.IsInf(f, 0)
	case reflect.Interface:
		return !rv.IsNil() && holdsNonFinite(rv.Elem(), seen)
	case reflect.Pointer, reflect.Map, reflect.Slice:
		if rv.IsNil() {
			return false
		}
		id := pointerID(rv)
		if rv.Kind() == reflect.Slice {
			id.len = rv.Len()
		}
		if seen[id] {
			return false
		}
		seen[id] = true
	}
	switch rv.Kind() {
	case reflect.Pointer:
		return holdsNonFinite(rv.Elem(), seen)
	case reflect.Slice, reflect.Array:
		if !canHoldFloat(rv.Type().Elem(), nil) {
			return false // a []string is not read element by element
		}
		for i := 0; i < rv.Len(); i++ {
			if holdsNonFinite(rv.Index(i), seen) {
				return true
			}
		}
	case reflect.Map:
		if !canHoldFloat(rv.Type().Elem(), nil) {
			return false
		}
		iter := rv.MapRange()
		for iter.Next() {
			if holdsNonFinite(iter.Value(), seen) {
				return true
			}
		}
	case reflect.Struct:
		t := rv.Type()
		for i := 0; i < t.NumField(); i++ {
			if sf := t.Field(i); jsonWritesField(sf) && holdsNonFinite(rv.Field(i), seen) {
				return true
			}
		}
	}
	return false
}

// canHoldFloat reports whether a value of type t can be or contain a
// float at any depth: the type-level answer holdsNonFinite asks before it
// reads the elements of a slice or map. seen holds the composite types
// (struct, pointer, slice, array, map) being walked, so a type that
// contains itself, directly or through another, ends.
func canHoldFloat(t reflect.Type, seen map[reflect.Type]bool) bool {
	switch t.Kind() {
	case reflect.Float32, reflect.Float64, reflect.Interface:
		return true
	case reflect.Pointer, reflect.Slice, reflect.Array, reflect.Map, reflect.Struct:
		if seen[t] {
			return false
		}
		if seen == nil {
			seen = map[reflect.Type]bool{}
		}
		seen[t] = true
	}
	switch t.Kind() {
	case reflect.Pointer, reflect.Slice, reflect.Array, reflect.Map:
		return canHoldFloat(t.Elem(), seen)
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if canHoldFloat(t.Field(i).Type, seen) {
				return true
			}
		}
	}
	return false
}

// jsonWritesField reports whether `encoding/json` writes the struct field:
// not one tagged `json:"-"`, and not an unexported one unless it is
// embedded (the exported fields of an embedded struct are promoted).
func jsonWritesField(sf reflect.StructField) bool {
	return sf.Tag.Get("json") != "-" && (sf.IsExported() || sf.Anonymous)
}

// nullNonFiniteFields returns the struct rv, which holds a non-finite
// float, as a struct the encoder accepts: the same fields in the same
// order under the same `json` tags, where each field holding such a float
// becomes an `any` field with the float (at any depth) replaced by nil.
// That field's tag keeps its name alone: `omitempty` would drop the `null`
// JS writes.
//
// A struct with an embedded field cannot be rebuilt this way (promotion
// follows the embedded type), so it is returned as it is and the encoder
// reports the float.
func nullNonFiniteFields(rv reflect.Value, path map[containerID]bool) (any, error) {
	t := rv.Type()
	fields := make([]reflect.StructField, 0, t.NumField())
	values := make([]reflect.Value, 0, t.NumField())
	for i := 0; i < t.NumField(); i++ {
		sf := t.Field(i)
		if sf.Anonymous {
			return rv.Interface(), nil
		}
		if !sf.IsExported() {
			continue // the encoder does not write it
		}
		field := reflect.StructField{Name: sf.Name, Type: sf.Type, Tag: sf.Tag}
		value := rv.Field(i)
		if jsonWritesField(sf) && holdsNonFinite(value, map[containerID]bool{}) {
			prepared, err := nullNonFinite(walkOperand(value), path)
			if err != nil {
				return nil, err
			}
			name, _, _ := strings.Cut(sf.Tag.Get("json"), ",")
			if name == "" {
				name = sf.Name
			}
			field.Type = anyType
			field.Tag = reflect.StructTag("json:" + strconv.Quote(name))
			value = reflect.ValueOf(prepared) // invalid for nil: the field stays nil
		}
		fields = append(fields, field)
		values = append(values, value)
	}
	out := reflect.New(reflect.StructOf(fields)).Elem()
	for i, value := range values {
		if value.IsValid() {
			out.Field(i).Set(value)
		}
	}
	if rv.CanAddr() {
		// The encoder could address the original's fields, so it can
		// address the copy's: a sibling's pointer-receiver marshaler runs.
		return out.Addr().Interface(), nil
	}
	return out.Interface(), nil
}

// enterContainer adds rv (a map or slice) to path, or reports the cycle
// when it is already there. An array has no identity and never cycles.
func enterContainer(rv reflect.Value, path map[containerID]bool) (containerID, map[containerID]bool, error) {
	if rv.Kind() == reflect.Array {
		return containerID{}, path, nil
	}
	id := containerID{ptr: rv.Pointer()}
	if rv.Kind() == reflect.Slice {
		id.len = rv.Len()
	}
	if path[id] {
		return id, path, &json.UnsupportedValueError{Value: rv, Str: fmt.Sprintf("encountered a cycle via %s", rv.Type())}
	}
	if path == nil {
		path = map[containerID]bool{}
	}
	path[id] = true
	return id, path, nil
}

func nullNonFiniteElems(rv reflect.Value, path map[containerID]bool) (any, error) {
	id, path, err := enterContainer(rv, path)
	if err != nil {
		return nil, err
	}
	defer delete(path, id)
	out := make([]any, rv.Len())
	for i := range out {
		if out[i], err = nullNonFinite(walkOperand(rv.Index(i)), path); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func nullNonFiniteEntries(rv reflect.Value, path map[containerID]bool) (any, error) {
	id, path, err := enterContainer(rv, path)
	if err != nil {
		return nil, err
	}
	defer delete(path, id)
	out := make(map[string]any, rv.Len())
	iter := rv.MapRange()
	for iter.Next() {
		val := jsValue(iter.Value().Interface())
		if isUndefined(val) {
			continue // JSON.stringify drops an `undefined` member
		}
		if out[iter.Key().String()], err = nullNonFinite(val, path); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// holdsFloat reports whether a value of type t can be or contain a value
// that nullNonFinite rewrites: a float, an Opt or Undefined (an interface may
// hold anything).
func holdsFloat(t reflect.Type) bool {
	return holdsFloatIn(t, nil)
}

func holdsFloatIn(t reflect.Type, seen map[reflect.Type]bool) bool {
	if t.Implements(jsValuerType) || t == undefinedType {
		return true
	}
	switch t.Kind() {
	case reflect.Float32, reflect.Float64, reflect.Interface:
		return true
	case reflect.Slice, reflect.Array, reflect.Map:
		// A container type met again on its own walk (`type A []B`,
		// `type B []A`) holds nothing but itself.
		if seen[t] {
			return false
		}
		if seen == nil {
			seen = map[reflect.Type]bool{}
		}
		seen[t] = true
		return holdsFloatIn(t.Elem(), seen)
	}
	return false
}

var (
	jsValuerType  = reflect.TypeOf((*jsValuer)(nil)).Elem()
	undefinedType = reflect.TypeOf(Undefined)
)

// unsignJSONZeros rewrites every `-0` number in encoded JSON to `0`, at
// any depth: JS `JSON.stringify(-0)` is `0` (and `[-0, 1]` is `[0,1]`),
// but `encoding/json` keeps the sign of a float64 negative zero (the `-0`
// that `Mod` gives for `-4 % 2`). It walks the encoder's own output, so a
// `-0` inside a string is skipped and `-0.5` keeps its sign. The bytes are
// rewritten in place since the result is never longer than the input.
func unsignJSONZeros(b []byte) []byte {
	if !bytes.Contains(b, []byte("-0")) {
		return b
	}
	out := b[:0]
	inString := false
	for i := 0; i < len(b); i++ {
		c := b[i]
		switch {
		case inString && c == '\\':
			// The escaped byte can't end the string; copy it with the
			// backslash.
			out = append(out, c, b[i+1])
			i++
			continue
		case c == '"':
			inString = !inString
		case !inString && c == '-' && isJSONZero(b[i+1:]):
			continue
		}
		out = append(out, c)
	}
	return out
}

// isJSONZero reports whether rest starts with the number `0` as a whole
// integer part with no fraction or exponent (`0`, not `0.5` or `0e1`).
func isJSONZero(rest []byte) bool {
	if len(rest) == 0 || rest[0] != '0' {
		return false
	}
	if len(rest) == 1 {
		return true
	}
	switch rest[1] {
	case '.', 'e', 'E':
		return false
	}
	return true
}

// Number coerces v to a float64. Mirrors JS `Number(v)` semantics:
// numeric / boolean inputs convert as expected; non-numeric strings
// and other unsupported shapes return `NaN` (matching JS rather
// than silently substituting 0, which would mis-shape downstream
// arithmetic and template-side comparisons). Templates that need
// a deterministic fallback should compose with the user-side
// default (e.g. `Number(props.x ?? 0)` in JSX).
func Number(v any) float64 {
	if v == nil {
		return math.NaN()
	}
	switch x := v.(type) {
	case float64:
		return x
	case float32:
		return float64(x)
	case int:
		return float64(x)
	case int32:
		return float64(x)
	case int64:
		return float64(x)
	case bool:
		if x {
			return 1
		}
		return 0
	case string:
		f, err := strconv.ParseFloat(x, 64)
		if err != nil {
			return math.NaN()
		}
		return f
	}
	return math.NaN()
}

// Floor returns the largest integer ≤ v as a float64. Mirrors JS
// `Math.floor`. The return type stays float64 so chained primitives
// (`bf_floor` then `bf_string`) line up with JS's number type.
func Floor(v any) float64 {
	return math.Floor(ToNumber(v))
}

// Abs returns the absolute value of v as a float64, mirroring JS
// `Math.abs`. #2168 math-methods.
func Abs(v any) float64 {
	return math.Abs(ToNumber(v))
}

// ToFixed formats v with exactly `digits` decimal places, mirroring JS
// `Number.prototype.toFixed`: the EXACT binary value is rounded, an exact
// midpoint goes away from zero (`(2.5).toFixed(0)` is "3", `(-2.5)` is "-3",
// `(0.015).toFixed(2)` is "0.01"), and a negative value keeps its sign even
// when it rounds to zero. Scaling by 10^digits first is not exact. #1897.
func ToFixed(v any, fractionDigits any) string {
	digits := integerArg(fractionDigits)
	if digits < 0 {
		digits = 0
	}
	n := Number(v)
	// JS toFixed returns the strings "NaN" / "Infinity" / "-Infinity" for
	// non-finite inputs; fmt would render "NaN"/"+Inf"/"-Inf".
	if math.IsNaN(n) {
		return "NaN"
	}
	if math.IsInf(n, 1) {
		return "Infinity"
	}
	if math.IsInf(n, -1) {
		return "-Infinity"
	}
	a := math.Abs(n)
	out := fmt.Sprintf("%.*f", digits, a)
	// fmt already rounds the exact value, but sends a midpoint to the even
	// digit. `a` is a midpoint when a*2^(digits+1) is an odd integer; then one
	// more decimal spells it exactly, ending in the 5 to drop.
	if math.Mod(a*math.Ldexp(1, digits+1), 2) == 1 {
		cut := fmt.Sprintf("%.*f", digits+1, a)
		cut = strings.TrimSuffix(cut[:len(cut)-1], ".")
		if last := cut[len(cut)-1]; last%2 == 0 {
			out = cut[:len(cut)-1] + string(rune(last+1))
		}
	}
	if n < 0 {
		return "-" + out
	}
	return out
}

// Ceil returns the smallest integer ≥ v as a float64. Mirrors JS
// `Math.ceil`.
func Ceil(v any) float64 {
	return math.Ceil(ToNumber(v))
}

// Round returns v rounded to the nearest integer as a float64.
// Mirrors JS `Math.round` (see jsRound).
func Round(v any) float64 {
	return jsRound(ToNumber(v))
}

// jsRound is JS `Math.round`: a half goes toward +Infinity (-2.5 → -2),
// unlike Go's `math.Round`, and a result of zero keeps the operand's sign
// (-0.4 → -0). The fraction is compared after `floor` because `n+0.5` is
// itself rounded: it turns 0.49999999999999994 into 1 and moves odd integers
// above 2^52. NaN and the infinities pass through.
func jsRound(n float64) float64 {
	r := math.Floor(n)
	if n-r >= 0.5 {
		r++
	}
	return math.Copysign(r, n)
}

// =============================================================================
// Array/Slice Operations
// =============================================================================

// Length lowers JS `.length`, matching JS semantics per receiver shape
// (#2255): a slice/array/map counts ELEMENTS (`reflect.Value.Len`, same as
// `Len` below), but a STRING counts UTF-16 CODE UNITS — JS
// `String.prototype.length` counts UTF-16 code units, not bytes (Go's
// native `len`) or codepoints. A codepoint outside the Basic Multilingual
// Plane (astral, U+10000-U+10FFFF — e.g. '👍') is a surrogate PAIR in
// UTF-16, so it counts as 2, not 1; `'日本語'` is 3 either way (BMP-only).
// Routed from the `.length` member lowering's generic (non-array,
// non-loop-slice) fallback — see `member()`'s `bf_length` call site.
func Length(v any) int {
	if v == nil {
		return 0
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Map:
		return rv.Len()
	case reflect.Slice, reflect.Array, reflect.Chan:
		return rv.Len()
	case reflect.String:
		n := 0
		for _, r := range rv.String() {
			if r > 0xFFFF {
				n += 2
			} else {
				n++
			}
		}
		return n
	default:
		return 0
	}
}

// LengthOf is the template-facing `.length` (`bf_length`). An object's
// `.length` is its own `length` property (`{ length: 3 }`), nil when it has
// none — not a count (#3447). Strings, slices and arrays read `Length`.
// Generated Go code that needs an `int` (a memo seed) calls `Length`.
func LengthOf(v any) any {
	rv := reflect.ValueOf(v)
	for rv.IsValid() && rv.Kind() == reflect.Pointer && !rv.IsNil() {
		rv = rv.Elem()
	}
	if rv.IsValid() && (rv.Kind() == reflect.Struct || (rv.Kind() == reflect.Map && rv.Type().Key().Kind() == reflect.String)) {
		return getFieldValue(v, "length")
	}
	return Length(v)
}

// IsValidElement lowers React/Hono-style `isValidElement(x)` — the "is this
// a renderable element (not plain text)?" predicate the `Slot` component's
// `asChild` pattern (#2266) uses to decide whether to merge props into a
// child ELEMENT (`children.tag`/`children.props`) or fall back to rendering
// `children` as-is. The JS runtime checks `'tag' in x && 'props' in x`; on
// Go SSR a passed-through JSX child is represented as pre-rendered markup
// (a plain string) OR — where a struct/map shape carrying `Tag`/`Props`
// (case-insensitively, mirroring `bf_get`'s field lookup) is available — an
// element-shaped value. A plain string/number/bool/nil is never a valid
// element, so `isValidElement` must NOT be lowered as bare truthiness
// (previously done via `renderConditionExpr`) — a truthy non-empty STRING
// child wrongly took the element-merge branch and panicked dereferencing
// `.Props` on a string (`can't evaluate field Props in type interface {}`).
func IsValidElement(v any) bool {
	rv := reflect.ValueOf(v)
	for rv.Kind() == reflect.Interface || rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return false
		}
		rv = rv.Elem()
	}
	switch rv.Kind() {
	case reflect.Map:
		hasTag, hasProps := false, false
		for _, k := range rv.MapKeys() {
			key := fmt.Sprintf("%v", k.Interface())
			if strings.EqualFold(key, "tag") {
				hasTag = true
			}
			if strings.EqualFold(key, "props") {
				hasProps = true
			}
		}
		return hasTag && hasProps
	case reflect.Struct:
		return fieldByFoldedName(rv, "tag").IsValid() && fieldByFoldedName(rv, "props").IsValid()
	default:
		return false
	}
}

// fieldByFoldedName finds a struct field by case-insensitive name match —
// shared by IsValidElement; mirrors getFieldValue's (bf_get) struct-branch
// lookup so the two case-tolerant field resolutions stay consistent.
func fieldByFoldedName(rv reflect.Value, name string) reflect.Value {
	t := rv.Type()
	for i := 0; i < t.NumField(); i++ {
		if strings.EqualFold(t.Field(i).Name, name) {
			return rv.Field(i)
		}
	}
	return reflect.Value{}
}

// Len returns the length of a slice, array, map, string, or channel.
// Returns 0 for nil or unsupported types.
func Len(v any) int {
	if v == nil {
		return 0
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Slice, reflect.Array, reflect.Map, reflect.String, reflect.Chan:
		return rv.Len()
	default:
		return 0
	}
}

// At lowers `Array.prototype.at(i)` and `String.prototype.at(i)` — the
// adapter can't tell the receivers apart at compile time, so this
// dispatches on `reflect.Kind()` like `Includes`. Negative indices count
// from the end (-1 is the last element); out of range is Undefined.
//
// A string receiver is indexed in UTF-16 code units, like JS (#3613):
// `"日本語".at(-1)` is "語" and `"a😀b".at(-1)` is "b" (the emoji is
// two units). When the index lands on half of a surrogate pair, JS
// returns a lone surrogate, which a Go string can't hold as valid
// UTF-8; the result is U+FFFD instead. That is observable before
// serialization — the two halves compare equal and concatenating them
// renders "\uFFFD\uFFFD" rather than the emoji — and is pinned as the
// `string-at-lone-surrogate` limitation.
func At(items any, at any) any {
	index := integerArg(at)
	v := reflect.ValueOf(items)
	if v.Kind() == reflect.String {
		units := utf16Units(v.String())
		if index < 0 {
			index += len(units)
		}
		if index < 0 || index >= len(units) {
			return Undefined
		}
		return string(utf16.Decode(units[index : index+1]))
	}
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return Undefined
	}

	length := v.Len()
	if length == 0 {
		return Undefined
	}

	// Handle negative indices
	if index < 0 {
		index = length + index
	}

	if index < 0 || index >= length {
		return Undefined
	}

	return v.Index(index).Interface()
}

// Includes returns true if items contains elem. Lowers both
// `Array.prototype.includes` and `String.prototype.includes` —
// the adapter can't disambiguate the receiver at compile time,
// so this helper dispatches at runtime on `reflect.Kind()`:
//
//   - slice/array receiver:  SameValueZero element search (matches
//     the evaluator's `evalSameValueZero`/`evalIncludes` in eval.go,
//     which back the serialized-callback path) — numeric types compare
//     by value across int/float64 the way JS's single "number" type
//     does, and NaN matches NaN (unlike `===`). This used to be
//     `reflect.DeepEqual`, which is type-strict (`int(2)` != `float64(2)`)
//     and never matches NaN to NaN; that diverged from the evaluator's
//     `.includes` and from JS itself, so it was unified here.
//   - string receiver:       strings.Contains substring search
//
// Anything else returns false (matches the JS semantic where
// `.includes` is only defined on Array / TypedArray / String).
func Includes(recv any, elem any) bool {
	v := reflect.ValueOf(recv)
	if v.Kind() == reflect.String {
		// JS `String.prototype.includes` accepts only string args;
		// non-string `elem` would TypeError in real JS but our
		// callers have lowered through `convertExpressionToGo`
		// where the arg type is whatever the template binds. Stringify
		// via fmt to keep the helper total.
		return strings.Contains(v.String(), evalToString(elem))
	}
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return false
	}
	for i := 0; i < v.Len(); i++ {
		if evalSameValueZero(v.Index(i).Interface(), elem) {
			return true
		}
	}
	return false
}

// IndexOf returns the 0-based position of the first item that
// DeepEquals `elem`, or -1 if not found. Lowers
// `Array.prototype.indexOf(x)` (#1448 Tier A). The existing
// `FindIndex` helper does struct-field equality (used by the
// higher-order `.find` lowering); this one does value equality
// against scalar / struct items so callers don't have to compose
// a synthetic predicate.
//
// A string receiver lowers `String.prototype.indexOf(search)` instead
// (#3613): the result is a UTF-16 code unit offset, like JS —
// `"日本語".indexOf("本")` is 1, not the byte offset 3, and
// `"a😀b".indexOf("b")` is 3, not the code point offset 2. The search
// value is stringified with `String`. (The two-argument `fromIndex`
// form is refused by the parser, so it never reaches this helper.)
//
// Any other receiver returns -1 (`.indexOf` is only defined on Array /
// TypedArray / String).
func IndexOf(items any, elem any) int {
	v := reflect.ValueOf(items)
	if v.Kind() == reflect.String {
		hay := utf16Units(v.String())
		needle := utf16Units(evalToString(elem))
		for i := 0; i+len(needle) <= len(hay); i++ {
			if hasUnitsAt(hay, needle, i) {
				return i
			}
		}
		return -1
	}
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return -1
	}
	for i := 0; i < v.Len(); i++ {
		if reflect.DeepEqual(v.Index(i).Interface(), elem) {
			return i
		}
	}
	return -1
}

// LastIndexOf returns the 0-based position of the last item that
// DeepEquals `elem`, or -1 if not found. Mirrors
// `Array.prototype.lastIndexOf(x)`. The reverse traversal is the
// only behavioural difference vs `IndexOf` — disambiguating a
// duplicated value's first vs last position is the canonical
// reason a JS author reaches for `lastIndexOf`.
//
// A string receiver lowers `String.prototype.lastIndexOf(search)` in
// UTF-16 code units, like `IndexOf` (#3613).
func LastIndexOf(items any, elem any) int {
	v := reflect.ValueOf(items)
	if v.Kind() == reflect.String {
		hay := utf16Units(v.String())
		needle := utf16Units(evalToString(elem))
		for i := len(hay) - len(needle); i >= 0; i-- {
			if hasUnitsAt(hay, needle, i) {
				return i
			}
		}
		return -1
	}
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return -1
	}
	for i := v.Len() - 1; i >= 0; i-- {
		if reflect.DeepEqual(v.Index(i).Interface(), elem) {
			return i
		}
	}
	return -1
}

// Concat merges two arrays (or slices) into a single `[]any`,
// preserving order: receiver elements first, then `other`'s.
// Lowers `Array.prototype.concat(other)` (#1448 Tier A). Non-array
// operands collapse to an empty source — matches the JS semantic
// where `.concat` on a non-Array reads it as a single element only
// if its `Symbol.isConcatSpreadable` is true; the template-language
// path doesn't have user objects with that flag, so treating
// non-arrays as empty is the conservative lowering. Variadic
// `.concat(a, b, c)` is out of scope here (parser gates to a single
// arg); the helper itself stays binary so a future variadic IR can
// fold via repeated calls without changing this signature.
func Concat(a, b any) []any {
	flatten := func(v reflect.Value) []any {
		if !v.IsValid() {
			return nil
		}
		if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
			return nil
		}
		out := make([]any, v.Len())
		for i := 0; i < v.Len(); i++ {
			out[i] = v.Index(i).Interface()
		}
		return out
	}
	left := flatten(reflect.ValueOf(a))
	right := flatten(reflect.ValueOf(b))
	return append(left, right...)
}

// clampSliceRange normalizes JS `.slice(start, end?)` bounds against a
// receiver of `length` elements (runes, for the string branch of
// `Slice` below; array elements, for the array branch) — shared so
// both branches clamp identically.
//
// JS-compat clamping:
//   - start < 0          → length + start  (e.g. -1 = last index)
//   - end < 0            → length + end
//   - start < 0 after clamp → 0
//   - end > length       → length
func clampSliceRange(length, start int, end []any) (int, int) {
	if start < 0 {
		start = length + start
	}
	if start < 0 {
		start = 0
	}
	if start > length {
		start = length
	}

	stop := length
	if len(end) > 0 && !isUndefined(end[0]) {
		stop = integerArg(end[0])
		if stop < 0 {
			stop = length + stop
		}
		if stop < 0 {
			stop = 0
		}
		if stop > length {
			stop = length
		}
	}
	return start, stop
}

// Slice carves out a sub-range from `items`. Lowers
// `Array.prototype.slice(start, end?)` (#1448 Tier A) AND
// `String.prototype.slice(start, end?)` (the `string-slice`
// divergence) — the adapter emits the same `bf_slice` call for both
// receiver shapes (it can't disambiguate string vs. array at compile
// time), so this helper dispatches at runtime on `reflect.Kind()`,
// mirroring `Includes` above. The variadic `end` arg lets Go
// template's call dispatcher pass either 2 or 3 arguments; an absent
// end means "to length".
//
// String length/positions are measured in runes, not UTF-16 code
// units — the same divergence boundary `padTo` already accepts
// (differs from JS only for astral-plane input). `start >= end`
// (after clamping) returns an empty result for either receiver.
//
// Any other receiver kind returns an empty `[]any`.
func Slice(items any, begin any, end ...any) any {
	v := reflect.ValueOf(items)
	start := integerArg(begin)

	if v.Kind() == reflect.String {
		runes := []rune(v.String())
		s, e := clampSliceRange(len(runes), start, end)
		if s >= e {
			return ""
		}
		return string(runes[s:e])
	}

	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return []any{}
	}
	s, e := clampSliceRange(v.Len(), start, end)
	if s >= e {
		return []any{}
	}
	out := make([]any, 0, e-s)
	for i := s; i < e; i++ {
		out = append(out, v.Index(i).Interface())
	}
	return out
}

// Reverse returns a new slice with `items`'s elements in reverse
// order. Lowers both `Array.prototype.reverse()` and
// `Array.prototype.toReversed()` (#1448 Tier A) — SSR templates
// render a snapshot, so JS's mutate-receiver vs return-new-array
// distinction has no template-level meaning, and the safer
// non-mutating shape is used uniformly.
//
// Non-array receivers return an empty `[]any`.
func Reverse(items any) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return []any{}
	}
	length := v.Len()
	out := make([]any, length)
	for i := 0; i < length; i++ {
		out[length-1-i] = v.Index(i).Interface()
	}
	return out
}

// Flat flattens nested slices/arrays `depth` levels deep. Lowers
// `Array.prototype.flat(depth?)` (#1448 Tier C). A `depth` of `-1` is the
// `Infinity` sentinel (flatten fully); `0` (or negative-from-JS, already
// normalised to 0 at compile time) returns a shallow copy. Non-array
// elements are kept as-is (JS only flattens nested arrays). A non-array
// receiver returns an empty `[]any`.
func Flat(items any, depth int) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return []any{}
	}
	out := make([]any, 0, v.Len())
	for i := 0; i < v.Len(); i++ {
		el := v.Index(i).Interface()
		ev := reflect.ValueOf(el)
		if depth != 0 && (ev.Kind() == reflect.Slice || ev.Kind() == reflect.Array) {
			// `-1` (Infinity) recurses unbounded; a finite depth spends one level.
			next := depth
			if depth > 0 {
				next = depth - 1
			}
			out = append(out, Flat(el, next)...)
		} else {
			out = append(out, el)
		}
	}
	return out
}

// FlatDynamicDepth coerces `depth` via JS's `ToIntegerOrInfinity` and
// flattens `items` that many levels. Lowers a DYNAMIC `.flat(depth)`
// (#2094) — one whose depth isn't a compile-time literal, so (unlike
// `Flat` above) the coercion happens here at render time instead of in the
// parser.
//
// This is a SEPARATE helper from `Flat`/`bf_flat` — NOT a drop-in
// replacement — because `Flat`'s `depth int` parameter treats `-1` as a
// compile-time SENTINEL meaning "flatten fully" (the parser's own
// normalisation of a literal `Infinity`). A genuinely dynamic depth value
// of `-1` means the JS-correct OPPOSITE: `Array.prototype.flat(-1)` never
// recurses (same as `.flat(0)`, a shallow copy), because
// `FlattenIntoArray` only recurses when `depth > 0`. Reusing `Flat`'s int
// contract for a raw dynamic value would silently invert that case, so
// this function coerces FIRST — mapping a real `+Infinity` / huge finite
// value to `Flat`'s own `-1` sentinel, and a real negative value to `0` —
// and only then delegates to `Flat`'s recursion.
//
// Coercion rules (JS `ToIntegerOrInfinity`, mirrored exactly; pinned by the
// `flat_dynamic` golden-vector cases in
// packages/adapter-tests/vectors/cases.ts):
//   - the value converts via `ToNumber` first (numeric string / bool /
//     number all coerce; see `flatDepthToFloat`);
//   - a NaN result (including a non-numeric string) → `0`;
//   - truncates toward zero (`2.7` → `2`);
//   - negative → `0`;
//   - `+Infinity` / a huge finite value → flattens fully.
func FlatDynamicDepth(items any, depth any) []any {
	return Flat(items, coerceFlatDepth(depth))
}

// coerceFlatDepth implements JS's `ToIntegerOrInfinity` for a dynamic
// `.flat(depth)` argument, returning an int in `Flat`'s own contract (`-1`
// = unbounded, `>= 0` = that many levels).
func coerceFlatDepth(depth any) int {
	// An `undefined` depth is the omitted argument's default, 1.
	if isUndefined(depth) {
		return 1
	}
	f, ok := flatDepthToFloat(depth)
	if !ok || math.IsNaN(f) {
		return 0
	}
	if math.IsInf(f, 1) {
		return -1 // Flat's "flatten fully" sentinel
	}
	if math.IsInf(f, -1) {
		return 0
	}
	trunc := math.Trunc(f)
	if trunc < 0 {
		return 0
	}
	// A huge finite depth behaves identically to "flatten fully" in
	// practice — real data bottoms out at its actual nesting depth long
	// before a counter this large would ever reach zero. Capping it here
	// avoids an absurd countdown without needing a second sentinel.
	if trunc > 1_000_000 {
		return -1
	}
	return int(trunc)
}

// flatDepthToFloat converts a dynamic `.flat(depth)` argument to a float64,
// mirroring JS's `ToNumber` across the value shapes a Go template data
// model can carry (every numeric kind, bool, numeric string). `ok` is
// false for a shape `ToNumber` can't coerce meaningfully (`nil`, or a
// non-numeric string) — `coerceFlatDepth` treats that the same as NaN
// (→ depth `0`), matching JS.
func flatDepthToFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case nil:
		return 0, false
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int8:
		return float64(n), true
	case int16:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case uint:
		return float64(n), true
	case uint8:
		return float64(n), true
	case uint16:
		return float64(n), true
	case uint32:
		return float64(n), true
	case uint64:
		return float64(n), true
	case bool:
		if n {
			return 1, true
		}
		return 0, true
	case string:
		s := strings.TrimSpace(n)
		if s == "" {
			return 0, true // JS: Number("") is 0
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return 0, false // not numeric → NaN path
		}
		return f, true
	default:
		return 0, false
	}
}

// FlatMap projects each element through a `self` / `field` projection and
// flattens the result one level. Lowers value-returning
// `Array.prototype.flatMap(fn)` for the field-projection catalogue
// (#1448 Tier C): `items.flatMap(i => i)` (self) and
// `items.flatMap(i => i.field)` (field). A projected non-array value is
// kept as-is (flatMap = map + flat(1)). Non-array receiver → empty.
func FlatMap(items any, keyKind, keyName string) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return []any{}
	}
	projected := make([]any, 0, v.Len())
	for i := 0; i < v.Len(); i++ {
		el := v.Index(i).Interface()
		if keyKind == "field" {
			projected = append(projected, getFieldValue(el, keyName))
		} else {
			projected = append(projected, el)
		}
	}
	return Flat(projected, 1)
}

// FlatMapTuple lowers an array-literal flatMap projection
// `items.flatMap(i => [i.a, i.b])` (#1448 Tier C). `specs` is a flat list
// of (kind, name) pairs, one per array-literal leaf: ("self", "") for the
// item itself, ("field", "<Name>") for a struct field. For each item it
// appends every leaf's value in order. Unlike the scalar `FlatMap`, the
// per-item array is flattened only one level (flat(1) removes the literal
// wrapper), so an array-valued leaf is appended verbatim rather than
// spread — which is exactly "append each leaf". Non-array receiver → empty.
func FlatMapTuple(items any, specs ...string) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return []any{}
	}
	out := make([]any, 0, v.Len())
	for i := 0; i < v.Len(); i++ {
		el := v.Index(i).Interface()
		for j := 0; j+1 < len(specs); j += 2 {
			if specs[j] == "field" {
				out = append(out, getFieldValue(el, specs[j+1]))
			} else {
				out = append(out, el)
			}
		}
	}
	return out
}

// First returns the first element of a slice, or Undefined if empty.
func First(items any) any {
	return At(items, 0)
}

// Last returns the last element of a slice, or Undefined if empty.
func Last(items any) any {
	return At(items, -1)
}

// Arr builds an []any from variadic args. Used to lower JS array
// literals like `[a, b]` for the registry Slot's
// `[className, childClass].filter(Boolean).join(' ')` shape (#1443) —
// Go templates have no array-literal syntax, so the codegen routes
// array-literal IR nodes through this helper.
func Arr(items ...any) []any {
	return items
}

// FilterTruthy returns a new slice containing only truthy items.
// Mirrors `arr.filter(Boolean)` semantics: drop nil, false, 0, "" — the
// same falsy set JavaScript's `Boolean(x)` recognises. Used to lower
// the registry Slot's class-merge pattern (#1443); generalising to
// arbitrary callable predicates would need the callee-resolution path
// blocked by #1389, so this stays Boolean-specific.
func FilterTruthy(items any) []any {
	v := reflect.ValueOf(items)
	if !v.IsValid() || (v.Kind() != reflect.Slice && v.Kind() != reflect.Array) {
		return nil
	}
	result := make([]any, 0, v.Len())
	for i := 0; i < v.Len(); i++ {
		raw := v.Index(i).Interface()
		if isTruthy(raw) {
			result = append(result, raw)
		}
	}
	return result
}

// Truthy is the exported form of isTruthy — JavaScript's `Boolean(x)`
// semantics. Callers:
//   - generated `NewXxxProps` code lowering a conditional inline-object
//     spread condition on an `interface{}` prop (whose runtime value may be
//     a string, number, bool, …), keeping the spread bag's inclusion test
//     faithful to JS rather than string-biased (#1752);
//   - the `bf_truthy` template FuncMap entry (#2335), which coerces a
//     `bf_ternary` test to a real bool when it isn't already a comparison /
//     negation (`Ternary`'s `cond` parameter is typed `bool`, unlike
//     `{{if}}`'s built-in truthiness). Uniform across string/number/bool/nil,
//     so a `bf_ternary` test on any prop type can't hit a `bool`-vs-`string`
//     comparison error the way a string-only `ne <value> ""` would; and
//   - every JS `!x` the adapter lowers, as `not (bf_truthy x)`: Go's
//     built-in `not` (and `{{if}}`) treat an EMPTY slice/map as false, where
//     JS treats `[]` / `{}` as true.
func Truthy(v any) bool { return isTruthy(v) }

// KeepTruthy boxes v for a value-position JS `l || r` (#3824): the
// one-element slice [v] when v is JS-truthy (isTruthy), an empty slice
// otherwise. The adapter lowers `l || r` to
// `index (or (bf_keep_truthy l) (bf_arr r)) 0`: Go's `or` reads a
// one-element slice as true and an empty one as false, so it stops at l's
// box exactly when JS returns l, evaluates r only otherwise (the short
// circuit), and `index … 0` unboxes the operand JS yields. Each operand
// appears once, so a chain of `||` grows linearly.
func KeepTruthy(v any) []any {
	if isTruthy(v) {
		return []any{v}
	}
	return []any{}
}

// KeepFalsy is KeepTruthy's twin for a value-position JS `l && r`: [v] when
// v is JS-falsy (JS `&&` returns l itself, e.g. `0 && x` is 0), an empty
// slice when v is truthy, so `or` moves on to r.
func KeepFalsy(v any) []any {
	if isTruthy(v) {
		return []any{}
	}
	return []any{v}
}

// KeepNonNil boxes v for a value-position JS `l ?? r` (#3824 step 7): the
// one-element slice [v] unless v is nil (an untyped nil, or a typed nil
// pointer / slice / map / interface / func / chan, as Nullish reads it),
// an empty slice otherwise. The adapter lowers `l ?? r` to
// `index (or (bf_keep_nonnil l) (bf_arr r)) 0`, so `or` stops at l's box
// whenever l is not nullish (a present `false` / `0` / `""` / NaN
// included, which Go's own `or` would skip), evaluates r only otherwise
// (the short circuit), and each operand appears once, so a `??` chain
// grows linearly.
func KeepNonNil(v any) []any {
	if isNullish(v) {
		return []any{}
	}
	return []any{v}
}

// isNilValue reports whether v is a Go nil: JS `null` / `undefined`.
func isNilValue(v any) bool {
	if v == nil {
		return true
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Ptr, reflect.Map, reflect.Slice, reflect.Interface, reflect.Func, reflect.Chan:
		return rv.IsNil()
	}
	return false
}

// isTruthy mirrors JavaScript's `Boolean(x)` — false / 0 / NaN / "" and
// null/undefined are falsy, everything else (including an EMPTY array or
// object) is truthy.
//
// JS has no typed nil, so the Go side reads every nil — an untyped nil, or
// a typed nil pointer / slice / map / interface / func / chan inside an
// `any` — as null/undefined: an optional prop the caller left out decodes
// to a nil slice, and must stay falsy. A non-nil EMPTY slice or map (`[]`,
// `{}` from the JSON props) is a real JS object and is truthy. The runtime
// helpers that build arrays keep that split by never returning a nil slice
// for a JS array result (see Filter). A non-nil pointer is the Go spelling
// of an optional value, so it reads through to its pointee.
func isTruthy(v any) bool {
	// A row's bf.Opt field read without bf_js is its JS value.
	v = jsValue(v)
	if v == nil {
		return false
	}
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return x != ""
	case int:
		return x != 0
	case float64:
		return x != 0 && !math.IsNaN(x)
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Pointer, reflect.Interface:
		if rv.IsNil() {
			return false
		}
		return isTruthy(rv.Elem().Interface())
	case reflect.Slice, reflect.Map, reflect.Func, reflect.Chan:
		return !rv.IsNil()
	case reflect.Bool:
		return rv.Bool()
	case reflect.String:
		return rv.Len() > 0
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return rv.Int() != 0
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return rv.Uint() != 0
	case reflect.Float32, reflect.Float64:
		// JS `Boolean(NaN)` is false regardless of float width (Copilot
		// review on #1445: the float32 arm once skipped the IsNaN check).
		f := rv.Float()
		return f != 0 && !math.IsNaN(f)
	}
	return true
}

// =============================================================================
// Higher-order Array Methods
// =============================================================================

// fieldValue projects item.field for the higher-order predicate
// helpers. The field name arrives in JS casing; structs resolve via
// the capitalized Go convention (FieldByName inside getFieldValue),
// maps via getFieldValue's case-variant lookup — the same dual
// support Sort/Reduce gained in #1487, extended here so JSON-decoded
// data (map items) participates instead of being silently skipped.
// nil-safe: missing fields and nil items project to nil.
func fieldValue(item any, field string) any {
	if _, ok := item.(SourceMap); ok {
		return getFieldValue(item, field)
	}
	return getFieldValue(item, capitalize(field))
}

// Every returns true if every item's field is truthy under JS
// `Boolean(item.field)` semantics. Mirrors JavaScript's
// Array.prototype.every(item => item.field) — including being
// vacuously true for an empty receiver.
func Every(items any, field string) bool {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return false
	}
	for i := 0; i < v.Len(); i++ {
		if !isTruthy(fieldValue(v.Index(i).Interface(), field)) {
			return false
		}
	}
	return true
}

// SomeField returns true if at least one item's field is truthy. Mirrors
// JavaScript's Array.prototype.some(item => item.field).
func SomeField(items any, field string) bool {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return false
	}
	for i := 0; i < v.Len(); i++ {
		if isTruthy(fieldValue(v.Index(i).Interface(), field)) {
			return true
		}
	}
	return false
}

// Filter returns items where item.field == value.
// Mirrors JavaScript's Array.prototype.filter(item => item.field === value).
// Returns []any to allow chaining with other bf_* functions.
func Filter(items any, field string, value any) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return nil
	}
	// Non-nil even when nothing matches: JS `filter` always returns an
	// array, and isTruthy reads a nil slice as null/undefined.
	result := []any{}
	for i := 0; i < v.Len(); i++ {
		item := v.Index(i).Interface()
		if reflect.DeepEqual(fieldValue(item, field), value) {
			result = append(result, item)
		}
	}
	return result
}

// Find returns the first item where item.field == value, or Undefined if not
// found.
// Mirrors JavaScript's Array.prototype.find(item => item.field === value).
func Find(items any, field string, value any) any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return Undefined
	}
	for i := 0; i < v.Len(); i++ {
		item := v.Index(i).Interface()
		if reflect.DeepEqual(fieldValue(item, field), value) {
			return item
		}
	}
	return Undefined
}

// FindIndex returns the index of the first item where item.field == value, or -1.
// Mirrors JavaScript's Array.prototype.findIndex(item => item.field === value).
func FindIndex(items any, field string, value any) int {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return -1
	}
	for i := 0; i < v.Len(); i++ {
		if reflect.DeepEqual(fieldValue(v.Index(i).Interface(), field), value) {
			return i
		}
	}
	return -1
}

// FindLast returns the last item where item.field == value, or Undefined if
// not found.
// Mirrors JavaScript's Array.prototype.findLast(item => item.field === value).
func FindLast(items any, field string, value any) any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return Undefined
	}
	for i := v.Len() - 1; i >= 0; i-- {
		item := v.Index(i).Interface()
		if reflect.DeepEqual(fieldValue(item, field), value) {
			return item
		}
	}
	return Undefined
}

// FindLastIndex returns the index of the last item where item.field == value, or -1.
// Mirrors JavaScript's Array.prototype.findLastIndex(item => item.field === value).
func FindLastIndex(items any, field string, value any) int {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return -1
	}
	for i := v.Len() - 1; i >= 0; i-- {
		if reflect.DeepEqual(fieldValue(v.Index(i).Interface(), field), value) {
			return i
		}
	}
	return -1
}

// sortKeySpec is one parsed comparison key. A simple comparator has
// one; a `||`-chained multi-key comparator has several, applied in
// order as tie-breakers.
type sortKeySpec struct {
	kind        string // "self" | "field"
	name        string // capitalised field name, or "" for "self"
	compareType string // "numeric" | "string" | "auto"
	direction   string // "asc" | "desc"
}

// Sort returns a new stable-sorted slice. Lowers
// `Array.prototype.sort` / `Array.prototype.toSorted` (#1448 Tier B).
// Non-mutating — JS's mutate-vs-new distinction is moot in SSR
// template context (templates render a snapshot).
//
// Call shape (the compiler emits one 4-string group per key):
//
//	bf_sort <items> (<keyKind> <keyName> <compareType> <direction>)+
//
//	keyKind:      "self" | "field"
//	keyName:      "" when keyKind == "self"; capitalised struct field
//	              name (e.g. "Price") otherwise
//	compareType:  "numeric" | "string" | "auto"
//	direction:    "asc" | "desc"
//
// The groups cover the accepted comparator catalogue: `a.f - b.f`,
// `a - b`, `a[.f].localeCompare(b[.f])`, and relational-ternary keys
// (`a.f > b.f ? 1 : -1` → "auto"), each `||`-chainable for multi-key
// tie-breaks. Anything outside refuses at compile time (BF101 from the
// JSX compiler) and never reaches this helper.
//
// "auto" compares numerically when both projected keys parse as
// numbers, else lexically — mirroring the Perl `bf->sort` helper's
// `looks_like_number` rule so the two template adapters stay
// byte-equal. This diverges from JS `<`/`>` only for numeric strings.
//
// A future `nulls` knob can extend the per-key group without rewriting
// existing call sites — each key already projects before comparing.
func Sort(items any, spec ...string) []any {
	v := reflect.ValueOf(items)
	if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
		return nil
	}

	length := v.Len()
	if length == 0 {
		return []any{}
	}

	// Copy into a fresh []any so the sort is non-mutating regardless
	// of whether the receiver is `[]T` or `[]any`. JS sorts every
	// `undefined` element to the end without comparing it.
	result := make([]any, length)
	for i := 0; i < length; i++ {
		result[i] = v.Index(i).Interface()
	}
	result, tail := splitUndefined(result)

	keys := parseSortSpec(spec)
	sort.SliceStable(result, func(i, j int) bool {
		for _, k := range keys {
			ki := projectSortKey(result[i], k.kind, k.name)
			kj := projectSortKey(result[j], k.kind, k.name)
			c := compareSortKey(ki, kj, k.compareType)
			if c == 0 {
				continue // tie on this key — fall through to the next
			}
			if k.direction == "desc" {
				return c > 0
			}
			return c < 0
		}
		return false
	})

	return append(result, tail...)
}

// parseSortSpec chunks the variadic operand list into 4-string key
// groups. A trailing partial group (malformed emit) is ignored rather
// than panicking — defensive, mirroring the helper's nil-safe stance.
func parseSortSpec(spec []string) []sortKeySpec {
	var keys []sortKeySpec
	for i := 0; i+3 < len(spec); i += 4 {
		keys = append(keys, sortKeySpec{
			kind:        spec[i],
			name:        spec[i+1],
			compareType: spec[i+2],
			direction:   spec[i+3],
		})
	}
	return keys
}

// compareSortKey returns -1 / 0 / 1 for two projected keys under the
// given compare type (ascending orientation; the caller flips for
// "desc"). "string" stringifies both (nil → "", matching the
// documented `bf->string(undef) === ""` divergence). "auto" compares
// numerically when both parse as numbers, else lexically.
func compareSortKey(ki, kj any, compareType string) int {
	switch compareType {
	case "string":
		return strings.Compare(toString(ki), toString(kj))
	case "auto":
		ni, okI := toFloat64WithOK(ki)
		nj, okJ := toFloat64WithOK(kj)
		if okI && okJ {
			return cmpFloat(ni, nj)
		}
		return strings.Compare(toString(ki), toString(kj))
	default: // numeric
		return cmpFloat(toFloat64(ki), toFloat64(kj))
	}
}

func cmpFloat(a, b float64) int {
	if a < b {
		return -1
	}
	if a > b {
		return 1
	}
	return 0
}

// toFloat64WithOK reports a value's numeric float and whether it is
// number-like. Genuine numeric kinds always qualify; strings qualify
// when they parse as a float (so the "auto" compare path matches the
// Perl `looks_like_number` rule). Everything else is non-numeric.
func toFloat64WithOK(v any) (float64, bool) {
	switch n := v.(type) {
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		return toFloat64(v), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
		if err != nil {
			return 0, false
		}
		return f, true
	default:
		return 0, false
	}
}

// projectSortKey reduces an item to the value the comparator
// actually compares. For `keyKind == "field"` it reads the named
// struct field; for `keyKind == "self"` (primitive arrays) it
// returns the item unchanged.
func projectSortKey(item any, keyKind, keyName string) any {
	if keyKind == "field" {
		return getFieldValue(item, keyName)
	}
	return item
}

// getFieldValue extracts a struct field, map entry, or slice/array/string
// element using reflection, dispatching on the RUNTIME kind of `item`
// rather than a compile-time guess about `field`'s shape (#2491: a
// dynamic-key element access on a loop row, `tone[k]`, is only known to
// be string- or number-shaped at execution time — routing it through a
// single runtime-polymorphic accessor, mirroring Jinja/minijinja `[]`
// and Blade's `data_get()`, replaces the compile-time either/or guess
// that broke for one shape or the other). For map/struct receivers it
// falls back to case-variant lookup so JSON-decoded user data
// (`map[string]any{"price": 30}`) and PascalCase-emitted test data both
// resolve under a single key name. (#1487) `field` is `any` (not
// `string`) precisely so a genuine numeric index (`bf_get $arr $i`,
// e.g. `selected()[index]`) round-trips as an int rather than being
// forced through a string conversion — this is a strict superset of the
// `index` builtin, not a replacement that narrows numeric-index support.
func getFieldValue(item any, field any) any {
	return readValue(item, field, retryAllCases)
}

// mapKeyRetry selects which spellings of a key a map lookup tries after
// the exact key.
type mapKeyRetry int

// SourceMap carries a settled JS object's source keys through boxed values
// and callback evaluation.
type SourceMap map[string]any

var sourceMapType = reflect.TypeFor[SourceMap]()

const (
	// retryGoField also tries the Go field spelling of a JS key
	// (`a` → `A`): a row without a named Go struct is a map keyed by Go
	// field names (goFieldNameForKey), so the JS key `a` has to reach the
	// map key `A`, as `{{.A}}` does.
	retryGoField mapKeyRetry = iota
	// retryAllCases also tries the decapitalised and all-lowercase key, for
	// the projections that pass an already-capitalised field name
	// (`bf_sort` / `fieldValue`) against a JS-keyed map.
	retryAllCases
)

// Has reports whether the string-keyed map m holds key (JS `key in m` for a
// props bag); false for anything else.
func Has(m any, key string) bool {
	rv := reflect.ValueOf(m)
	if rv.Kind() != reflect.Map || rv.Type().Key().Kind() != reflect.String {
		return false
	}
	return rv.MapIndex(reflect.ValueOf(key).Convert(rv.Type().Key())).IsValid()
}

// JSValue is v as a JS value: an Opt as its V(), anything else as it is.
func JSValue(v any) any { return jsValue(v) }

// Iter is what `{{range}}` iterates for v, a JS value: nothing for `null` or
// `undefined` (`items?.map(...)`), v otherwise. A range over Undefined itself
// fails: it is a typed nil, not a collection.
func Iter(v any) any {
	v = jsValue(v)
	if isNullish(v) {
		return nil
	}
	return v
}

// GetOpt is JS `o?.[k]` / `o?.k`: Undefined when o is nullish, the index
// read otherwise.
func GetOpt(item any, field any) any {
	if isNullish(item) {
		return Undefined
	}
	return indexValue(item, field)
}

// indexValue is JS `obj[key]`, the template helper `bf_get` and the
// callback evaluator's index read (spec/js-primitive-semantics.md,
// "ToPropertyKey and index read"). It is getFieldValue except that a map
// never lowers the key: `{"id": 1}["ID"]` is undefined in JS, so only the
// exact key and its Go field spelling are tried. A generated struct keeps
// its exported-field match, since a JS `id` has to reach the Go field
// `Id` / `ID`.
func indexValue(item any, field any) any {
	return readValue(item, field, retryGoField)
}

// readValue is getFieldValue / indexValue; retry selects the key
// spellings a map lookup tries.
func readValue(item any, field any, retry mapKeyRetry) any {
	v := reflect.ValueOf(item)
	// Defensive IsNil guards mirror `SpreadAttrs` — keeps the helper
	// safe against typed-nil pointer / nil-interface items inside a
	// `[]any` so a single bad row doesn't crash the whole sort.
	if v.Kind() == reflect.Interface {
		if v.IsNil() {
			return Undefined
		}
		v = v.Elem()
	}
	if v.Kind() == reflect.Ptr {
		if v.IsNil() {
			return Undefined
		}
		v = v.Elem()
	}

	if v.Kind() == reflect.Slice || v.Kind() == reflect.Array {
		idx, ok := fieldAsIndex(field)
		if !ok || idx < 0 || idx >= v.Len() {
			return Undefined
		}
		return v.Index(idx).Interface()
	}

	if v.Kind() == reflect.String {
		// JS reads one UTF-16 code unit (`'a😀b'[3]` is `'b'`). A lone
		// surrogate cannot be carried by a Go string and reads as U+FFFD
		// (spec/js-primitive-semantics.md, "Out of scope").
		idx, ok := fieldAsIndex(field)
		if !ok {
			return Undefined
		}
		units := utf16.Encode([]rune(v.String()))
		if idx < 0 || idx >= len(units) {
			return Undefined
		}
		return string(utf16.Decode(units[idx : idx+1]))
	}

	// A map or struct reads its own key by JS ToPropertyKey: `o[1]` reads
	// `o["1"]`, `o[null]` reads `o["null"]`, `o[true]` reads `o["true"]`.
	fieldStr := propertyKey(field)

	if v.Kind() == reflect.Map {
		if v.Type() == sourceMapType {
			return exactMapValue(v, fieldStr)
		}
		return mapValue(v, fieldStr, retry)
	}

	if v.Kind() != reflect.Struct {
		return Undefined
	}

	fieldVal := v.FieldByName(fieldStr)
	if !fieldVal.IsValid() {
		// Generated row structs retain the source key in their JSON tag,
		// including keys that cannot be spelled as a Go field identifier.
		for i := 0; i < v.NumField(); i++ {
			field := v.Type().Field(i)
			tag := strings.Split(field.Tag.Get("json"), ",")[0]
			if field.PkgPath == "" && tag != "" && tag != "-" && tag == fieldStr {
				return jsValue(v.Field(i).Interface())
			}
		}
		// Case-variant fallback: the evaluator carries the JS field name
		// (`id` / `url`) against a Go-capitalised struct field (`ID` / `URL`),
		// which exact `FieldByName` misses and the initialism rules can't be
		// reproduced char-for-char here. Match case-insensitively instead —
		// `FieldByNameFunc` returns the zero Value (→ nil) for an ambiguous
		// match, so it stays safe. The legacy bf_sort/bf_reduce pass an
		// already-capitalised name, so they hit the exact match above and never
		// reach this fallback.
		fieldVal = v.FieldByNameFunc(func(n string) bool { return strings.EqualFold(n, fieldStr) })
		if !fieldVal.IsValid() {
			return Undefined
		}
	}
	// An Opt field reads as its JS value (Undefined when absent).
	return jsValue(fieldVal.Interface())
}

// exactMapRead reads a source key. A missing key or receiver is Undefined,
// a typed nil, so an explicitly stored null stays distinguishable.
func exactMapRead(item any, key any) any {
	v := reflect.Indirect(reflect.ValueOf(item))
	if v.Kind() != reflect.Map {
		return Undefined
	}
	return exactMapValue(v, propertyKey(key))
}

func exactMapValue(v reflect.Value, key string) any {
	if value, ok := lookupMapKey(v, key); ok {
		return value
	}
	return Undefined
}

func lookupMapKey(v reflect.Value, key string) (any, bool) {
	keyType := v.Type().Key()
	if keyType.Kind() != reflect.String {
		return nil, false
	}
	// Convert to the map's actual key type to support named string keys.
	if value := v.MapIndex(reflect.ValueOf(key).Convert(keyType)); value.IsValid() {
		return value.Interface(), true
	}
	return nil, false
}

// mapValue tries the exact key and its Go field spelling. With retryAllCases
// it also tries decapitalized and lowercase keys for legacy projections.
func mapValue(v reflect.Value, fieldStr string, retry mapKeyRetry) any {
	if r, ok := lookupMapKey(v, fieldStr); ok {
		return r
	}
	if cap := capitalize(fieldStr); cap != fieldStr {
		if r, ok := lookupMapKey(v, cap); ok {
			return r
		}
	}
	if retry != retryAllCases {
		return Undefined
	}
	if low := decapitalize(fieldStr); low != fieldStr {
		if r, ok := lookupMapKey(v, low); ok {
			return r
		}
	}
	// All-lowercase fallback: a Go-initialism field projects as an
	// all-caps key (`id` → `ID`), and `decapitalize("ID")` only lowers
	// the first char (`iD`), so the JS-keyed map ("id") still misses.
	// Try the fully-lowered key last to resolve it.
	if lower := strings.ToLower(fieldStr); lower != fieldStr && lower != decapitalize(fieldStr) {
		if r, ok := lookupMapKey(v, lower); ok {
			return r
		}
	}
	return Undefined
}

// fieldAsIndex converts a `getFieldValue` key argument to a slice/array/
// string element index. Accepts genuine numeric kinds (the loop-index
// case, `bf_get $arr $i`) directly, and a numeric-looking string (a
// dynamic key that happens to be digits) via `strconv.Atoi` so a
// string-typed index used against an array-shaped receiver still
// resolves rather than silently missing.
func fieldAsIndex(field any) (int, bool) {
	if isIntLike(field) {
		return toInt(field), true
	}
	switch n := field.(type) {
	// Only an INTEGRAL float is an index. JS `arr[1.2]` is a property
	// lookup (undefined), not index 1, so truncating here would diverge.
	// `-0` converts to "0" and reads element 0; a negative index reads
	// nothing (the callers bound-check it).
	case float32:
		return floatAsIndex(float64(n))
	case float64:
		return floatAsIndex(n)
	case string:
		i, err := strconv.Atoi(n)
		if err != nil || i < 0 || strconv.Itoa(i) != n {
			return 0, false
		}
		return i, true
	default:
		return 0, false
	}
}

// floatAsIndex is fieldAsIndex for a float key: an integral value in the
// int range (a negative one is returned for the caller's bound check).
func floatAsIndex(n float64) (int, bool) {
	if n != math.Trunc(n) || math.Abs(n) >= 1<<53 {
		return 0, false
	}
	return int(n), true
}

// propertyKey is JS ToPropertyKey for a primitive key: the string a map
// or struct key is looked up by.
func propertyKey(field any) string {
	switch k := field.(type) {
	case string:
		return k
	case nil:
		return "null"
	case *undefinedT:
		return "undefined"
	case bool:
		if k {
			return "true"
		}
		return "false"
	case float32:
		return numberString(float64(k))
	case float64:
		return numberString(k)
	}
	if isIntLike(field) {
		return strconv.Itoa(toInt(field))
	}
	return toString(field)
}

// AsMap normalizes a dynamically-typed prop value into a
// map[string]interface{} for object-valued context bindings
// (`lowerProviderMapMemberValue`, go-template-adapter.ts). A caller-side
// `interface{}` field can legally hold ANY string-keyed map kind — a Go
// handler modelling `Record<string, string>` naturally passes
// map[string]string — so a bare `.(map[string]interface{})` type assertion
// would silently drop provided values (#2111 review). Returns nil (never an
// empty map) when the value is absent — nil interface, typed-nil map or
// pointer, or any non-map / non-string-keyed value — so the generated
// `?? {}` fallback can distinguish "missing" (fall back) from "present but
// empty" (use as-is). map[string]interface{} passes through without copying.
func AsMap(v any) map[string]interface{} {
	if v == nil {
		return nil
	}
	if m, ok := v.(map[string]interface{}); ok {
		if m == nil {
			return nil
		}
		return m
	}
	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Ptr {
		if rv.IsNil() {
			return nil
		}
		rv = rv.Elem()
	}
	if rv.Kind() != reflect.Map || rv.Type().Key().Kind() != reflect.String || rv.IsNil() {
		return nil
	}
	out := make(map[string]interface{}, rv.Len())
	iter := rv.MapRange()
	for iter.Next() {
		out[iter.Key().String()] = iter.Value().Interface()
	}
	return out
}

// capitalize uppercases the first character of a string. A leading `_` has
// no upper case, so such a name gets an `X` prefix instead (`_x` → `X_x`),
// matching the TS-side `capitalizeFieldName` so a struct lookup finds the
// exported field the adapter generated (#3336).
func capitalize(s string) string {
	if s == "" {
		return s
	}
	if s[0] == '_' {
		return "X" + s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// decapitalize lowercases the first character of a string. Used by
// `getFieldValue`'s map-receiver fallback when the projected key
// name is PascalCase but the receiver carries lowercase JS-style
// keys (the inverse of the `capitalize` lookup).
func decapitalize(s string) string {
	if s == "" {
		return s
	}
	return strings.ToLower(s[:1]) + s[1:]
}

// Reduce folds an array into a scalar via the arithmetic-fold
// catalogue (#1448 Tier C). It lowers `Array.prototype.reduce(fn, init)`
// and `Array.prototype.reduceRight(fn, init)` for the shapes
// `(acc, x) => acc <op> x` and `(acc, x) => acc <op> x.field`:
//
//	bf_reduce <items> "<op>" "<keyKind>" "<keyName>" "<type>" "<init>" "<direction>"
//
//	direction: "left" (reduce) | "right" (reduceRight). Only changes the
//	           result for string concatenation; numeric folds commute.
//
//	op:       "+" | "*"
//	keyKind:  "self" | "field"
//	keyName:  "" when keyKind == "self"; capitalised struct field name
//	          (e.g. "Duration") otherwise
//	type:     "numeric" | "string"
//	init:     the fold's start value — the compiler emits the *decoded*
//	          seed, so numeric inits arrive as canonical decimal
//	          (`1_000`/`0x10` already normalised to `1000`/`16`) that
//	          ParseFloat accepts, and string inits arrive as escape-free
//	          contents
//
// Numeric folds accumulate as float64; each projected key is read via
// `toFloat64WithOK`, so numeric *strings* ("5" → 5) parse and
// non-numeric values fold as 0 — matching Perl's
// `looks_like_number ? $n : 0` so the two template adapters stay
// byte-equal. String folds concatenate (toString per projected key,
// matching the documented `bf->string(undef) === ""` convention). The
// init seeds the accumulator, so an empty receiver returns the init
// unchanged — exactly like JS `reduce(fn, init)`. Anything outside the
// catalogue refuses at compile time (BF101 from the JSX compiler) and
// never reaches here.
//
// Two documented divergences from the JS / Hono path, both rare and
// mirroring the `bf_sort` "auto" caveat:
//   - float64 stringification differs for sums whose binary expansion
//     isn't exact (e.g. 0.1 + 0.2);
//   - numeric-*string* keys fold numerically here, but JS `+`
//     string-concatenates once an operand is a string, so
//     numeric-string data can render differently under CSR.
//
// Genuine numbers — the common SSR case — agree across all three.
func Reduce(items any, op, keyKind, keyName, typ, init, direction string) any {
	v := reflect.ValueOf(items)
	isSlice := v.Kind() == reflect.Slice || v.Kind() == reflect.Array

	// `direction == "right"` (reduceRight) folds right-to-left. Only
	// observable for string concatenation — numeric sum / product are
	// commutative, so the order doesn't change the result there. Build a
	// start/stop/step triple so both folds share one loop shape.
	start, stop, step := 0, 0, 1
	if isSlice {
		stop = v.Len()
		if direction == "right" {
			start, stop, step = v.Len()-1, -1, -1
		}
	}

	if typ == "string" {
		acc := init
		if isSlice {
			for i := start; i != stop; i += step {
				key := projectSortKey(v.Index(i).Interface(), keyKind, keyName)
				acc += toString(key)
			}
		}
		return acc
	}

	// numeric fold
	acc, _ := strconv.ParseFloat(strings.TrimSpace(init), 64)
	if isSlice {
		for i := start; i != stop; i += step {
			key := projectSortKey(v.Index(i).Interface(), keyKind, keyName)
			// `toFloat64WithOK` parses numeric *strings* ("5" → 5) and
			// returns 0 for non-numeric values — mirroring Perl's
			// `looks_like_number ? $n : 0` so numeric-string data folds
			// byte-equal across adapters (the same rule `bf_sort`'s
			// "auto" compare uses). Plain `toFloat64` would zero "5".
			n, _ := toFloat64WithOK(key)
			if op == "*" {
				acc *= n
			} else {
				acc += n
			}
		}
	}
	return acc
}

// =============================================================================
// HTML/Template Helpers
// =============================================================================

// Comment returns an HTML comment string for hydration markers.
// The "bf-" prefix is automatically added.
func Comment(content string) template.HTML {
	return template.HTML("<!--bf-" + content + "-->")
}

// EscapeCommentKey neutralizes a value for splicing into Comment's HTML
// comment content (#2795 follow-up). Comment itself does no escaping — fine
// for every other caller (marker IDs like "cond-start:s0", "loop:l0", ...),
// which are entirely compiler-generated, but the whole-item-conditional
// loop's "loop-i:<key>" anchor carries a user-controlled key. Standard HTML
// escaping doesn't help inside a comment — only the literal sequence "-->"
// terminates it early, and &/</>/"/' are not special there. The key's exact
// text doesn't need to round-trip (the client's mapArrayAnchored matches
// items positionally and by its own JS-computed key, never by re-parsing
// the anchor Comment.nodeValue), so replacing every "-" with the
// visually-similar U+2010 is sufficient and needs no decoding.
func EscapeCommentKey(v any) string {
	return strings.ReplaceAll(String(v), "-", "‐")
}

// TextStart returns an HTML comment start marker for reactive text expressions.
// Format: <!--bf:slotId-->
func TextStart(slotId string) template.HTML {
	return template.HTML("<!--bf:" + slotId + "-->")
}

// TextEnd returns an HTML comment end marker for reactive text expressions.
// Format: <!--/-->
func TextEnd() template.HTML {
	return "<!--/-->"
}

// ScopeComment emits a fragment-rooted scope marker. See spec/compiler.md
// "Slot identity" for the wire format. Loud-fails on marshal errors
// (same policy as JSON / BfPropsAttr).
func ScopeComment(props interface{}) (template.HTML, error) {
	scopeID := getStringField(props, "ScopeID")
	hostSegment := ""
	if host := getStringField(props, "BfParent"); host != "" {
		mount := getStringField(props, "BfMount")
		hostSegment = "|h=" + host + "|m=" + mount
	}
	propsJSON := ""
	if getBoolField(props, "BfIsRoot") {
		// Same caller-props-sidecar substitution as BfPropsAttr (#2684) —
		// see that function's comment for why this is NOT gated on
		// emptiness.
		payload, hasCallerProps := bfHydrationPayload(props)
		if !hasCallerProps {
			payload = props
		}
		pJSON, err := marshalJS(payload)
		if err != nil {
			return "", err
		}
		propsJSON = "|" + string(pJSON)
	}
	return template.HTML("<!--bf-scope:" + scopeID + hostSegment + propsJSON + "-->"), nil
}

// ScopeCommentEnd emits the paired end marker for a fragment-rooted scope
// (#2289): a fragment root has no single wrapping element to bound the
// client's scope query, so the range leaks onto later siblings without an
// explicit terminator. Carries only the scope id — no `|h=`/`|m=`/props
// segment, unlike ScopeComment — since the client only needs it to confirm
// the range closes on the matching scope (getCommentScopeBoundary in
// packages/client/src/runtime/scope.ts).
func ScopeCommentEnd(props interface{}) template.HTML {
	scopeID := getStringField(props, "ScopeID")
	return template.HTML("<!--bf-/scope:" + scopeID + "-->")
}

// TemplateFuncMap returns the helpers that need access to the executing
// template set itself, closed over the *template.Template the component
// defines are parsed into. Register it alongside FuncMap BEFORE parsing:
//
//	t := template.New("")
//	t.Funcs(bf.FuncMap()).Funcs(bf.TemplateFuncMap(t))
//	template.Must(t.Parse(src))
//
// bf_tmpl executes a named define from the same set and returns its
// output — used for the per-call-site children defines the Go adapter
// emits when JSX children passed to an imported component contain
// template actions (nested components, dynamic text) and therefore
// cannot be baked to a static HTML string (#1896). Reentrant execution
// of an html/template set from inside a FuncMap function is safe: the
// escape analysis over every define completes before the outer
// Execute begins evaluating.
//
// bf_island renders a component as an island from a host template the app
// owns: `{{bf_island "LikeButton" .Like $.Islands}}`, where `.Like` is the
// component's Props value (built with its generated constructor) and
// `$.Islands` the request's *Islands; see Renderer.Island. Emit
// `{{$.Islands.ScriptTags}}` once near `</body>`.
func TemplateFuncMap(t *template.Template) template.FuncMap {
	return template.FuncMap{
		"bf_tmpl": func(name string, data interface{}) (template.HTML, error) {
			var buf bytes.Buffer
			if err := t.ExecuteTemplate(&buf, name, data); err != nil {
				return "", err
			}
			return template.HTML(buf.String()), nil
		},
		"bf_island": func(name string, props interface{}, islands *Islands) template.HTML {
			return (&Renderer{templates: t}).Island(name, props, islands)
		},
	}
}

// WithChildren returns a shallow copy of a component Props struct with its
// Children field replaced by the given pre-rendered fragment (#1896). The
// props value stays by-value semantics: callers' originals are untouched.
// A props type without a Children field passes through unchanged — the
// child template then simply has no children to render, matching the
// pre-#1896 behaviour.
func WithChildren(props interface{}, children template.HTML) (interface{}, error) {
	v := reflect.ValueOf(props)
	if v.Kind() == reflect.Ptr {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return props, nil
	}
	field := v.FieldByName("Children")
	if !field.IsValid() {
		return props, nil
	}
	copyPtr := reflect.New(v.Type())
	copyPtr.Elem().Set(v)
	target := copyPtr.Elem().FieldByName("Children")
	switch {
	case target.Kind() == reflect.Interface:
		target.Set(reflect.ValueOf(children))
	case target.Kind() == reflect.String:
		// Covers both `string` and `template.HTML`-typed fields.
		target.SetString(string(children))
	default:
		return props, fmt.Errorf("bf_with_children: unsupported Children field type %s", target.Type())
	}
	return copyPtr.Elem().Interface(), nil
}

// WithProps returns a shallow copy of a component Props struct with the
// given fields overridden (#2445): a child component nested inside a
// COMPOSITE loop row (row root is a plain element, not the child itself) is
// constructed ONCE outside `{{range}}` — every row shares that instance for
// scope/parent/mount identity — so a prop that depends on the row
// (`text={row.label}`) has to be applied per row, at template-execution
// time, the same way WithChildren applies per-row JSX children to that
// shared instance. `kv` is a flat name/value list ("Text", .Label, "Count",
// .N, ...). The props value stays by-value semantics: the caller's original
// is untouched. A name with no matching settable field is left alone for
// that pair — the prop routes elsewhere (e.g. a rest bag) and the base
// instance's constructor-built value stands, mirroring WithChildren's
// "props type without a Children field" passthrough.
//
// This overrides fields on the ALREADY-CONSTRUCTED instance — it does not
// re-run New<Child>Props. A field the child derives FROM the overridden prop
// at construction time (a memo body, or a signal's initial value — the
// constructor bakes both) would keep whatever the one-shot constructor
// computed and never update per row; only the directly-overridden field is
// correct per row. The compiler therefore does not route that case here: a
// child with any constructor-derived field gets a generated props rebuilder
// and the call site emits bf_reprops instead, which re-runs the real
// constructor per row (#2448, see reprops.go). What reaches this helper is
// the plain-passthrough case, where patching the field IS the whole update.
//
// Still exported and still registered: templates generated before #2448 call
// it, and it remains the cheaper path when nothing is derived.
func WithProps(props interface{}, kv ...interface{}) (interface{}, error) {
	if len(kv)%2 != 0 {
		return nil, fmt.Errorf("bf_with_props: odd number of key/value arguments (%d)", len(kv))
	}
	v := reflect.ValueOf(props)
	if v.Kind() == reflect.Ptr {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return props, nil
	}
	copyPtr := reflect.New(v.Type())
	copyPtr.Elem().Set(v)
	var overridden []string
	values := make(map[string]interface{}, len(kv)/2)
	for i := 0; i < len(kv); i += 2 {
		name, ok := kv[i].(string)
		if !ok {
			return nil, fmt.Errorf("bf_with_props: field name at position %d must be a string, got %T", i, kv[i])
		}
		target := copyPtr.Elem().FieldByName(name)
		if !target.IsValid() || !target.CanSet() {
			continue
		}
		if err := setStructFieldValue(target, kv[i+1]); err != nil {
			return nil, fmt.Errorf("bf_with_props: field %s: %w", name, err)
		}
		overridden = append(overridden, name)
		values[name] = kv[i+1]
	}
	patchCallerProps(copyPtr.Elem(), overridden, values)
	return copyPtr.Elem().Interface(), nil
}

// RowScope returns a copy of a component Props struct with the scope id of one
// row of a loop: the instance a compiled parent renders for that row, minted
// like every instance below a loop, from its parent's slot scope and the keys
// of the loops around it (`rowPath`, built with bf_row from the keys the
// template ranges with). A child-component loop inside another loop's row has
// no constructor-built rows: its row component is the one slot instance, built
// once outside {{range}}, and every row needs a scope of its own, as each
// constructor-built row has. `name` is the component's declared name.
//
// The instance the walk placed in the slot carries the slot scope as its own
// id (`<host>_sN`, the scope its siblings in the loop share), which is the
// parent position of the rows. What the child's constructor derives below it
// is assigned again under the row's id. A props value that is no struct, has
// no ScopeID field, or is not in a render (no scope set) is returned unchanged.
func RowScope(props interface{}, name string, rowPath string) (interface{}, error) {
	v := reflect.ValueOf(props)
	if v.Kind() == reflect.Ptr {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return props, nil
	}
	copyPtr := reflect.New(v.Type())
	copyPtr.Elem().Set(v)
	row := copyPtr.Elem()
	target := row.FieldByName("ScopeID")
	var scopes *ScopeSet
	if f := row.FieldByName("Scopes"); f.IsValid() {
		scopes, _ = f.Interface().(*ScopeSet)
	}
	if !target.IsValid() || !target.CanSet() || target.Kind() != reflect.String || scopes == nil {
		return props, nil
	}
	target.SetString(scopes.Child(name, stringFieldOf(row, "BfUnit"), target.String(), rowPath))
	if err := assignScopesBelow(copyPtr.Interface(), scopes); err != nil {
		return nil, err
	}
	return row.Interface(), nil
}

// RowPathOf is `bf_row`: the row path of one more loop row, `key` being the
// loop's key as the template reads it (a string, a number, or any value, which
// is stringified).
func RowPathOf(prefix string, key interface{}) (string, error) {
	switch key.(type) {
	case string, int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		text, err := RowKeyText(key)
		if err != nil {
			return "", err
		}
		return RowPath(prefix, text), nil
	}
	// Any other key is stringified, as the reference does (`String(key)`).
	return RowPath(prefix, String(key)), nil
}

// WithBagEntry returns a shallow copy of props with ONE entry set in its
// map[string]any rest-bag field (#2805) — the dynamic-delivery counterpart
// of WithProps for a jsx-children prop that routes into a child's rest bag
// (captured only via `{ ...rest }`, never a declared named field), which has
// no struct field WithProps could target directly. Unlike WithProps'
// unmatched-name passthrough, a missing/non-map bagField is an error here:
// the compiler only emits this call after resolving a real rest-bag field on
// the child's shape, so a miss means the generated template and struct
// disagree — a compiler bug, not a runtime possibility to shrug off.
func WithBagEntry(props interface{}, bagField, key string, val interface{}) (interface{}, error) {
	v := reflect.ValueOf(props)
	if v.Kind() == reflect.Ptr {
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return props, nil
	}
	copyPtr := reflect.New(v.Type())
	copyPtr.Elem().Set(v)
	target := copyPtr.Elem().FieldByName(bagField)
	if !target.IsValid() || !target.CanSet() || target.Kind() != reflect.Map || target.Type().Key().Kind() != reflect.String {
		return nil, fmt.Errorf("bf_with_bag: field %s on %s is not a settable map[string]... rest bag", bagField, v.Type())
	}
	// The map is cloned, not mutated in place — the base instance (a
	// template-shared static slot, or a loop row's shared constructor
	// output, same sharing WithProps' own doc comment describes) must stay
	// untouched by one row's override.
	mapType := target.Type()
	newMap := reflect.MakeMapWithSize(mapType, target.Len()+1)
	for _, k := range target.MapKeys() {
		newMap.SetMapIndex(k, target.MapIndex(k))
	}
	elemType := mapType.Elem()
	valueToSet := reflect.Zero(elemType)
	if val != nil {
		rv := reflect.ValueOf(val)
		switch {
		case rv.Type().AssignableTo(elemType):
			valueToSet = rv
		case rv.Type().ConvertibleTo(elemType):
			valueToSet = rv.Convert(elemType)
		default:
			return nil, fmt.Errorf("bf_with_bag: cannot assign %T to %s value", val, elemType)
		}
	}
	newMap.SetMapIndex(reflect.ValueOf(key), valueToSet)
	target.Set(newMap)
	return copyPtr.Elem().Interface(), nil
}

// setStructFieldValue assigns val into target, a settable struct field
// obtained via reflect.Value.FieldByName. Mirrors WithChildren's
// Interface/String branches (a String-kind target covers both `string` and
// `template.HTML` fields, via String() rather than reflect.Convert — Go's
// int-to-string conversion produces a rune, not a decimal string) and adds
// the general assignable/convertible fallback for other field kinds
// (numeric widening, etc.).
func setStructFieldValue(target reflect.Value, val interface{}) (err error) {
	// A bf.Opt field (an optional Input prop) takes the JS value as its own
	// state: Undefined, nil (null) or the value.
	if target.CanAddr() {
		if a, ok := target.Addr().Interface().(jsAssigner); ok {
			defer func() {
				if r := recover(); r != nil {
					err = fmt.Errorf("%v", r)
				}
			}()
			a.assignJS(val)
			return nil
		}
	}
	if val == nil {
		target.Set(reflect.Zero(target.Type()))
		return nil
	}
	switch {
	case target.Kind() == reflect.Interface:
		target.Set(reflect.ValueOf(val))
		return nil
	case target.Kind() == reflect.String:
		target.SetString(String(val))
		return nil
	case target.Kind() == reflect.Ptr && target.Type().Elem().Kind() == reflect.String:
		// A `*string` field (BfDataKey) holds the value's text, set even when
		// that is the empty string.
		text := reflect.New(target.Type().Elem())
		text.Elem().SetString(String(val))
		target.Set(text)
		return nil
	}
	rv := reflect.ValueOf(val)
	switch {
	case rv.Type().AssignableTo(target.Type()):
		target.Set(rv)
	case rv.Type().ConvertibleTo(target.Type()):
		target.Set(rv.Convert(target.Type()))
	default:
		return fmt.Errorf("cannot assign %T to %s", val, target.Type())
	}
	return nil
}

// PortalHTML parses and executes a template string with the provided data.
// Used for rendering dynamic portal content where the template string
// contains Go template expressions (e.g., {{if .Open}}open{{end}}).
//
// The template string is parsed fresh each time to support dynamic content.
// Standard Go template functions (if, range, eq, etc.) are available.
func PortalHTML(data interface{}, tmplStr string) template.HTML {
	// Create a new template with the FuncMap for custom functions
	t, err := template.New("portal").Funcs(FuncMap()).Parse(tmplStr)
	if err != nil {
		// Return error message as HTML comment for debugging
		return template.HTML("<!-- bfPortalHTML error: " + err.Error() + " -->")
	}

	var buf bytes.Buffer
	if err := t.Execute(&buf, data); err != nil {
		return template.HTML("<!-- bfPortalHTML exec error: " + err.Error() + " -->")
	}

	return template.HTML(buf.String())
}

// PortalScope is the data of a `ref`-callback portal element's companion
// define inside a `{{range}}` row (#3420): the element renders at the
// outlet, away from the row, so it receives the define's root under
// "root", the row under "dot" (as a one-element slice its own `range`
// rebinds `.` to) and each loop variable it reads as a name/value pair.
func PortalScope(root, dot interface{}, vars ...interface{}) map[string]interface{} {
	data := map[string]interface{}{"root": root, "dot": []interface{}{dot}}
	for i := 0; i+1 < len(vars); i += 2 {
		if name, ok := vars[i].(string); ok {
			data[name] = vars[i+1]
		}
	}
	return data
}

// =============================================================================
// Portal Collection
// =============================================================================

// PortalContent represents a single portal's content to be rendered at body end.
type PortalContent struct {
	ID      string        // Unique portal ID for hydration matching
	OwnerID string        // Owner scope ID for find() support
	Content template.HTML // Portal HTML content
}

// PortalCollector collects portal content during template rendering.
// Portal content is rendered at </body> to avoid z-index issues.
type PortalCollector struct {
	portals  []PortalContent
	elements []template.HTML
	counter  int
}

// NewPortalCollector creates a new PortalCollector.
func NewPortalCollector() *PortalCollector {
	return &PortalCollector{
		portals: []PortalContent{},
		counter: 0,
	}
}

// Add registers portal content to be rendered at body end. Nil-receiver-safe
// (a no-op) like Render, so a component whose Props struct wasn't wired to a
// live collector (e.g. a caller that never set the Portals field) doesn't
// panic mid-render — it just silently collects nothing, same as any other
// unconfigured collector.
func (pc *PortalCollector) Add(ownerID string, content template.HTML) string {
	if pc == nil {
		return ""
	}
	pc.counter++
	id := "bf-portal-" + strconv.Itoa(pc.counter)
	pc.portals = append(pc.portals, PortalContent{
		ID:      id,
		OwnerID: ownerID,
		Content: content,
	})
	return "" // Return empty string for template use
}

// AddElement registers an already-rendered element to be output at body end
// UNWRAPPED — the `ref`-callback SSR-portal pattern's own element (#3119),
// not an explicit `<Portal>` component's arbitrary `children`. Unlike Add,
// which wraps content in its own `bf-pi`/`bf-po` container div (needed
// because Portal's children may not be a single element), `content` here
// is the ONE element the go-template adapter already rendered with
// `bf-po` set directly on its own tag — matching exactly what the client
// `createPortal(el, document.body, { ownerScope })` stamps onto the SAME
// element at hydrate time, so wrapping it in another div would diverge
// from that. Mirrors the Hono reference adapter's `collectSsrPortalElement`
// (`packages/adapter-hono/src/portals.tsx`).
// Nil-receiver-safe (a no-op) like Add/Render — see Add's docstring.
func (pc *PortalCollector) AddElement(content template.HTML) string {
	if pc == nil {
		return ""
	}
	pc.elements = append(pc.elements, content)
	return "" // Return empty string for template use
}

// Render outputs all collected portal content as HTML: explicit `<Portal>`
// content first, each wrapped in a div with bf-pi (portal ID) and bf-po
// (portal owner), followed by `ref`-callback SSR-portal elements (#3119),
// each already carrying its own `bf-po` and emitted unwrapped (see
// AddElement). Order between the two groups is arbitrary — hydration
// matches by (bf-h, bf-m) / bf-po, not document position.
func (pc *PortalCollector) Render() template.HTML {
	if pc == nil || (len(pc.portals) == 0 && len(pc.elements) == 0) {
		return ""
	}
	var buf strings.Builder
	for _, p := range pc.portals {
		buf.WriteString(`<div bf-pi="`)
		buf.WriteString(p.ID)
		buf.WriteString(`" bf-po="`)
		buf.WriteString(p.OwnerID)
		buf.WriteString(`">`)
		buf.WriteString(string(p.Content))
		buf.WriteString("</div>\n")
	}
	for _, e := range pc.elements {
		buf.WriteString(string(e))
		buf.WriteString("\n")
	}
	return template.HTML(buf.String())
}

// =============================================================================
// Script Collection
// =============================================================================

// ScriptCollector collects client scripts (and modulepreload hints) with
// deduplication. It preserves insertion order for deterministic output.
//
// Preloads share this same collector/struct rather than a parallel
// PreloadCollector type: the collector is already threaded to every child
// component via `setScriptsField`/`setScriptsOnSlice`/`setScriptsOnSingle`
// (the `Scripts` struct field), so a preload registered inside a child
// automatically survives to the page-level render through that existing
// propagation — no separate child-propagation code needed (see #preload
// task notes).
type ScriptCollector struct {
	scripts map[string]bool
	order   []string

	preloads     map[string]bool
	preloadOrder []string
}

// NewScriptCollector creates a new ScriptCollector.
func NewScriptCollector() *ScriptCollector {
	return &ScriptCollector{
		scripts:      make(map[string]bool),
		order:        []string{},
		preloads:     make(map[string]bool),
		preloadOrder: []string{},
	}
}

// Register adds a script source to the collection.
// Duplicate scripts are ignored (only first registration counts).
func (sc *ScriptCollector) Register(src string) string {
	if sc.scripts[src] {
		return "" // Already registered
	}
	sc.scripts[src] = true
	sc.order = append(sc.order, src)
	return "" // Return empty string for template use
}

// RegisterPreload adds a `<link rel="modulepreload">` href to the
// collection, mirroring Register's dedup/order semantics exactly. Called
// from a generated template as a no-output statement
// (`{{.Scripts.RegisterPreload "URL"}}`), never rendered directly — the
// `<link>` tag itself is only ever emitted by BfScripts below, so a preload
// registration never injects a node into a component's own template output.
func (sc *ScriptCollector) RegisterPreload(href string) string {
	if sc.preloads[href] {
		return "" // Already registered
	}
	sc.preloads[href] = true
	sc.preloadOrder = append(sc.preloadOrder, href)
	return "" // Return empty string for template use
}

// Scripts returns all registered scripts in insertion order.
func (sc *ScriptCollector) Scripts() []string {
	return sc.order
}

// Preloads returns all registered preload hrefs in insertion order.
func (sc *ScriptCollector) Preloads() []string {
	return sc.preloadOrder
}

// BfScripts generates `<link rel="modulepreload">` hints followed by
// `<script type="module">` tags for everything registered on collector.
// Preloads are always emitted before scripts (a hint that arrives after the
// script it describes is useless). Returns HTML safe for embedding in
// templates.
func BfScripts(collector *ScriptCollector) template.HTML {
	if collector == nil {
		return ""
	}
	var result strings.Builder
	for _, href := range collector.Preloads() {
		result.WriteString(`<link rel="modulepreload" crossorigin href="`)
		result.WriteString(href)
		result.WriteString(`">`)
		result.WriteString("\n")
	}
	for _, src := range collector.Scripts() {
		result.WriteString(`<script type="module" src="`)
		result.WriteString(src)
		result.WriteString(`"></script>`)
		result.WriteString("\n")
	}
	return template.HTML(result.String())
}

// =============================================================================
// Component Renderer
// =============================================================================

// RenderContext contains all data needed to render a component page.
// The layout function receives this context to build the final HTML.
type RenderContext struct {
	// ComponentName is the template name being rendered
	ComponentName string

	// Props is the component props (for layout to access if needed)
	Props interface{}

	// ComponentHTML is the rendered component template output
	ComponentHTML template.HTML

	// Portals contains collected portal content to render at body end
	Portals template.HTML

	// Scripts contains the collected JS script tags
	Scripts template.HTML

	// Title is the page title (defaults to "{ComponentName} - BarefootJS")
	Title string

	// Heading is the page heading. Empty string means no heading.
	Heading string

	// Extra holds additional user-defined data for the layout
	Extra map[string]interface{}
}

// LayoutFunc renders the final HTML page given the render context.
type LayoutFunc func(ctx *RenderContext) string

// Renderer renders BarefootJS components with a customizable layout.
type Renderer struct {
	templates *template.Template
	layout    LayoutFunc
}

// NewRenderer creates a Renderer with the given templates and layout function.
//
// Example usage:
//
//	renderer := bf.NewRenderer(templates, func(ctx *bf.RenderContext) string {
//	    return fmt.Sprintf(`<!DOCTYPE html>
//	<html>
//	<head><title>%s</title></head>
//	<body>%s%s</body>
//	</html>`, ctx.Title, ctx.ComponentHTML, ctx.Scripts)
//	})
func NewRenderer(tmpl *template.Template, layout LayoutFunc) *Renderer {
	return &Renderer{
		templates: tmpl,
		layout:    layout,
	}
}

// RenderOptions configures a single render call.
type RenderOptions struct {
	// ComponentName is the template name to render (required)
	ComponentName string

	// Props is the component props (must be a pointer to struct with Scripts field)
	Props interface{}

	// Title is the page title. If empty, defaults to "{ComponentName} - BarefootJS"
	Title string

	// Heading is the page heading. If empty, no heading is shown.
	Heading string

	// Extra holds additional data to pass to the layout
	Extra map[string]interface{}
}

// Render renders a component to a full HTML page using the configured layout.
// Child component props are automatically detected (any slice field with ScopeID/Scripts).
// renderTemplateErrorPanel formats a Go template execution error into a
// fragment of HTML that's visible in the browser. The panel is
// HTML-escaped so a faulty template name (anything from `template:
// "..."`) can't smuggle markup back into the page. Keep the styling
// inline so the panel surfaces even when the project's CSS hasn't
// loaded yet (e.g. the failure aborted before the stylesheet links
// emitted).
//
// Surfaced for the #1442 echo repro: a template referencing
// `.Todo.Done` (instead of the range dot's `.Done`) used to fail
// silently — Go's html/template aborted mid-stream, the partial body
// flushed as a 200, and the user saw a truncated list with no console
// signal. With this panel they get the template name, the error
// message, and a "what to look at" hint inline.
func renderTemplateErrorPanel(componentName string, err error) string {
	return `<div style="margin:1em 0;padding:1em;border:2px solid #d33;background:#fff5f5;color:#900;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:13px;line-height:1.5"><strong style="display:block;margin-bottom:.5em">Template error in <code>` +
		template.HTMLEscapeString(componentName) +
		`</code></strong><pre style="margin:0;white-space:pre-wrap;word-break:break-word">` +
		template.HTMLEscapeString(err.Error()) +
		`</pre><div style="margin-top:.75em;font-size:12px;opacity:.7">Common cause: a JSX expression referenced a name the adapter could not resolve to a struct field. Open the matching <code>dist/templates/*.tmpl</code> for the unresolved reference, then fix the source component.</div></div>`
}

// renderComponentInto assigns a component's scope ids and wires its props
// (script/portal collectors, child flags, root marking) against the page's
// collectors and scope set, and returns just the component's HTML — no layout.
// Both Render (one fresh page per call) and RenderFragment (a shared page
// across several islands) funnel through here so their wiring stays identical.
func (r *Renderer) renderComponentInto(opts RenderOptions, page *Islands) template.HTML {
	// A render assigns into the props it is given (scope ids, flags, the markup
	// a constructor baked for forwarded children). Render a deep copy, so the
	// caller's value is never changed and one value reused at two places (two
	// fragments of one page, two requests) is placed afresh each time.
	opts.Props = cloneProps(opts.Props)
	// Portals propagate RECURSIVELY (PropagatePortals), not just to direct
	// children like Scripts below — see that function's docstring (#3119).
	PropagatePortals(opts.Props, page.Portals)
	if err := wireRoot(opts.Props, page); err != nil {
		fmt.Fprintf(os.Stderr, "barefoot: component %q failed to render: %v\n", opts.ComponentName, err)
		return template.HTML(renderTemplateErrorPanel(opts.ComponentName, err))
	}
	// What a server component's template reads at any depth (#4100).
	PropagateServer(opts.Props, page.Scripts)

	// Render the component template.
	//
	// Errors here are NOT silently dropped. The original implementation
	// ignored the return value of `ExecuteTemplate`, which masked a real
	// onboarding failure mode: a template referencing a non-existent
	// field (`.Todo.Done` instead of the range dot's `.Done`) caused
	// html/template to abort mid-stream, the partial output got
	// returned, and the HTTP server happily flushed a 200 with a
	// truncated body. No error log, no signal — the user just saw a
	// blank list (#1442 echo TodoApp repro).
	//
	// Now we capture the error and replace the partial output with a
	// visible inline panel (dev mode) or a fenced error comment
	// (production), so the cause is on-screen and grep-able in logs.
	// Either way the renderer also writes to stderr so structured log
	// aggregators see it.
	var componentBuf strings.Builder
	if err := r.templates.ExecuteTemplate(&componentBuf, opts.ComponentName, opts.Props); err != nil {
		fmt.Fprintf(os.Stderr, "barefoot: template %q failed to render: %v\n", opts.ComponentName, err)
		// Preserve whatever the template did manage to emit before
		// failing (Go's text/template flushes incrementally), but
		// follow it with a clearly-marked error block so the user
		// notices something is wrong instead of seeing a silent
		// truncation.
		componentBuf.WriteString(renderTemplateErrorPanel(opts.ComponentName, err))
	}

	return template.HTML(componentBuf.String())
}

// wireRoot assigns every scope id of props' tree (the root's own is minted as a
// root: nothing compiled placed it), marks props as a hydration root and wires
// its direct children: the script collector on the root and on each direct
// child, and the child flag. Shared by the page root (renderComponentInto) and
// a "use client" component a server component renders (FromServer), so the two
// kinds of root cannot drift.
func wireRoot(props interface{}, page *Islands) error {
	// The walk hands the root's collector to every independent root it finds, at
	// any depth: install the response's before it starts.
	setScriptsField(props, page.Scripts)
	if err := AssignScopes(props, page.Scopes); err != nil {
		return err
	}
	wireChildren(props, page.Scripts)
	return nil
}

// wireChildren is wireRoot without the scope ids: the script collector on the
// root and its direct children, the child flag on them, the root flag on the
// root.
func wireChildren(props interface{}, scriptCollector *ScriptCollector) {
	setScriptsField(props, scriptCollector)

	// Auto-detect and process child component props (slices)
	childSlices := findChildComponentSlices(props)
	for _, slice := range childSlices {
		setScriptsOnSlice(slice, scriptCollector)
		setChildFlagOnSlice(slice)
	}

	// Auto-detect and process single child component props
	singleChildren := findSingleChildComponents(props)
	for _, child := range singleChildren {
		setScriptsOnSingle(child, scriptCollector)
		setChildFlag(child)
	}

	// Mark the root component so BfPropsAttr emits bf-p only for it
	setBoolField(props, "BfIsRoot", true)
}

func (r *Renderer) Render(opts RenderOptions) string {
	// One page (script + portal collectors and scope set) per call.
	page := NewIslands()

	componentHTML := r.renderComponentInto(opts, page)

	// Determine title (default: "{ComponentName} - BarefootJS")
	title := opts.Title
	if title == "" {
		title = opts.ComponentName + " - BarefootJS"
	}

	// Heading (empty means no heading)
	heading := opts.Heading

	// Build render context
	ctx := &RenderContext{
		ComponentName: opts.ComponentName,
		Props:         opts.Props,
		ComponentHTML: componentHTML,
		Portals:       page.Portals.Render(),
		Scripts:       BfScripts(page.Scripts),
		Title:         title,
		Heading:       heading,
		Extra:         opts.Extra,
	}

	return r.layout(ctx)
}

// RenderFragment renders a single island subtree into the page the caller
// provides (its script and portal collectors and scope set) and returns just
// its HTML — no page layout.
//
// It exists for hand-authored "region shell" pages (the `@barefootjs/router`
// showcase): a layout that places several independent islands — e.g. a header
// ThemeToggle, an `<aside bf-region>` Sidebar, and a `<PageShell>` wrapping the
// route content — must collect ALL their scripts and portals into ONE place so
// the runtime (`barefoot.js`) and each island's client JS are emitted exactly
// once and share a single reactive instance. Render each island with the same
// collectors, splice the returned HTML into the shell, then emit
// `BfScripts(sc)` and `pc.Render()` once at the end of the document.
//
// Each fragment is treated as its own root (it emits `bf-p` like any top-level
// island); nested children declared in its props are wired as children, exactly
// as in Render. Like Render and Island it renders a deep copy of opts.Props, so
// one Props value can be placed in two fragments of a page.
func (r *Renderer) RenderFragment(opts RenderOptions, page *Islands) template.HTML {
	if page == nil {
		page = NewIslands()
	}
	return r.renderComponentInto(opts, page)
}

// =============================================================================
// Islands: components rendered inside a host template the app owns
// =============================================================================

// Islands holds the per-request collectors every island on one page shares,
// so a host template that places several components (partial adoption of an
// existing app) emits each client script, preload and SSR portal once. Make
// one per request with NewIslands, render each component with
// Renderer.Island (Go code) or the `bf_island` template function
// (TemplateFuncMap), then emit ScriptTags and PortalTags once near
// `</body>`.
type Islands struct {
	Scripts *ScriptCollector
	Portals *PortalCollector
	// Scopes is the response's scope-id set: every instance of the page mints
	// its id against it, so two instances at one position (two islands of one
	// name) get different ids and the whole response is deterministic.
	Scopes *ScopeSet
}

// NewIslands returns an empty per-request island collector set.
func NewIslands() *Islands {
	return &Islands{Scripts: NewScriptCollector(), Portals: NewPortalCollector(), Scopes: NewScopeSet()}
}

// ScriptTags renders every collected modulepreload hint and client script.
func (i *Islands) ScriptTags() template.HTML {
	if i == nil {
		return ""
	}
	return BfScripts(i.Scripts)
}

// PortalTags renders every collected SSR portal element.
func (i *Islands) PortalTags() template.HTML {
	if i == nil || i.Portals == nil {
		return ""
	}
	return i.Portals.Render()
}

// Island renders the component template `name` as a self-contained hydration
// root (it emits `bf-r` and `bf-p`) into the page's shared collectors, and
// returns its HTML.
//
// `props` is the component's Props value as its generated constructor builds
// it (`NewLikeButtonProps(LikeButtonInput{ID: 1, Initial: 12})`): the
// constructor seeds the defaults for every prop the caller left out and
// records the caller's props for `bf-p`. Island renders a deep copy and
// assigns every scope id in it from the page's scope set: the island is a root
// placed by the host with no call path, so two islands of one name get
// occurrence numbers 0 and 1 in render order. One Props value passed twice
// therefore renders two hydration roots that share no scope id, and the
// caller's value is left untouched.
func (r *Renderer) Island(name string, props interface{}, islands *Islands) template.HTML {
	if islands == nil {
		islands = NewIslands()
	}
	return r.renderComponentInto(RenderOptions{ComponentName: name, Props: props}, islands)
}

// cloneProps returns a pointer to a copy of a Props struct (given by value or
// by pointer) with everything a render writes into copied too, so what a render
// assigns (scope ids, flags, collectors, the host's id in the markup a
// constructor baked) never reaches the caller's value, and a Props reached from
// two places is placed afresh at each. What a render writes into is the
// component Props structs (every placement of one gets a copy of its own), the
// slices and maps they hold (the baked markup lives in them), and the interface
// values that hold those. Application data a component only reads (a model with
// back-references, a record shared by several rows) is left shared, as it was
// before the renderer copied its props. The request's collectors are shared. A
// non-struct value passes through unchanged.
func cloneProps(props interface{}) interface{} {
	v := reflect.ValueOf(props)
	for v.Kind() == reflect.Ptr {
		if v.IsNil() {
			return props
		}
		v = v.Elem()
	}
	if v.Kind() != reflect.Struct {
		return props
	}
	cp := reflect.New(v.Type())
	cp.Elem().Set(newCloner().component(v))
	return cp.Interface()
}

// cloner copies the part of a Props graph a render writes into: what the scope
// walk (scope_assign.go) descends through, the fields of a component Props, the
// fields of a struct embedded in one, pointers and slices, plus the maps the
// baked markup lives in. It remembers the slices and maps it is in the middle
// of copying, so a container that holds itself copies once; a container
// reached again by another path (one row slice in two fields) is copied again,
// because each placement is rendered, and so assigned, on its own.
type cloner struct {
	seen map[cloneKey]reflect.Value
	// maps holds the maps a placement has finished copying: one referenced twice
	// by the same component is one copy, which keeps a graph of shared maps
	// linear instead of exponential. A map is never a component, so no rows
	// need telling apart in it; each component placement starts its own.
	maps map[cloneKey]reflect.Value
}

type cloneKey struct {
	t reflect.Type
	p uintptr
	n int
}

func newCloner() *cloner {
	return &cloner{seen: map[cloneKey]reflect.Value{}, maps: map[cloneKey]reflect.Value{}}
}

// component copies a component Props struct: its fields are copied one by one,
// so the copy owns what a render writes into.
func (c *cloner) component(v reflect.Value) reflect.Value {
	cp := reflect.New(v.Type()).Elem()
	cp.Set(v)
	outer := c.maps
	c.maps = map[cloneKey]reflect.Value{}
	c.fill(cp)
	c.maps = outer
	return cp
}

// fill replaces, in the addressable struct cp (a shallow copy), what a render
// writes into with copies. A struct embedded in it is part of its host as far
// as the walk goes, whether or not it has scope metadata of its own or an
// exported name, so it is filled in place; its exported fields are settable.
func (c *cloner) fill(cp reflect.Value) {
	for i := 0; i < cp.NumField(); i++ {
		f := cp.Field(i)
		if cp.Type().Field(i).Anonymous && f.Kind() == reflect.Struct {
			c.fill(f)
			continue
		}
		if f.CanSet() {
			f.Set(c.value(f))
		}
	}
}

// value copies what a render writes into: component Props (by value or behind
// a pointer, never memoized: every placement is its own instance), slices, maps
// and interface values. Everything else is shared with the original.
func (c *cloner) value(v reflect.Value) reflect.Value {
	switch v.Kind() {
	case reflect.Ptr:
		if v.IsNil() || v.Elem().Kind() != reflect.Struct {
			return v
		}
		// The request's collectors are shared, never copied: a copy would
		// take the registrations of everything rendered from it (a client
		// component a server component renders, FromServer).
		switch v.Interface().(type) {
		case *ScriptCollector, *PortalCollector, *ScopeSet:
			return v
		}
		if !isComponentProps(v.Elem()) {
			return v
		}
		cp := reflect.New(v.Elem().Type())
		cp.Elem().Set(c.component(v.Elem()))
		return cp
	case reflect.Slice:
		if v.IsNil() {
			return v
		}
		var key cloneKey
		if v.Len() > 0 {
			key = cloneKey{v.Type(), v.Pointer(), v.Len()}
			if done, ok := c.seen[key]; ok {
				return done
			}
		}
		cp := reflect.MakeSlice(v.Type(), v.Len(), v.Len())
		if v.Len() > 0 {
			c.seen[key] = cp
			defer delete(c.seen, key)
		}
		for i := 0; i < v.Len(); i++ {
			cp.Index(i).Set(c.value(v.Index(i)))
		}
		return cp
	case reflect.Map:
		// A map is shared with the original, and a render writes into the ones it
		// owns (the markup a constructor baked carries the host's scope id).
		if v.IsNil() {
			return v
		}
		key := cloneKey{v.Type(), v.Pointer(), 0}
		if done, ok := c.seen[key]; ok {
			return done
		}
		if done, ok := c.maps[key]; ok {
			return done
		}
		cp := reflect.MakeMapWithSize(v.Type(), v.Len())
		c.seen[key] = cp
		iter := v.MapRange()
		for iter.Next() {
			cp.SetMapIndex(iter.Key(), c.value(iter.Value()))
		}
		delete(c.seen, key)
		c.maps[key] = cp
		return cp
	case reflect.Interface:
		if v.IsNil() {
			return v
		}
		cp := reflect.New(v.Type()).Elem()
		cp.Set(c.value(v.Elem()))
		return cp
	case reflect.Struct:
		if isComponentProps(v) {
			return c.component(v)
		}
		return v
	}
	return v
}

// setScriptsField sets the Scripts field on a struct using reflection.
func setScriptsField(v interface{}, collector *ScriptCollector) {
	val := reflect.ValueOf(v)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return
	}
	field := val.FieldByName("Scripts")
	if field.IsValid() && field.CanSet() {
		field.Set(reflect.ValueOf(collector))
	}
}

// setPortalsField sets the Portals field on a struct using reflection.
func setPortalsField(v interface{}, collector *PortalCollector) {
	val := reflect.ValueOf(v)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return
	}
	field := val.FieldByName("Portals")
	if field.IsValid() && field.CanSet() {
		field.Set(reflect.ValueOf(collector))
	}
}

// PropagatePortals sets the shared collector on props, THEN RECURSES into
// every nested "use client" child component — both single struct fields
// and slice fields — so the SAME collector reaches a child ANY number of
// component boundaries deep from the page root, not just a direct child
// (#3119).
//
// This differs from Scripts' propagation (setScriptsField/
// setScriptsOnSlice/setScriptsOnSingle in renderComponentInto below),
// which stays genuinely one-level-deep — that mismatch is deliberate, not
// an oversight left for later: Scripts propagation was already exercised
// (every "use client" component registers its OWN .client.js, and a
// one-level-nested demo already worked), so widening it is a separate,
// unverified change with its own snapshot-risk. Portals had NO verified
// callers at any depth before #3119 (the Portals struct field didn't
// even exist on any generated Props type — see emitPropsStructHeader,
// go-template-adapter.ts), so there is no existing one-level-only
// behavior to preserve: going straight to the depth the ACTUAL portal
// primitives need is correct, not scope creep. The primitives this
// pattern serves (DialogOverlay/DialogContent, DropdownMenuContent,
// PopoverContent, …) are themselves nested inside an outer "use client"
// boundary the page's own component renders (Dialog/DropdownMenu/
// Popover) — two "use client" boundaries from the page root, not one —
// so one-level propagation would leave every real-world portal-owning
// element with a nil Portals field, silently collecting nothing (both
// Add and AddElement are nil-receiver-safe, so this fails quiet, not
// loud, without this fix).
//
// Exported (capital P) — `renderComponentInto` (below) is the normal
// production caller via Render/RenderFragment, but it's UNEXPORTED, so a
// harness that drives `template.Execute`/`ExecuteTemplate` directly
// instead of going through `Renderer` (e.g. the adapter-tests conformance
// harness's generated `main.go`, `test-render.ts`) has no other way to
// wire live portal collection before executing. `props` must be a
// pointer (`&props`) for the reflection-based field writes to reach the
// SAME struct value the caller then hands to `Execute`.
func PropagatePortals(props interface{}, collector *PortalCollector) {
	setPortalsField(props, collector)
	for _, slice := range findChildComponentSlices(props) {
		val := reflect.ValueOf(slice)
		for i := 0; i < val.Len(); i++ {
			item := val.Index(i)
			if item.Kind() != reflect.Ptr {
				item = item.Addr()
			}
			PropagatePortals(item.Interface(), collector)
		}
	}
	// findSingleChildComponents already returns an addressable *ChildProps
	// pointer (field.Addr().Interface()) for each match, so recursing
	// directly on it — rather than going through the now-redundant
	// setPortalsOnSingle — both sets ITS Portals field and, via the
	// recursive call, keeps walking into whatever child components IT
	// renders.
	for _, child := range findSingleChildComponents(props) {
		PropagatePortals(child, collector)
	}
}

// getStringField extracts a string field from a struct using reflection.
func setBoolField(v interface{}, fieldName string, val bool) {
	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Ptr {
		rv = rv.Elem()
	}
	if rv.Kind() != reflect.Struct {
		return
	}
	field := rv.FieldByName(fieldName)
	if field.IsValid() && field.CanSet() && field.Kind() == reflect.Bool {
		field.SetBool(val)
	}
}

func getBoolField(v interface{}, fieldName string) bool {
	val := reflect.ValueOf(v)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return false
	}
	field := val.FieldByName(fieldName)
	if !field.IsValid() || field.Kind() != reflect.Bool {
		return false
	}
	return field.Bool()
}

func getStringField(v interface{}, fieldName string) string {
	val := reflect.ValueOf(v)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return ""
	}
	field := val.FieldByName(fieldName)
	if !field.IsValid() || field.Kind() != reflect.String {
		return ""
	}
	return field.String()
}

// findChildComponentSlices finds slice fields containing child component props.
// Child props are identified by having ScopeID and Scripts fields.
func findChildComponentSlices(props interface{}) []interface{} {
	var result []interface{}

	val := reflect.ValueOf(props)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return result
	}

	for i := 0; i < val.NumField(); i++ {
		field := val.Field(i)
		if field.Kind() != reflect.Slice || field.Len() == 0 {
			continue
		}

		elem := field.Index(0)
		if elem.Kind() == reflect.Ptr {
			elem = elem.Elem()
		}
		if elem.Kind() != reflect.Struct {
			continue
		}

		hasScopeID := elem.FieldByName("ScopeID").IsValid()
		hasScripts := elem.FieldByName("Scripts").IsValid()

		if hasScopeID && hasScripts {
			result = append(result, field.Interface())
		}
	}

	return result
}

// setScriptsOnSlice sets Scripts on all items in a slice.
func setScriptsOnSlice(slice interface{}, collector *ScriptCollector) {
	val := reflect.ValueOf(slice)
	if val.Kind() != reflect.Slice {
		return
	}
	for i := 0; i < val.Len(); i++ {
		item := val.Index(i)
		if item.Kind() == reflect.Ptr {
			item = item.Elem()
		}
		if item.Kind() == reflect.Struct {
			field := item.FieldByName("Scripts")
			if field.IsValid() && field.CanSet() {
				field.Set(reflect.ValueOf(collector))
			}
		}
	}
}

// setBoolOnSlice sets a bool field on all items in a slice.
// setChildFlag marks a direct child of a root as a child (no root marker). An
// independent root the scope walk found (it names its call site in BfCall)
// stays a root: it is not hung off this one.
func setChildFlag(child interface{}) {
	if getStringField(child, "BfCall") != "" {
		return
	}
	setBoolField(child, "BfIsChild", true)
}

func setChildFlagOnSlice(slice interface{}) {
	v := reflect.ValueOf(slice)
	if v.Kind() != reflect.Slice {
		return
	}
	for i := 0; i < v.Len(); i++ {
		item := v.Index(i)
		if item.Kind() != reflect.Ptr && item.CanAddr() {
			item = item.Addr()
		}
		if item.Kind() == reflect.Ptr && !item.IsNil() {
			setChildFlag(item.Interface())
		}
	}
}

// Portals' slice/single propagation is `PropagatePortals` (recursive,
// see its docstring next to `setPortalsField` above) — no
// `setPortalsOnSlice`/`setPortalsOnSingle` twins here; Scripts keeps its
// own one-level-only setScriptsOnSlice/setScriptsOnSingle below
// unchanged (#3119 deliberately doesn't touch Scripts' depth).

// findSingleChildComponents finds single struct fields containing child component props.
// Child props are identified by having ScopeID and Scripts fields.
func findSingleChildComponents(props interface{}) []interface{} {
	var result []interface{}

	val := reflect.ValueOf(props)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() != reflect.Struct {
		return result
	}

	for i := 0; i < val.NumField(); i++ {
		field := val.Field(i)

		// Handle pointer to struct
		if field.Kind() == reflect.Ptr {
			if field.IsNil() {
				continue
			}
			field = field.Elem()
		}

		// Skip non-struct fields (slices handled by findChildComponentSlices)
		if field.Kind() != reflect.Struct {
			continue
		}

		hasScopeID := field.FieldByName("ScopeID").IsValid()
		hasScripts := field.FieldByName("Scripts").IsValid()

		if hasScopeID && hasScripts {
			result = append(result, field.Addr().Interface())
		}
	}

	return result
}

// setScriptsOnSingle sets Scripts on a single struct child component.
func setScriptsOnSingle(child interface{}, collector *ScriptCollector) {
	val := reflect.ValueOf(child)
	if val.Kind() == reflect.Ptr {
		val = val.Elem()
	}
	if val.Kind() == reflect.Struct {
		field := val.FieldByName("Scripts")
		if field.IsValid() && field.CanSet() {
			field.Set(reflect.ValueOf(collector))
		}
	}
}

// Nullish implements JS `??` for template use (`bf_nullish`, #2248): returns
// fallback iff v is JS `null` or `undefined` (isNullish: an untyped nil,
// Undefined, or a nil pointer/map/slice boxed in the interface), otherwise v — so present-but-falsy `""`/`0`/`false` are KEPT,
// unlike the truthiness-based template `or`.
func Nullish(v, fallback any) any {
	if isNullish(v) {
		return fallback
	}
	return v
}

// ToInt exposes the runtime's numeric coercion for generated constructors
// (#2248): a nillable-lowered numeric prop arrives as `interface{}`, and an
// untyped Go literal (`Size: 3`) boxes as int even when the prop is
// float64-shaped — a direct type assertion would panic where JS accepts the
// number. Non-numeric values coerce to 0, matching the helpers' behaviour.
func ToInt(v any) int { return toInt(v) }

// numericKindValue reports a value's float64 when its dynamic kind is a Go
// integer or float (named types included) — the operands html/template's
// own comparisons reject when their kinds differ.
func numericKindValue(v any) (float64, bool) {
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return float64(rv.Int()), true
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return float64(rv.Uint()), true
	case reflect.Float32, reflect.Float64:
		return rv.Float(), true
	}
	return 0, false
}

// Eq implements JS `===` for the compiler's `bf_eq` (#3330). Two numbers
// compare by value whatever their Go kinds (`1` and `1.0` are equal; NaN
// equals nothing). Otherwise two nils (typed or not, see isNilish) are
// equal, values of the same comparable type compare with Go `==`, and
// anything else — different types, or a non-comparable kind — is unequal,
// as JS strict equality never coerces (`"1" === 1` is false).
func Eq(a, b any) bool {
	// `undefined` equals only itself, never `null`.
	if ua, ub := isUndefined(a), isUndefined(b); ua || ub {
		return ua && ub
	}
	if x, ok := numericKindValue(a); ok {
		if y, ok := numericKindValue(b); ok {
			return x == y
		}
		return false
	}
	if na, nb := isNilish(a), isNilish(b); na || nb {
		return na && nb
	}
	ta, tb := reflect.TypeOf(a), reflect.TypeOf(b)
	if ta != tb || !ta.Comparable() {
		return false
	}
	return a == b
}

// isNilish reports an absent value: a nil interface, or a nil pointer, map,
// slice, func or channel boxed in one. A typed nil stops being `== nil` once
// it is boxed into `any`, but html/template's builtin `eq` treated it as nil,
// and an absent optional nested object (a nil struct pointer) must still
// compare equal to `null` / `undefined`.
func isNilish(v any) bool {
	if v == nil {
		return true
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Pointer, reflect.Map, reflect.Slice, reflect.Interface, reflect.Func, reflect.Chan:
		return rv.IsNil()
	}
	return false
}

// Ne is Eq's negation (JS `!==`).
func Ne(a, b any) bool { return !Eq(a, b) }

// compareJS orders two values like JS's relational operators: two strings
// compare by UTF-16 code unit, anything else as numbers — Go numeric kinds
// mixed freely (`1.5 > 0`), numeric strings, booleans, and nil as 0. ok is
// false when an operand is not a number (JS NaN), which makes every
// relational operator false. The callback evaluator's evalRelational and
// the template helpers Lt / Le / Gt / Ge share it.
func compareJS(a, b any) (int, bool) {
	if sa, ok := a.(string); ok {
		if sb, ok := b.(string); ok {
			return compareUTF16(sa, sb), true
		}
	}
	x, ok := relationalNumber(a)
	if !ok {
		return 0, false
	}
	y, ok := relationalNumber(b)
	if !ok {
		return 0, false
	}
	switch {
	case x < y:
		return -1, true
	case x > y:
		return 1, true
	case x == y:
		return 0, true
	}
	return 0, false
}

// compareUTF16 orders two strings by UTF-16 code unit, as JS does. Go's
// string order is code point order (UTF-8 bytes); the two differ only where
// an astral character (whose leading surrogate is 0xD800-0xDBFF) meets a BMP
// character above the surrogates (`"😀" < "｡"` is true in JS), so the first
// differing runes are compared by their first UTF-16 unit.
func compareUTF16(a, b string) int {
	for a != "" && b != "" {
		ra, wa := utf8.DecodeRuneInString(a)
		rb, wb := utf8.DecodeRuneInString(b)
		if ra != rb {
			ua, ub := firstUTF16Unit(ra), firstUTF16Unit(rb)
			if ua == ub {
				// Two astral characters with the same leading surrogate.
				ua, ub = ra, rb
			}
			if ua < ub {
				return -1
			}
			return 1
		}
		a, b = a[wa:], b[wb:]
	}
	switch {
	case a == "" && b == "":
		return 0
	case a == "":
		return -1
	}
	return 1
}

func firstUTF16Unit(r rune) rune {
	if r >= 0x10000 {
		return 0xD800 + (r-0x10000)>>10
	}
	return r
}

func relationalNumber(v any) (float64, bool) {
	if f, ok := numericKindValue(v); ok {
		return f, !math.IsNaN(f)
	}
	switch t := v.(type) {
	case nil:
		return 0, true
	case bool:
		if t {
			return 1, true
		}
		return 0, true
	case string:
		// The evaluator's JS StringToNumber: the decimal grammar (no "1_0",
		// "0x1p2" or "inf"), unsigned "0x" / "0o" / "0b" integers, the exact
		// Infinity spellings, and an overflowing literal as ±Infinity
		// ("1e1000").
		f := evalToNumber(t)
		return f, !math.IsNaN(f)
	}
	return 0, false
}

// Lt, Le, Gt and Ge implement JS `<`, `<=`, `>` and `>=` (see compareJS).
func Lt(a, b any) bool { c, ok := compareJS(a, b); return ok && c < 0 }
func Le(a, b any) bool { c, ok := compareJS(a, b); return ok && c <= 0 }
func Gt(a, b any) bool { c, ok := compareJS(a, b); return ok && c > 0 }
func Ge(a, b any) bool { c, ok := compareJS(a, b); return ok && c >= 0 }

// ToNumber, ToString and Plus are JS ToNumber, ToString and binary `+`
// (spec/js-primitive-semantics.md, "Operation table"). Each delegates to the
// callback evaluator's primitive of the same operation, so a template helper
// call and a callback body share one implementation. Unlike Number and
// String, which keep their display divergences (nil → NaN / ""), nil reads
// as JS null here (ToNumber(nil) is 0 and ToString(nil) is "null") and
// Undefined as JS undefined (NaN and "undefined").
func ToNumber(v any) float64 { return evalToNumber(v) }
func ToString(v any) string  { return evalToString(v) }
func Plus(a, b any) any      { return evalBinary("+", a, b) }

// jsPrimitiveText is the JS text of a number or a boolean. html/template
// chooses how it is read at the place it escapes it: as JSON in JavaScript
// code, where a string is quoted, and as a string anywhere else (inside a
// JavaScript string, template literal or regular expression). It is escaped in
// both, unlike template.JS.
type jsPrimitiveText string

func (t jsPrimitiveText) String() string               { return string(t) }
func (t jsPrimitiveText) MarshalJSON() ([]byte, error) { return []byte(t), nil }

// handlerValue is ToString for values[index], where values are all the values
// of an event handler's template literal: the same text, typed for
// html/template when every one of them can be written in JavaScript code as
// the number or the boolean it is. One that cannot leaves all of them strings,
// so that two values of a handler still compare and add up alike.
func handlerValue(index int, values ...any) any {
	text := ToString(values[index])
	for _, v := range values {
		if !hasJSLiteral(v) {
			return text
		}
	}
	return jsPrimitiveText(text)
}

// hasJSLiteral reports whether v is a boolean, or a number whose text is how
// JavaScript spells it. NaN and the infinities are no JSON, and the digits of
// an int64 past 2^53 are another number in JavaScript.
func hasJSLiteral(v any) bool {
	text := ToString(v)
	switch kind := reflect.ValueOf(v).Kind(); {
	case kind == reflect.Bool:
		return text == "true" || text == "false"
	case kind >= reflect.Int && kind <= reflect.Float64:
		n, err := strconv.ParseFloat(text, 64)
		return err == nil && !math.IsNaN(n) && !math.IsInf(n, 0) && numberString(n) == text
	}
	return false
}

// ToFloat64 is ToInt's float64 counterpart — see ToInt.
func ToFloat64(v any) float64 { return toFloat64(v) }

// =============================================================================
// Internal Helpers
// =============================================================================

func toFloat64(v any) float64 {
	switch n := v.(type) {
	case int:
		return float64(n)
	case int8:
		return float64(n)
	case int16:
		return float64(n)
	case int32:
		return float64(n)
	case int64:
		return float64(n)
	case uint:
		return float64(n)
	case uint8:
		return float64(n)
	case uint16:
		return float64(n)
	case uint32:
		return float64(n)
	case uint64:
		return float64(n)
	case float32:
		return float64(n)
	case float64:
		return n
	default:
		return 0
	}
}

func toInt(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int8:
		return int(n)
	case int16:
		return int(n)
	case int32:
		return int(n)
	case int64:
		return int(n)
	case uint:
		return int(n)
	case uint8:
		return int(n)
	case uint16:
		return int(n)
	case uint32:
		return int(n)
	case uint64:
		return int(n)
	case float32:
		return int(n)
	case float64:
		return int(n)
	default:
		return 0
	}
}

// integerArg reads an integer argument of a JS method (`slice`'s start,
// `repeat`'s count, `toFixed`'s digits, …) as `ToIntegerOrInfinity` does:
// a TS `number` reaches the template as a float64 field, so a fraction
// truncates toward zero, NaN is 0, and an infinity clamps to a bound past
// any length. Go ints pass through.
// utf16Units returns s as JS sees it: a sequence of UTF-16 code units.
// String positions in JS (`indexOf`, `at`, `startsWith`'s position, …)
// count these units, so a BMP character such as '本' is one unit and an
// astral one such as '😀' is two (#3613). Invalid UTF-8 bytes decode to
// U+FFFD first.
func utf16Units(s string) []uint16 {
	return utf16.Encode([]rune(s))
}

// clampUnitPos clamps a JS string position to `[0, length]`, the
// `String.prototype` position rule (unlike arrays, a negative position
// does not count from the end).
func clampUnitPos(pos, length int) int {
	if pos < 0 {
		return 0
	}
	if pos > length {
		return length
	}
	return pos
}

// hasUnitsAt reports whether `needle` occurs in `hay` starting at unit
// offset `at`. An out-of-range offset never matches.
func hasUnitsAt(hay, needle []uint16, at int) bool {
	if at < 0 || at+len(needle) > len(hay) {
		return false
	}
	for i, u := range needle {
		if hay[at+i] != u {
			return false
		}
	}
	return true
}

func integerArg(v any) int {
	if isIntLike(v) {
		return toInt(v)
	}
	n := Number(v)
	switch {
	case math.IsNaN(n):
		return 0
	case n >= 1<<53:
		return 1 << 53
	case n <= -(1 << 53):
		return -(1 << 53)
	}
	return int(n)
}

func isIntLike(v any) bool {
	switch v.(type) {
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		return true
	default:
		return false
	}
}

func toString(v any) string {
	switch s := v.(type) {
	case string:
		return s
	case int:
		return strconv.Itoa(s)
	case int64:
		return strconv.FormatInt(s, 10)
	case float64:
		return numberString(s)
	case bool:
		return strconv.FormatBool(s)
	default:
		rv := reflect.ValueOf(v)
		if rv.Kind() == reflect.Slice || rv.Kind() == reflect.Array {
			// JS `Array.prototype.toString` is `this.join(',')`, applied
			// recursively — a nested array element stringifies the same
			// way rather than via Go's `%v`. Reached via `Join`/`ConcatStr`
			// on an element that is itself an array (e.g. `.flat(0)`'s
			// shallow copy joined afterwards, #2262).
			parts := make([]string, rv.Len())
			for i := 0; i < rv.Len(); i++ {
				parts[i] = toString(rv.Index(i).Interface())
			}
			return strings.Join(parts, ",")
		}
		return ""
	}
}

// =============================================================================
// searchParams() — request-scoped environment signal (router v0.5, #1922)
// =============================================================================

// SearchParams is the SSR view of the request query string behind the
// reactive searchParams() environment signal. The route handler builds it
// from the request URL and assigns it to the component's SearchParams input
// field; the generated template reads it via `.SearchParams.Get "key"`.
//
// The zero value is an empty query (url.Values.Get tolerates a nil map), so a
// render with no request query — e.g. the adapter conformance harness, which
// issues no query string — resolves every key to "", which the template's
// `or`/`??` fallback turns into the author's default.
type SearchParams struct {
	values url.Values
}

// NewSearchParams parses a raw query string (with or without a leading "?")
// into a SearchParams. A malformed query yields an empty set rather than an
// error, mirroring the browser's URLSearchParams, which never throws on junk.
//
// Typical handler use (net/http):
//
//	in := MyComponentInput{SearchParams: bf.NewSearchParams(r.URL.RawQuery)}
func NewSearchParams(raw string) SearchParams {
	raw = strings.TrimPrefix(raw, "?")
	values, err := url.ParseQuery(raw)
	if err != nil {
		values = url.Values{}
	}
	return SearchParams{values: values}
}

// Get returns the first value associated with key, or "" when the key is
// absent. This mirrors url.Values.Get, which also returns "" for a
// present-but-empty value (`?sort=`). Safe on the zero value (nil map).
//
// This is not byte-for-byte URLSearchParams.get under the template's `??`
// lowering. JS distinguishes absent (`null`) from present-but-empty (`""`):
// `null ?? d` yields the default, but `"" ?? d` keeps the empty string. The
// Go adapter lowers `??` to the `or` builtin — Go templates have no
// null-coalescing operator — so here BOTH an absent key and a present-but-
// empty value fall back to the author's default. The conformance fixture only
// exercises the absent-key default, where the two runtimes agree; the
// empty-string divergence is the same general `?? → or` limitation that
// applies to any `x ?? default` the Go adapter lowers.
func (s SearchParams) Get(key string) string {
	return s.values.Get(key)
}
