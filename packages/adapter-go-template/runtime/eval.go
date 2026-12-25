package bf

import (
	"encoding/json"
	"errors"
	"maps"
	"math"
	"math/big"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// =============================================================================
// Lightweight ParsedExpr evaluator (issue #2018)
// =============================================================================
//
// Templates cannot carry a lambda in expression position, which is why the
// adapter historically special-cased higher-order callbacks (reduce / sort /
// map / filter / find) into fixed shapes (bf_sort's comparator catalogue,
// bf_reduce's +/* fold). This evaluator replaces that ad-hoc list: a callback
// BODY is carried as a pure `ParsedExpr` subtree (the same structured IR the
// compiler already produces) and evaluated here against an environment
// (`{acc, item, …captured free vars}`).
//
// Scope: higher-order callback bodies only. Ordinary expressions stay lowered
// to template-native syntax — this is NOT a general expression engine.
//
// The accepted pure subset and its semantics (evaluation order, coercion,
// equality, allowed operators / builtins) are documented in spec/compiler.md
// ("ParsedExpr Evaluator Semantics") and pinned isomorphically by the golden
// vectors in packages/adapter-tests/vectors/eval-vectors.json (shared
// with the Perl evaluator). The coercion rules below are the literal JS rules
// (ToNumber / ToString / ToBoolean) — deliberately NOT the divergent
// bf->string / bf_reduce helper conventions — so the contract is unambiguous
// and the backends stay byte-isomorphic.
//
// String semantics operate on Unicode code points / UTF-8 bytes: `.length`
// counts code points and relational `<`/`>` compares byte order. This equals
// the JS reference (UTF-16 code units) across the BMP — the range template
// data uses — and matches the Perl evaluator exactly (the primary "same input
// → same output" contract is between the two SSR backends). Astral-plane
// characters (where JS counts a surrogate pair as length 2 and orders by
// surrogate code units) are a documented divergence region, alongside the
// already-documented non-ASCII relational / localeCompare carve-outs
// (spec/compiler.md). Both backends stay equal; only the JS reference differs,
// and no corpus vector exercises the astral range.

// EvalExpr evaluates a pure ParsedExpr (carried as its JSON encoding) against
// env. The result is a value in the JSON domain: a number (Go int or float64 —
// both are the single JS number type; e.g. `.length` returns int, arithmetic
// returns float64), string, bool, nil, []any, map[string]any, or SourceMap. A malformed
// tree yields nil.
func EvalExpr(exprJSON string, env map[string]any) any {
	var node any
	if err := json.Unmarshal([]byte(exprJSON), &node); err != nil {
		return nil
	}
	return EvalNode(node, env)
}

// EvalNode evaluates an already-decoded ParsedExpr node (a map[string]any with
// a "kind" discriminator) against env. Exported so callers that already hold a
// decoded tree (e.g. the golden-vector harness) skip a re-marshal.
func EvalNode(node any, env map[string]any) any {
	n, ok := node.(map[string]any)
	if !ok {
		return nil
	}
	kind, _ := n["kind"].(string)
	switch kind {
	case "literal":
		return n["value"]

	case "identifier":
		name, _ := n["name"].(string)
		if v, ok := env[name]; ok {
			return v
		}
		// The unbound `undefined` identifier is the constant.
		if name == "undefined" {
			return Undefined
		}
		return nil

	case "binary":
		op, _ := n["op"].(string)
		return evalBinary(op, EvalNode(n["left"], env), EvalNode(n["right"], env))

	case "unary":
		op, _ := n["op"].(string)
		return evalUnary(op, EvalNode(n["argument"], env))

	case "logical":
		return evalLogicalNode(n, env)

	case "conditional":
		if evalTruthy(EvalNode(n["test"], env)) {
			return EvalNode(n["consequent"], env)
		}
		return EvalNode(n["alternate"], env)

	case "member":
		return evalMemberNode(n, env)

	case "index-access":
		return evalReadIndex(EvalNode(n["object"], env), EvalNode(n["index"], env))

	case "call":
		return evalCallNode(n, env)

	case "template-literal":
		return evalTemplateLiteralNode(n, env)

	case "array-literal":
		elems, _ := n["elements"].([]any)
		out := make([]any, len(elems))
		for i, e := range elems {
			out[i] = EvalNode(e, env)
		}
		return out

	case "object-literal":
		return evalObjectLiteral(n["properties"], env)

	case "array-method":
		return evalArrayMethod(n, env)
	}
	// arrow-fn / higher-order / unsupported: a callback body containing these
	// is refused upstream (BF101); never reached here.
	return nil
}

func evalLogicalNode(n map[string]any, env map[string]any) any {
	op, _ := n["op"].(string)
	left := EvalNode(n["left"], env)
	switch op {
	case "&&":
		if !evalTruthy(left) {
			return left
		}
		return EvalNode(n["right"], env)
	case "||":
		if evalTruthy(left) {
			return left
		}
		return EvalNode(n["right"], env)
	case "??":
		if isNullish(left) {
			return EvalNode(n["right"], env)
		}
		return left
	}
	return nil
}

func evalMemberNode(n map[string]any, env map[string]any) any {
	prop, _ := n["property"].(string)
	obj := EvalNode(n["object"], env)
	if n["computed"] == true {
		if _, isIndex := fieldAsIndex(prop); isIndex {
			return evalReadIndex(obj, prop)
		}
	}
	return evalReadProperty(obj, prop)
}

func evalCallNode(n map[string]any, env map[string]any) any {
	// A nested `.map(cb)` / `.filter(cb)` callback call (#2094): syntactically
	// a `call` whose callee is `<recv>.map`/`<recv>.filter` and whose first
	// argument is an `arrow` — the SAME shape `asCallbackMethodCall`
	// recognizes at compile time, and the shape the `eval-vectors.json`
	// golden corpus itself carries (it stores the genuine `ParsedExpr`, not
	// a bespoke wrapper). Checked BEFORE the builtin-callee gate below,
	// since `<recv>.map` would otherwise resolve to a non-builtin member
	// callee and refuse.
	if method, objNode, arrowNode, ok := evalArrayCallbackCall(n); ok {
		return evalArrayCallback(method, objNode, arrowNode, env)
	}
	name := evalBuiltinName(n["callee"])
	if name == "" {
		return nil
	}
	rawArgs, _ := n["args"].([]any)
	args := make([]any, len(rawArgs))
	for i, a := range rawArgs {
		args[i] = EvalNode(a, env)
	}
	return evalCallBuiltin(name, args)
}

func evalTemplateLiteralNode(n map[string]any, env map[string]any) any {
	parts, _ := n["parts"].([]any)
	var sb strings.Builder
	for _, p := range parts {
		pm, _ := p.(map[string]any)
		if t, _ := pm["type"].(string); t == "string" {
			s, _ := pm["value"].(string)
			sb.WriteString(s)
		} else {
			sb.WriteString(evalToString(EvalNode(pm["expr"], env)))
		}
	}
	return sb.String()
}

func evalArrayMethod(n map[string]any, env map[string]any) any {
	method, _ := n["method"].(string)
	recv := EvalNode(n["object"], env)
	rawArgs, _ := n["args"].([]any)
	args := make([]any, len(rawArgs))
	for i, arg := range rawArgs {
		args[i] = EvalNode(arg, env)
	}
	switch method {
	case "includes":
		if len(args) == 1 {
			return evalIncludes(recv, args[0])
		}
	case "join":
		if len(args) == 0 {
			return evalJoin(recv, ",")
		}
		if len(args) == 1 {
			return evalJoin(recv, evalToString(args[0]))
		}
	case "at":
		if len(args) == 1 {
			return At(recv, args[0])
		}
	case "slice":
		if len(args) == 1 || len(args) == 2 {
			return Slice(recv, args[0], args[1:]...)
		}
	case "toLowerCase":
		return Lower(recv)
	case "toUpperCase":
		return Upper(recv)
	case "trim":
		return Trim(recv)
	}
	return nil
}

// evalArrayCallbackCall reports whether the decoded `call` node `n` is a
// nested `.map(cb)` / `.filter(cb)` callback call (#2094): its callee is a
// non-computed member `<recv>.map`/`<recv>.filter` and its first argument is
// an `arrow` node. Returns the method name, the (still-encoded) receiver
// object node, and the (still-encoded) arrow node.
func evalArrayCallbackCall(n map[string]any) (method string, object any, arrow map[string]any, ok bool) {
	callee, _ := n["callee"].(map[string]any)
	if callee == nil || callee["kind"] != "member" {
		return "", nil, nil, false
	}
	if computed, _ := callee["computed"].(bool); computed {
		return "", nil, nil, false
	}
	prop, _ := callee["property"].(string)
	if prop != "map" && prop != "filter" {
		return "", nil, nil, false
	}
	rawArgs, _ := n["args"].([]any)
	if len(rawArgs) == 0 {
		return "", nil, nil, false
	}
	arrowNode, _ := rawArgs[0].(map[string]any)
	if arrowNode == nil || arrowNode["kind"] != "arrow" {
		return "", nil, nil, false
	}
	return prop, callee["object"], arrowNode, true
}

// evalArrayCallback executes a nested `.map`/`.filter` callback call: evaluates
// the receiver, then evaluates the arrow body per element in a CHILD env that
// binds the arrow's first param to the element and (when the arrow declares a
// second param) the second to the integer index — both 1- and 2-param arrows
// are supported. `map` keeps one result per element (order-preserving);
// `filter` keeps the elements whose body evaluates truthy. A non-array
// receiver degrades to nil (unreachable for a body the compiler validated,
// since the receiver of a nested `.map`/`.filter` is itself gated upstream).
func evalArrayCallback(method string, objectNode any, arrowNode map[string]any, env map[string]any) any {
	arr := toAnySlice(EvalNode(objectNode, env))
	if arr == nil {
		return nil
	}
	rawParams, _ := arrowNode["params"].([]any)
	params := make([]string, len(rawParams))
	for i, p := range rawParams {
		params[i], _ = p.(string)
	}
	body := arrowNode["body"]
	callCb := func(item any, index int) any {
		inner := make(map[string]any, len(env)+2)
		for k, v := range env {
			inner[k] = v
		}
		if len(params) > 0 {
			inner[params[0]] = item
		}
		if len(params) > 1 {
			inner[params[1]] = index
		}
		return EvalNode(body, inner)
	}
	if method == "map" {
		out := make([]any, len(arr))
		for i, item := range arr {
			out[i] = callCb(item, i)
		}
		return out
	}
	out := []any{}
	for i, item := range arr {
		if evalTruthy(callCb(item, i)) {
			out = append(out, item)
		}
	}
	return out
}

// evalJoin implements `.join(sep)`: elements ToString'd and joined; a
// null / undefined element joins as the empty string (matching JS
// `Array.prototype.join`, which skips null/undefined rather than rendering
// the literal string "null"/"undefined"). A non-array receiver degrades to
// the empty string (unreachable for a validated body).
func evalJoin(obj any, sep string) string {
	arr := toAnySlice(obj)
	if arr == nil {
		return ""
	}
	parts := make([]string, len(arr))
	for i, el := range arr {
		if isNullish(el) {
			parts[i] = ""
			continue
		}
		parts[i] = evalToString(el)
	}
	return strings.Join(parts, sep)
}

// ---------------------------------------------------------------------------
// JS coercion primitives (ToNumber / ToString / ToBoolean), pinned so the
// evaluator matches the JS reference. These are JS-faithful and intentionally
// distinct from the bf->string / Number helpers, which diverge (null → "",
// null/"" → NaN) for SSR-survival reasons that do not apply to the evaluator.
// ---------------------------------------------------------------------------

// jsDecimalNumberRe matches the JS StringToNumber decimal numeric literal
// grammar (ASCII digits only): optional sign, then integer/fraction digits,
// then an optional exponent. It deliberately excludes underscore digit
// separators, radix prefixes (0x/0o/0b), and hex-float forms — none of which
// are valid JS decimal numeric literals.
var jsDecimalNumberRe = regexp.MustCompile(`^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$`)

func evalToNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	case string:
		t := strings.TrimSpace(x)
		if t == "" {
			return 0
		}
		// Exact JS Infinity spellings (case-sensitive, no other aliases like
		// "infinity"/"inf" are valid JS numeric strings).
		switch t {
		case "Infinity", "+Infinity":
			return math.Inf(1)
		case "-Infinity":
			return math.Inf(-1)
		}
		// An unsigned radix-prefixed integer ("0x10" / "0o17" / "0b101") is
		// its value, as in JS; a signed one ("-0x10") is NaN.
		if f, ok := parseJSRadixInteger(t); ok {
			return f
		}
		// Decimal / exponent numeric strings parse JS-faithfully, including
		// overflow: strconv.ParseFloat rejects underscores, hex-floats, and
		// non-canonical "inf"/"nan" spellings via the anchored decimal-grammar
		// gate below, so those correctly yield NaN.
		if !jsDecimalNumberRe.MatchString(t) {
			return math.NaN()
		}
		f, err := strconv.ParseFloat(t, 64)
		if err == nil {
			return f
		}
		if errors.Is(err, strconv.ErrRange) {
			// ParseFloat still returns the correctly-signed ±Inf (or a
			// subnormal) as its best-effort value on overflow/underflow;
			// JS Number() on an overflowing decimal literal yields ±Infinity
			// (e.g. "1e1000" -> +Infinity), so surface that value as-is.
			return f
		}
		return math.NaN()
	default:
		if evalIsNumeric(v) {
			return toFloat64(v)
		}
		// A typed nil (slice, map, pointer) is JS null: Number(null) is 0.
		if isNull(v) {
			return 0
		}
		return math.NaN()
	}
}

// parseJSRadixInteger parses JS's NonDecimalIntegerLiteral ("0x1F",
// "0o17", "0b101", prefix in either case, no sign, no separators) into the
// double nearest its value, ties to even, as JS's StringToNumber rounds the
// mathematical value once (#3824 step 3): the digits convert to an exact
// big integer first, since accumulating them in a float64 rounds every
// prefix past 2^53 ("0x2000000000000101" would lose its low bits). A value
// past the largest double is +Inf. ok is false for any other string.
func parseJSRadixInteger(t string) (float64, bool) {
	if len(t) < 3 || t[0] != '0' {
		return 0, false
	}
	var base int
	switch t[1] {
	case 'x', 'X':
		base = 16
	case 'o', 'O':
		base = 8
	case 'b', 'B':
		base = 2
	default:
		return 0, false
	}
	digits := t[2:]
	// Validate by hand: big.Int.SetString would also accept a sign.
	for _, ch := range digits {
		var d int
		switch {
		case ch >= '0' && ch <= '9':
			d = int(ch - '0')
		case ch >= 'a' && ch <= 'f':
			d = int(ch-'a') + 10
		case ch >= 'A' && ch <= 'F':
			d = int(ch-'A') + 10
		default:
			return 0, false
		}
		if d >= base {
			return 0, false
		}
	}
	n, ok := new(big.Int).SetString(digits, base)
	if !ok {
		return 0, false
	}
	// SetInt sizes the precision to hold n exactly; Float64 then rounds to
	// nearest even and overflows to +Inf.
	f, _ := new(big.Float).SetInt(n).Float64()
	return f, true
}

// evalIsNumeric reports whether v is one of the Go numeric types (all of
// which are the single JS "number" type to the evaluator).
func evalIsNumeric(v any) bool {
	switch v.(type) {
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		return true
	}
	return false
}

func evalToString(v any) string {
	if isUndefined(v) {
		return "undefined"
	}
	// Host nil is JS null, a typed nil slice, map or pointer included
	// (`IsNull`): it is never an empty array or object.
	if isNilValue(v) {
		return "null"
	}
	// JS spells the non-finite doubles "Infinity" / "-Infinity" / "NaN"; the
	// runtime String() helper (fmt %v) would render "+Inf" / "-Inf" / "NaN",
	// so the non-finite cases are pinned here to stay JS-faithful (and match
	// the Perl evaluator's _to_string). Strings, bools and nil are JS-faithful
	// through String() (nil is already handled above as "null").
	//
	// Finite-number formatting is a documented divergence region. Go's fmt is
	// shortest-round-trip (it matches JS's *digits*, e.g. 0.1+0.2 →
	// "0.30000000000000004"), but its exponent threshold/padding differ from
	// JS Number::toString for very large / very small magnitudes (Go renders
	// 1e6 as "1e+06" where JS keeps "1000000", and "1e-07" vs JS "1e-7").
	// Perl's `%.15g` instead diverges on *precision* (the pinned helper-vector
	// "0.3" case). A fully JS-faithful Number::toString is not reimplemented
	// here because Perl has no shortest-round-trip formatter, so the three
	// could never all agree; the common integer / short-decimal range — what
	// arithmetic over template data produces — renders identically across all
	// three. Only the ±0 sign is normalised below, since it is cheap and the
	// realisticly-reachable case.
	if f, ok := v.(float64); ok {
		if math.IsNaN(f) {
			return "NaN"
		}
		if math.IsInf(f, 1) {
			return "Infinity"
		}
		if math.IsInf(f, -1) {
			return "-Infinity"
		}
		// JS `String(-0)` is "0", but fmt %v renders Go's negative zero as
		// "-0". `f == 0` matches both ±0, normalising to JS's spelling. (A
		// unary `-` on a zero operand is the way the evaluator can produce -0.)
		if f == 0 {
			return "0"
		}
	}
	// Array.prototype.toString is join(","): a nil element prints as "", and
	// a nested array flattens through its own join. A plain object prints as
	// "[object Object]" (ToPrimitive of an ordinary object).
	if rv, ok := objectValue(v); ok {
		if rv.Kind() == reflect.Slice || rv.Kind() == reflect.Array {
			parts := make([]string, rv.Len())
			for i := range parts {
				if el := rv.Index(i).Interface(); !isNullish(el) {
					parts[i] = evalToString(el)
				}
			}
			return strings.Join(parts, ",")
		}
		return "[object Object]"
	}
	return String(v)
}

// concatenates reports whether a `+` operand makes the `+` a concatenation.
func concatenates(v any) bool {
	if _, ok := v.(string); ok {
		return true
	}
	_, ok := objectValue(v)
	return ok
}

// objectValue reports whether v is a JS array or object (a slice, array,
// map or struct, through any pointer), which ToPrimitive turns into its
// ToString, so a `+` over it concatenates.
func objectValue(v any) (reflect.Value, bool) {
	// A date keeps its own spelling; it is not an ordinary object here.
	switch v.(type) {
	case time.Time, *time.Time:
		return reflect.Value{}, false
	}
	rv := reflect.ValueOf(v)
	for rv.IsValid() && rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return rv, false
		}
		rv = rv.Elem()
	}
	switch rv.Kind() {
	case reflect.Slice, reflect.Map:
		// A nil one is JS null, not an empty array or object.
		return rv, !rv.IsNil()
	case reflect.Array, reflect.Struct:
		return rv, true
	}
	return rv, false
}

func evalTruthy(v any) bool {
	return isTruthy(v)
}

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------

func evalBinary(op string, l, r any) any {
	switch op {
	case "+":
		// JS `+`: string concatenation once either operand is a string after
		// ToPrimitive (an array or object converts to its ToString), numeric
		// addition otherwise.
		if concatenates(l) || concatenates(r) {
			return evalToString(l) + evalToString(r)
		}
		return evalToNumber(l) + evalToNumber(r)
	case "-":
		return evalToNumber(l) - evalToNumber(r)
	case "*":
		return evalToNumber(l) * evalToNumber(r)
	case "/":
		return evalToNumber(l) / evalToNumber(r)
	case "%":
		return math.Mod(evalToNumber(l), evalToNumber(r))
	case "<", "<=", ">", ">=":
		return evalRelational(op, l, r)
	case "===":
		return evalStrictEq(l, r)
	case "!==":
		return !evalStrictEq(l, r)
	}
	// Loose equality / bitwise / shift are out of the subset.
	return nil
}

func evalRelational(op string, l, r any) bool {
	// JS Abstract Relational Comparison, shared with the template helpers
	// Lt / Le / Gt / Ge (compareJS): one implementation, two entry points.
	c, ok := compareJS(l, r)
	if !ok {
		return false
	}
	switch op {
	case "<":
		return c < 0
	case "<=":
		return c <= 0
	case ">":
		return c > 0
	case ">=":
		return c >= 0
	}
	return false
}

func evalStrictEq(l, r any) bool {
	// Strict `===`: equal JS type and value, no coercion. All numeric Go
	// types are the single JS "number" type, so int 2 === float64 2.
	// `undefined` equals only itself, never `null`.
	if lu, ru := isUndefined(l), isUndefined(r); lu || ru {
		return lu && ru
	}
	// `null` equals only itself; a typed nil slice, map or pointer is null.
	if ln, rn := isNilValue(l), isNilValue(r); ln || rn {
		return ln && rn
	}
	lnum := evalIsNumeric(l)
	rnum := evalIsNumeric(r)
	if lnum && rnum {
		lf, rf := toFloat64(l), toFloat64(r)
		if math.IsNaN(lf) || math.IsNaN(rf) {
			return false
		}
		return lf == rf
	}
	if lnum != rnum {
		return false
	}
	switch lv := l.(type) {
	case nil:
		return r == nil
	case string:
		rv, ok := r.(string)
		return ok && rv == lv
	case bool:
		rv, ok := r.(bool)
		return ok && rv == lv
	}
	// Non-primitive operands (arrays / objects) are outside the subset: the JS
	// reference refuses `===` on them, and the compiler refuses with BF101 a
	// `===` over an operand it can prove may be an object or array
	// (`refuseNonPrimitiveStrictEquality`, #3824 step 8). An operand it could
	// not type returns false here: templates cannot model JS reference
	// identity.
	return false
}

// evalSameValueZero implements `Array.prototype.includes`'s membership
// comparison: `===` except `NaN` equals itself (JS's SameValueZero). Reuses
// evalStrictEq — the one divergence, both operands NaN, is checked first;
// every other pair (including "one NaN, one not") falls through to the same
// equality `evalBinary`'s `===` uses, so the two operators stay in lockstep.
func evalSameValueZero(a, b any) bool {
	if evalIsNumeric(a) && evalIsNumeric(b) {
		af, bf := toFloat64(a), toFloat64(b)
		if math.IsNaN(af) && math.IsNaN(bf) {
			return true
		}
	}
	return evalStrictEq(a, b)
}

// evalIncludes implements `.includes(needle)`, shared between
// `Array.prototype.includes` (SameValueZero membership over a slice/array
// receiver) and `String.prototype.includes` (substring search), mirroring
// the receiver-type dispatch the SSR template lowering already does
// (`bf_includes`). Any other receiver type is not a JS `.includes` target;
// this degrades to false rather than panicking (there is no receiver here
// for which JS itself would throw), matching the JS reference
// (eval-reference.ts `includes`).
func evalIncludes(obj, needle any) bool {
	if arr := toAnySlice(obj); arr != nil {
		for _, el := range arr {
			if evalSameValueZero(el, needle) {
				return true
			}
		}
		return false
	}
	if s, ok := obj.(string); ok {
		return strings.Contains(s, evalToString(needle))
	}
	return false
}

func evalUnary(op string, v any) any {
	switch op {
	case "!":
		return !evalTruthy(v)
	case "-":
		return -evalToNumber(v)
	case "+":
		return evalToNumber(v)
	}
	return nil
}

// ---------------------------------------------------------------------------
// Built-in calls (the deterministic allowlist). Locale-sensitive builtins
// (localeCompare) are deliberately excluded to keep the backends isomorphic.
// ---------------------------------------------------------------------------

// evalBuiltinName resolves a `call` callee to its builtin name (e.g.
// "Math.max"), or "" if the callee is not an allowlisted builtin reference.
func evalBuiltinName(callee any) string {
	cm, ok := callee.(map[string]any)
	if !ok {
		return ""
	}
	switch cm["kind"] {
	case "identifier":
		name, _ := cm["name"].(string)
		return name
	case "member":
		if computed, _ := cm["computed"].(bool); computed {
			return ""
		}
		obj, _ := cm["object"].(map[string]any)
		if obj == nil || obj["kind"] != "identifier" {
			return ""
		}
		objName, _ := obj["name"].(string)
		prop, _ := cm["property"].(string)
		return objName + "." + prop
	}
	return ""
}

// evalMathRound rounds a half toward +Infinity (JS Math.round: 2.5→3,
// -2.5→-2), matching the existing `round` helper rather than Go's math.Round.
func evalMathRound(n float64) float64 {
	// floor(n+0.5) yields +0 for x in [-0.5, -0], where JS Math.round returns
	// -0. That sign is only observable through a subsequent division
	// (`1 / Math.round(-0.5)` is -Infinity in JS, +Infinity here) — through
	// ToString both ±0 render "0". It is left as +0 deliberately: the two SSR
	// backends must stay equal, and Perl can't reproduce the -0 divisor sign
	// without fragile, version-dependent zero handling (its native `/` even
	// dies on a zero divisor). So Math.round's -0 is a JS-reference-only
	// divergence region, like the astral-plane / radix-string carve-outs.
	return math.Floor(n + 0.5)
}

func evalCallBuiltin(name string, args []any) any {
	switch name {
	case "Math.max":
		if len(args) == 0 {
			return math.Inf(-1)
		}
		m := evalToNumber(args[0])
		for _, a := range args[1:] {
			m = math.Max(m, evalToNumber(a))
		}
		return m
	case "Math.min":
		if len(args) == 0 {
			return math.Inf(1)
		}
		m := evalToNumber(args[0])
		for _, a := range args[1:] {
			m = math.Min(m, evalToNumber(a))
		}
		return m
	case "Math.abs":
		return math.Abs(evalToNumber(arg0(args)))
	case "Math.floor":
		return math.Floor(evalToNumber(arg0(args)))
	case "Math.ceil":
		return math.Ceil(evalToNumber(arg0(args)))
	case "Math.round":
		return evalMathRound(evalToNumber(arg0(args)))
	case "String":
		return evalToString(arg0(args))
	case "Number":
		return evalToNumber(arg0(args))
	case "Boolean":
		return evalTruthy(arg0(args))
	}
	// Any other callee is outside the subset (refused upstream).
	return nil
}

func arg0(args []any) any {
	if len(args) == 0 {
		return nil
	}
	return args[0]
}

// ---------------------------------------------------------------------------
// Member / index access
// ---------------------------------------------------------------------------

func evalReadProperty(obj any, key string) any {
	switch o := obj.(type) {
	case string:
		if key == "length" {
			// Code-point count (== JS UTF-16 length across the BMP, == Perl
			// `length`). RuneCountInString avoids the []rune allocation since
			// this can run inside comparator / reducer evaluation.
			return utf8.RuneCountInString(o)
		}
		return Undefined
	case []any:
		if key == "length" {
			return len(o)
		}
		return Undefined
	case map[string]any:
		// Case-variant lookup: a callback body reads the raw JS property
		// (`t.duration`), but test data / Go-keyed maps may carry PascalCase
		// keys (`{"Duration": …}`). Reuse the field reader the sort / reduce
		// helpers use — it resolves `duration` → `Duration` and reads a
		// genuinely missing key as undefined.
		return getFieldValue(o, key)
	case nil:
		return Undefined
	default:
		// A typed slice from real template data (a struct's `[]string`
		// field) has a length too, not a `length` field (#3447).
		if key == "length" {
			if rv := reflect.ValueOf(obj); rv.Kind() == reflect.Slice || rv.Kind() == reflect.Array {
				return rv.Len()
			}
		}
		// Real template data (Go structs): reuse the field reader the sort /
		// reduce helpers use, which handles case-variant keys.
		return getFieldValue(obj, key)
	}
}

// ---------------------------------------------------------------------------
// Evaluator-driven higher-order folds (the generalization of bf_reduce /
// bf_sort onto the evaluator)
//
// These prove the evaluator subsumes the special-cased callback catalogue:
// the callback BODY is carried as a pure ParsedExpr (JSON) and evaluated per
// element against an environment, so the op restriction (bf_reduce's +/*),
// the acc-canonical form, and the comparator pattern restriction (bf_sort)
// all disappear — any pure reducer / comparator body works. They are the
// runtime half of the integration; the compiler-side emit migration (carrying
// callback bodies as ParsedExpr) and the byte-equal divergence decision for
// the string-`localeCompare` sort path (won't-fix for byte-equal SSR, see
// spec/compiler.md Known limitations) are the remaining follow-up.
// ---------------------------------------------------------------------------

// ToSlice is an evaluated value as a []any: the elements of a slice or array,
// nil for anything else. A constructor seed whose field is []any takes an
// array the evaluator built (`EvalExpr` / `FoldEval` return `any`) through it.
func ToSlice(v any) []any {
	return toAnySlice(v)
}

// toAnySlice copies a reflect-iterable receiver into a fresh []any, returning
// nil for a non-slice/array (matching the bf_sort / bf_reduce nil-tolerance).
func toAnySlice(items any) []any {
	v := reflect.ValueOf(items)
	// A nil interface yields an invalid Value (Kind() == Invalid, not a
	// panic), so the Slice/Array guard below already tolerates nil; the
	// explicit IsValid check just documents the nil-tolerance intent.
	if !v.IsValid() || (v.Kind() != reflect.Slice && v.Kind() != reflect.Array) {
		return nil
	}
	out := make([]any, v.Len())
	for i := range out {
		out[i] = v.Index(i).Interface()
	}
	return out
}

// FoldEval folds items into a value via the ParsedExpr evaluator. The reducer
// body is a pure ParsedExpr (JSON) evaluated against `{accName: acc, itemName:
// item}` plus the captured free vars in `baseEnv` for each element; `init`
// seeds the accumulator and `direction` is "left" (reduce) or "right"
// (reduceRight). This is the evaluator-based generalization of bf_reduce — any
// reducer body, not just the `+`/`*` arithmetic catalogue, and `acc` may
// appear anywhere in the body. `baseEnv` may be nil when the body captures no
// outer references; the accName / itemName keys shadow any same-named base key.
func FoldEval(items any, bodyJSON, accName, itemName string, init any, direction string, baseEnv map[string]any) any {
	var body any
	if err := json.Unmarshal([]byte(bodyJSON), &body); err != nil {
		return init
	}
	arr := toAnySlice(items)
	if direction == "right" {
		for i, j := 0, len(arr)-1; i < j; i, j = i+1, j-1 {
			arr[i], arr[j] = arr[j], arr[i]
		}
	}
	acc := init
	// Seed the env from the captured free vars once; acc / item are
	// overwritten each iteration (constant base keys carry through).
	env := make(map[string]any, len(baseEnv)+2)
	for k, v := range baseEnv {
		env[k] = v
	}
	for _, item := range arr {
		env[accName] = acc
		env[itemName] = item
		acc = EvalNode(body, env)
	}
	return acc
}

// SortEval returns a new stable-sorted slice ordered by a ParsedExpr
// comparator body (JSON) evaluated against `{paramA: a, paramB: b}` plus the
// captured free vars in `baseEnv` to a number (negative / zero / positive,
// like a JS comparator). This is the evaluator-based generalization of bf_sort
// — any comparator body, not just the subtraction / relational-ternary
// catalogue. `baseEnv` may be nil. Non-mutating.
func SortEval(items any, cmpJSON, paramA, paramB string, baseEnv map[string]any) []any {
	arr := toAnySlice(items)
	if arr == nil {
		return nil
	}
	var cmp any
	if err := json.Unmarshal([]byte(cmpJSON), &cmp); err != nil {
		return arr
	}
	// One env seeded from the captured free vars; the two operand keys are
	// overwritten per comparison (the comparator runs synchronously).
	env := make(map[string]any, len(baseEnv)+2)
	for k, v := range baseEnv {
		env[k] = v
	}
	// JS sorts every `undefined` element to the end without calling the
	// comparator on it.
	arr, tail := splitUndefined(arr)
	sort.SliceStable(arr, func(i, j int) bool {
		env[paramA] = arr[i]
		env[paramB] = arr[j]
		return evalToNumber(EvalNode(cmp, env)) < 0
	})
	return append(arr, tail...)
}

// ---------------------------------------------------------------------------
// Evaluator-driven higher-order predicates (#2018, P2) — the generalization
// of bf_filter / bf_find / bf_find_index / bf_every / bf_some onto the
// evaluator. The predicate BODY travels as a pure ParsedExpr (JSON) and is
// evaluated per element against `{param: item}` plus the captured free vars in
// `baseEnv`, lifting the field-equality / truthiness restriction of the
// special-cased helpers to any pure predicate. `baseEnv` may be nil.
// ---------------------------------------------------------------------------

// decodeEvalBody unmarshals a serialized ParsedExpr body; ok is false on bad
// JSON (only reachable by a corrupt emit — the adapter always emits valid JSON).
func decodeEvalBody(bodyJSON string) (any, bool) {
	var body any
	if err := json.Unmarshal([]byte(bodyJSON), &body); err != nil {
		return nil, false
	}
	return body, true
}

// seedPredEnv copies the captured free vars into a fresh env with room for the
// single predicate param, which the callers overwrite per element.
func seedPredEnv(baseEnv map[string]any) map[string]any {
	env := make(map[string]any, len(baseEnv)+1)
	for k, v := range baseEnv {
		env[k] = v
	}
	return env
}

// FilterEval returns a new slice of the elements for which the predicate body
// evaluates truthy — the evaluator generalization of bf_filter. Returns a
// non-nil empty slice when nothing matches (so a downstream `range` / `bf_join`
// sees a real slice); returns nil only on a bad body.
func FilterEval(items any, predJSON, param string, baseEnv map[string]any) []any {
	pred, ok := decodeEvalBody(predJSON)
	if !ok {
		return nil
	}
	env := seedPredEnv(baseEnv)
	out := []any{}
	for _, item := range toAnySlice(items) {
		env[param] = item
		if evalTruthy(EvalNode(pred, env)) {
			out = append(out, item)
		}
	}
	return out
}

// EveryEval reports whether every element satisfies the predicate (vacuously
// true for an empty receiver, like JS) — the generalization of bf_every.
func EveryEval(items any, predJSON, param string, baseEnv map[string]any) bool {
	pred, ok := decodeEvalBody(predJSON)
	if !ok {
		return false
	}
	env := seedPredEnv(baseEnv)
	for _, item := range toAnySlice(items) {
		env[param] = item
		if !evalTruthy(EvalNode(pred, env)) {
			return false
		}
	}
	return true
}

// SomeEval reports whether any element satisfies the predicate (false for an
// empty receiver, like JS) — the generalization of bf_some.
func SomeEval(items any, predJSON, param string, baseEnv map[string]any) bool {
	pred, ok := decodeEvalBody(predJSON)
	if !ok {
		return false
	}
	env := seedPredEnv(baseEnv)
	for _, item := range toAnySlice(items) {
		env[param] = item
		if evalTruthy(EvalNode(pred, env)) {
			return true
		}
	}
	return false
}

// FindEval returns the first element satisfying the predicate, or Undefined
// when none does — the generalization of bf_find. `forward` false searches
// from the end (findLast).
func FindEval(items any, predJSON, param string, forward bool, baseEnv map[string]any) any {
	pred, ok := decodeEvalBody(predJSON)
	if !ok {
		return Undefined
	}
	env := seedPredEnv(baseEnv)
	arr := toAnySlice(items)
	for n := range arr {
		i := n
		if !forward {
			i = len(arr) - 1 - n
		}
		env[param] = arr[i]
		if evalTruthy(EvalNode(pred, env)) {
			return arr[i]
		}
	}
	return Undefined
}

// FindIndexEval returns the index of the first element satisfying the predicate,
// or -1 when none does — the generalization of bf_find_index. `forward` false
// searches from the end (findLastIndex).
func FindIndexEval(items any, predJSON, param string, forward bool, baseEnv map[string]any) int {
	pred, ok := decodeEvalBody(predJSON)
	if !ok {
		return -1
	}
	env := seedPredEnv(baseEnv)
	arr := toAnySlice(items)
	for n := range arr {
		i := n
		if !forward {
			i = len(arr) - 1 - n
		}
		env[param] = arr[i]
		if evalTruthy(EvalNode(pred, env)) {
			return i
		}
	}
	return -1
}

// FlatMapEval projects each element through the projection body (a pure
// ParsedExpr JSON evaluated against `{param: item}` + baseEnv) and flattens the
// results one level — the evaluator generalization of bf_flat_map /
// bf_flat_map_tuple. A projection that yields a slice contributes its elements;
// any other value contributes itself (matching JS `.flatMap`, where a non-array
// return is kept as a single element). Returns a non-nil empty slice on a bad
// body so a downstream `range` / `bf_join` sees a real slice.
func FlatMapEval(items any, projJSON, param string, baseEnv map[string]any) []any {
	proj, ok := decodeEvalBody(projJSON)
	if !ok {
		return []any{}
	}
	env := seedPredEnv(baseEnv)
	out := []any{}
	for _, item := range toAnySlice(items) {
		env[param] = item
		v := EvalNode(proj, env)
		// Flatten any slice/array kind one level, not just []any: real Go
		// template data projects a field like `i.tags` to a typed slice
		// (`[]string` / `[]int`), which `toAnySlice` normalizes to []any. A
		// non-slice value (string / number / struct / nil) contributes itself,
		// matching JS `.flatMap` (a non-array return is kept as one element).
		if sub := toAnySlice(v); sub != nil {
			out = append(out, sub...)
		} else {
			out = append(out, v)
		}
	}
	return out
}

// MapEval projects each element through the projection body (a pure ParsedExpr
// JSON evaluated against `{param: item}` + baseEnv), keeping one result per
// element — the value-producing `.map(cb)` lowering (#2073). Unlike
// FlatMapEval there is no flatten: a projection yielding a slice contributes
// that slice as a single element, matching JS `.map`. Returns a non-nil empty
// slice on a bad body so a downstream `range` / `bf_join` sees a real slice.
func MapEval(items any, projJSON, param string, baseEnv map[string]any) []any {
	proj, ok := decodeEvalBody(projJSON)
	if !ok {
		return []any{}
	}
	env := seedPredEnv(baseEnv)
	out := []any{}
	for _, item := range toAnySlice(items) {
		env[param] = item
		out = append(out, EvalNode(proj, env))
	}
	return out
}

// Env builds the captured-free-var environment for FoldEval / SortEval from a
// flat key, value, key, value, … argument list — the adapter emits
// `bf_env "k1" v1 "k2" v2 …` for the free variables a callback body references
// beyond its own params. An odd trailing key with no value is ignored; with no
// pairs it returns an empty (non-nil) map, the no-capture case. A non-string
// key (only reachable by a malformed template call, never by the adapter's
// quoted-literal emit) is skipped rather than collapsed into an `env[""]` slot.
func Env(pairs ...any) map[string]any {
	env := make(map[string]any, len(pairs)/2)
	for i := 0; i+1 < len(pairs); i += 2 {
		key, ok := pairs[i].(string)
		if !ok {
			continue
		}
		env[key] = pairs[i+1]
	}
	return env
}

// objectResult assembles the own keys of a JavaScript object literal. If any
// spread is source-keyed, reads of the result must also use exact keys.
type objectResult struct {
	fields map[string]any
	exact  bool
}

func (o *objectResult) spread(source any) {
	switch m := source.(type) {
	case map[string]any:
		maps.Copy(o.fields, m)
	case SourceMap:
		maps.Copy(o.fields, m)
		o.exact = true
	}
}

func (o objectResult) value() any {
	if o.exact {
		return SourceMap(o.fields)
	}
	return o.fields
}

func evalObjectLiteral(properties any, env map[string]any) any {
	props, _ := properties.([]any)
	out := objectResult{fields: make(map[string]any, len(props))}
	for _, p := range props {
		prop, _ := p.(map[string]any)
		if prop["kind"] == "spread" {
			out.spread(ownMembers(EvalNode(prop["expr"], env)))
			continue
		}
		key, _ := prop["key"].(string)
		out.fields[key] = EvalNode(prop["value"], env)
	}
	return out.value()
}

// ownMembers is a spread operand as the map its members spread from. A Go
// struct (a declared object prop) has its fields as members, under their JSON
// tags, which hold the source keys. An absent Opt field is no member. An
// optional field Go holds as a plain nil (`any`, `Record`, a mixed union) is
// copied as null, since nothing tells its absence from a passed null.
func ownMembers(operand any) any {
	if rv := reflect.Indirect(reflect.ValueOf(operand)); rv.Kind() == reflect.Struct {
		return Omit(operand)
	}
	return operand
}

func mergeObjects(sources []any) objectResult {
	out := objectResult{fields: make(map[string]any, len(sources))}
	for _, source := range sources {
		out.spread(source)
	}
	return out
}

// Merge overlays Go props bags, with later entries winning.
func Merge(sources ...any) map[string]any {
	return mergeObjects(sources).fields
}

// mergeObjectLiteral is the template-action counterpart to evalObjectLiteral.
func mergeObjectLiteral(sources ...any) any {
	return mergeObjects(sources).value()
}

// splitUndefined separates the Undefined elements of arr (in order) from the
// rest, for a sort that orders them last as JS does.
func splitUndefined(arr []any) (defined, undefined []any) {
	defined = make([]any, 0, len(arr))
	for _, el := range arr {
		if isUndefined(el) {
			undefined = append(undefined, el)
		} else {
			defined = append(defined, el)
		}
	}
	return defined, undefined
}

// evalReadIndex is JS `obj[index]`: the same implementation as the
// template helper `bf_get` (indexValue), so the callback evaluator and a
// template read cannot disagree on a key (spec/js-primitive-semantics.md,
// "ToPropertyKey and index read").
func evalReadIndex(obj any, index any) any {
	return indexValue(obj, index)
}
