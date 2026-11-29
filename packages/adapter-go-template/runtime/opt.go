package bf

import (
	"encoding"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// =============================================================================
// JS `undefined` and `null` as two values (spec/js-undefined-value.md, U8)
// =============================================================================
//
// Host nil is JS `null`. JS `undefined` is the singleton Undefined, created
// only at reads: a missing key, an index out of range, an `at` / `find`
// miss, `?.` over a nullish receiver, the `undefined` identifier, an omitted
// prop and an absent Opt. Decoded data is never walked, so a JSON `null`
// stays a Go nil.

// undefinedT is the type of Undefined; nothing else has it.
type undefinedT struct{}

// String prints Undefined as the empty string, which is what a JSX text
// child or an attribute renders for JS `undefined`.
func (*undefinedT) String() string { return "" }

// MarshalJSON writes Undefined as `null`, the spelling `JSON.stringify`
// gives an `undefined` array element. JSON drops an object member holding
// it before it reaches the encoder (see JSON).
func (*undefinedT) MarshalJSON() ([]byte, error) { return []byte("null"), nil }

// Undefined is JS `undefined`. It is a typed nil pointer, so text/template's
// `if` reads it as false and its `eq` / `ne` read it as nil, while Go's own
// `v == nil` does not: test it with IsUndefined / IsNullish.
var Undefined any = (*undefinedT)(nil)

// IsUndefined reports whether v is JS `undefined`.
func IsUndefined(v any) bool { return isUndefined(v) }

// IsNull reports whether v is JS `null`: a host nil (an untyped nil, or a
// typed nil pointer, slice, map, interface, func or channel) that is not
// Undefined.
func IsNull(v any) bool { return isNull(v) }

// IsNullish reports whether v is JS `null` or `undefined` (`v == null`).
func IsNullish(v any) bool { return isNullish(v) }

func isUndefined(v any) bool {
	_, ok := v.(*undefinedT)
	return ok
}

func isNull(v any) bool { return !isUndefined(v) && isNilValue(v) }

func isNullish(v any) bool { return isNilValue(v) }

// optState is the presence of an Opt.
type optState uint8

const (
	optAbsent optState = iota // zero value: the key is not passed
	optUndef                  // passed, value undefined (a forwarded `c={props.c}`)
	optNull
	optSet
)

// Opt is an optional or nullable prop (or loop-row field) of a generated
// Input struct: the four states JS has for a key, absent, present
// `undefined`, `null` and a value. The zero value is absent, so a host that
// leaves the field out passes nothing, as a JS caller omitting the prop.
//
//	in := ChipInput{Label: "x", C: bf.Some("primary")} // a value
//	in := ChipInput{Label: "x", C: bf.Null[string]()}  // null
//	in := ChipInput{Label: "x"}                        // omitted: undefined
//
// encoding/json decodes `{"c":null}` to Null and a missing key to absent, and
// the `omitzero` tag drops an absent or undefined field when it encodes.
type Opt[T any] struct {
	v T
	s optState
}

// Some is the Opt holding v.
func Some[T any](v T) Opt[T] { return Opt[T]{v: v, s: optSet} }

// Null is the Opt holding JS `null`.
func Null[T any]() Opt[T] { return Opt[T]{s: optNull} }

// Undef is the Opt holding a present JS `undefined` (`'k' in props` is true).
func Undef[T any]() Opt[T] { return Opt[T]{s: optUndef} }

// Passed reports whether the key is present: JS `'k' in props`.
func (o Opt[T]) Passed() bool { return o.s != optAbsent }

// IsZero reports whether the value is JS `undefined` (absent or present), so
// an `omitzero` member is dropped as `JSON.stringify` drops it.
func (o Opt[T]) IsZero() bool { return o.s <= optUndef }

// IsUndefined reports whether the value is JS `undefined` (absent or
// present): the case a destructure default applies to.
func (o Opt[T]) IsUndefined() bool { return o.s <= optUndef }

// IsSet reports whether the Opt holds a value (neither `undefined` nor
// `null`).
func (o Opt[T]) IsSet() bool { return o.s == optSet }

// Value is the held value, or T's zero value when the Opt holds none.
func (o Opt[T]) Value() T { return o.v }

// V is the JS value: Undefined, nil (null) or the value. Templates read an
// Opt field through it (`{{.Label.V}}`): text/template reads a struct as
// always true.
func (o Opt[T]) V() any {
	switch o.s {
	case optAbsent, optUndef:
		return Undefined
	case optNull:
		return nil
	}
	return o.v
}

// String prints the JS value as a text sink does (`String`): an Opt read
// without `.V` still renders its value.
func (o Opt[T]) String() string { return String(o.V()) }

// Forward is what a parent passes for `c={expr}`: the key is present even
// when the value is undefined.
func (o Opt[T]) Forward() Opt[T] {
	if o.s == optAbsent {
		o.s = optUndef
	}
	return o
}

// UnmarshalJSON decodes JSON `null` to Null and any other value to Some. A
// key the JSON object does not hold never reaches it, so it stays absent.
func (o *Opt[T]) UnmarshalJSON(b []byte) error {
	if string(b) == "null" {
		*o = Null[T]()
		return nil
	}
	o.s = optSet
	return json.Unmarshal(b, &o.v)
}

// MarshalJSON encodes the value, or `null` when the Opt holds none (an
// `omitzero` member holding `undefined` never reaches it).
func (o Opt[T]) MarshalJSON() ([]byte, error) {
	if o.s != optSet {
		return []byte("null"), nil
	}
	return json.Marshal(o.v)
}

// OptOf is the Opt for a JS value v: Undefined is a present `undefined`, a
// host nil is `null`, and anything else is the value, converted to T when it
// is a number or a value of the same kind under another named type. The
// generated constructors pass a computed child prop through it. It panics
// on a value T cannot hold, which a type-checked component never produces.
func OptOf[T any](v any) Opt[T] {
	if isUndefined(v) {
		return Undef[T]()
	}
	if t, ok := v.(T); ok {
		if isNilValue(v) {
			return Null[T]()
		}
		return Some(t)
	}
	if isNilValue(v) {
		return Null[T]()
	}
	target := reflect.TypeOf((*T)(nil)).Elem()
	rv := reflect.ValueOf(v)
	if convertible(rv, target) {
		return Some(rv.Convert(target).Interface().(T))
	}
	if t, ok := reshape[T](v); ok {
		return Some(t)
	}
	panic(fmt.Sprintf("bf.OptOf: a %T cannot be a %s", v, target))
}

// reshape is v, a slice, map or struct, as a T of another such type with the
// same JS shape (a row type of one component read as another's, or a
// decoded `[]any` as a typed slice), through its JSON form. False for a
// scalar on either side, or a v whose JSON doesn't decode as a T.
func reshape[T any](v any) (T, bool) {
	var out T
	target := reflect.TypeOf((*T)(nil)).Elem()
	if !isCompositeKind(reflect.TypeOf(v).Kind()) || !isCompositeKind(target.Kind()) {
		return out, false
	}
	// The one decision: a value JSON carries as it is converts through
	// encoding/json, with every rule of its decoding (custom decoders,
	// field resolution, key order, merging into a field two keys reach).
	// Only a value JSON cannot carry (a non-finite number, `undefined`, a Go
	// value whose JSON loses state) is reshaped member by member, falling
	// back to JSON where that walk refuses.
	if !jsonFaithful(v) {
		if rv, ok := reshapeJS(v, target); ok {
			return rv.Interface().(T), true
		}
	}
	return reshapeThroughJSON[T](v, target)
}

// reshapeThroughJSON is v decoded from its JSON into a T. JSON decoding
// allocates the elements of a pointer cycle forever, so a value that fills
// one fails here instead, as any other value T cannot hold; a cycle the
// value leaves `null` or absent decodes as nil.
func reshapeThroughJSON[T any](v any, target reflect.Type) (T, bool) {
	var out T
	if fillsPointerCycle(v, target) {
		return out, false
	}
	data, err := json.Marshal(v)
	if err != nil || json.Unmarshal(data, &out) != nil {
		return out, false
	}
	return out, true
}

// jsonFaithful reports a value JSON carries as it is: `null`, a boolean, a
// string, a finite number, and objects (`map[string]any`) and arrays
// (`[]any`) of them, as the evaluator builds them. Not `undefined`, a
// non-finite number, an Opt, or any other Go value, whose JSON form may
// drop what it holds.
func jsonFaithful(v any) bool {
	switch x := v.(type) {
	case nil, bool, string, int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		return true
	case float64:
		return !math.IsInf(x, 0) && !math.IsNaN(x)
	case float32:
		return !math.IsInf(float64(x), 0) && !math.IsNaN(float64(x))
	case map[string]any:
		for _, e := range x {
			if !jsonFaithful(e) {
				return false
			}
		}
		return true
	case []any:
		for _, e := range x {
			if !jsonFaithful(e) {
				return false
			}
		}
		return true
	}
	return false
}

// reshapeJS is v, a JS value the evaluator built (a source-keyed
// `map[string]any`, an `[]any`, their scalars), as a value of target, walked
// member by member instead of through JSON, which has no form for a
// non-finite number or a present `undefined`. A struct takes each field from
// the key its JSON name (else its name, ignoring case) names, a missing key
// leaving the zero value, as JSON decoding does; an Opt field and an
// `interface{}` take the JS value as it is. False for a value it does not
// walk, which the caller then reshapes through JSON.
func reshapeJS(v any, target reflect.Type) (reflect.Value, bool) {
	// The decisions, in order; each later one only sees what the earlier
	// ones left (#4057 review):
	//  1. an interface takes the value as it is (a nil collection as host nil);
	//  2. a value already of the target type passes through, unexported
	//     state included;
	//  3. an Opt takes the JS value itself, `undefined` and nil included;
	//  4. `undefined` is the zero value;
	//  5. a nil map or slice is JS `null`, apart from an empty one: the zero
	//     value, except for a type with its own decoder, which decodes `null`;
	//  6. a type with its own JSON decoding takes the value's JSON;
	//  7. a pointer (`*Opt[T]` included) points at the value reshaped into
	//     its element type;
	//  8. an object or an array is walked member by member;
	//  9. a scalar converts.
	if target.Kind() == reflect.Interface {
		if v == nil || isNilCollection(v) {
			return reflect.Zero(target), true
		}
		rv := reflect.ValueOf(v)
		return rv, rv.Type().Implements(target)
	}
	if v != nil && reflect.TypeOf(v) == target {
		return reflect.ValueOf(v), true
	}
	if ptr := reflect.New(target); ptr.Type().Implements(jsAssignerType) {
		ptr.Interface().(jsAssigner).assignJS(v)
		return ptr.Elem(), true
	}
	if isUndefined(v) {
		return reflect.Zero(target), true
	}
	customDecoder := hasCustomDecoder(target)
	if (v == nil || isNilCollection(v)) && !customDecoder {
		return reflect.Zero(target), true
	}
	if customDecoder {
		return decodeThroughJSON(v, target)
	}
	if target.Kind() == reflect.Pointer {
		return reshapeJSPointer(v, target)
	}
	switch src := v.(type) {
	case map[string]any:
		return reshapeObject(src, target)
	case []any:
		return reshapeArray(src, target)
	}
	rv := reflect.ValueOf(v)
	if convertible(rv, target) && !lossyIntConversion(rv, target) {
		return rv.Convert(target), true
	}
	return reflect.Value{}, false
}

// reshapeArray is reshapeJS for an array, into a slice.
func reshapeArray(src []any, target reflect.Type) (reflect.Value, bool) {
	if target.Kind() != reflect.Slice {
		return reflect.Value{}, false
	}
	out := reflect.MakeSlice(target, len(src), len(src))
	for i, e := range src {
		ev, ok := reshapeJS(e, target.Elem())
		if !ok {
			return reflect.Value{}, false
		}
		out.Index(i).Set(ev)
	}
	return out, true
}

var (
	jsonUnmarshalerType = reflect.TypeOf((*json.Unmarshaler)(nil)).Elem()
	textUnmarshalerType = reflect.TypeOf((*encoding.TextUnmarshaler)(nil)).Elem()
	jsAssignerType      = reflect.TypeOf((*jsAssigner)(nil)).Elem()
)

// hasCustomDecoder reports a type that decodes JSON its own way: it, or a
// pointer to it, is a json.Unmarshaler or an encoding.TextUnmarshaler
// (`json.RawMessage`, `time.Time`, `*T` of either). reshapeJS hands such a
// type its value's JSON instead of walking it, wherever it sits. Not an
// Opt, which decodes JSON too but is assigned the JS value itself, nor an
// interface.
func hasCustomDecoder(t reflect.Type) bool {
	// An Opt decodes JSON too, but takes the JS value itself; `*Opt[T]` is
	// a jsAssigner as it stands. A pointer to either is decided again, one
	// level down, when reshapeJSPointer reshapes into its element type, so
	// no walk down a pointer chain is needed (a recursive `type P *P` has
	// no end to reach).
	if t.Kind() == reflect.Interface || t.Implements(jsAssignerType) || reflect.PointerTo(t).Implements(jsAssignerType) {
		return false
	}
	for _, c := range []reflect.Type{t, reflect.PointerTo(t)} {
		if c.Implements(jsonUnmarshalerType) || c.Implements(textUnmarshalerType) {
			return true
		}
	}
	return false
}

// decodeThroughJSON is v decoded from its JSON form into a new target.
func decodeThroughJSON(v any, target reflect.Type) (reflect.Value, bool) {
	data, err := json.Marshal(v)
	if err != nil {
		return reflect.Value{}, false
	}
	out := reflect.New(target)
	if json.Unmarshal(data, out.Interface()) != nil {
		return reflect.Value{}, false
	}
	return out.Elem(), true
}

// reshapeJSPointer is reshapeJS into a pointer type (an optional nested
// object, `Opt[*T]`, or a `*Opt[T]`): a pointer to v reshaped into the
// pointed-to type. A v already of the pointer type and `undefined` are
// decided before it (reshapeJS steps 2 and 4).
func reshapeJSPointer(v any, target reflect.Type) (reflect.Value, bool) {
	// A pointer chain that comes back to itself (`type P *P`) has no
	// element a value could be reshaped into.
	if pointerCycle(target) {
		return reflect.Value{}, false
	}
	ev, ok := reshapeJS(v, target.Elem())
	if !ok {
		return reflect.Value{}, false
	}
	out := reflect.New(target.Elem())
	out.Elem().Set(ev)
	return out, true
}

// pointerCycle reports a pointer type whose chain of element types comes
// back to a type already on it (`type P *P`, `type A *B; type B *A`).
func pointerCycle(t reflect.Type) bool {
	seen := map[reflect.Type]bool{}
	for ; t.Kind() == reflect.Pointer; t = t.Elem() {
		if seen[t] {
			return true
		}
		seen[t] = true
	}
	return false
}

// pointerCycles caches hasPointerCycle by type.
var pointerCycles sync.Map

// hasPointerCycle reports a type that reaches a pointer cycle (pointerCycle)
// through its struct fields, elements, map values or pointers, where JSON
// decoding never finishes filling a non-null value (fillsPointerCycle walks
// the value only for such a type). A cycle through a struct, slice or map
// (`type Node struct{ Next *Node }`, `type S []S`) ends with the data and is
// not one.
func hasPointerCycle(t reflect.Type) bool {
	if cached, ok := pointerCycles.Load(t); ok {
		return cached.(bool)
	}
	found := reachesPointerCycle(t, map[reflect.Type]bool{})
	pointerCycles.Store(t, found)
	return found
}

// fillsPointerCycle reports a value that, decoded from its JSON into t,
// puts a non-null value where t holds a pointer cycle: v is walked beside t,
// a struct by the member its field decodes from (an embedded struct by v
// itself, as JSON promotes its fields), a slice by its elements, a map by
// its values. Only a type that reaches a cycle at all (hasPointerCycle) is
// walked.
func fillsPointerCycle(v any, t reflect.Type) bool {
	return hasPointerCycle(t) && fillsCycleAt(jsonShape(v), t)
}

func fillsCycleAt(v any, t reflect.Type) bool {
	if v == nil || isUndefined(v) {
		return false
	}
	// An Opt decodes its JSON into the value it holds (`Opt.UnmarshalJSON`).
	if t.Kind() == reflect.Struct && reflect.PointerTo(t).Implements(jsAssignerType) {
		if held, ok := t.FieldByName("v"); ok {
			return fillsCycleAt(v, held.Type)
		}
	}
	switch t.Kind() {
	case reflect.Pointer:
		return pointerCycle(t) || fillsCycleAt(v, t.Elem())
	case reflect.Slice, reflect.Array:
		items, _ := v.([]any)
		for _, e := range items {
			if fillsCycleAt(jsonShape(e), t.Elem()) {
				return true
			}
		}
	case reflect.Map:
		members, _ := v.(map[string]any)
		for _, e := range members {
			if fillsCycleAt(jsonShape(e), t.Elem()) {
				return true
			}
		}
	case reflect.Struct:
		members, ok := v.(map[string]any)
		if !ok {
			return false
		}
		// Every field the key may reach, by its name or its case, not only
		// the one JSON settles on: this only keeps the decoding from
		// hanging, so it errs toward refusing.
		for k, e := range members {
			for _, f := range jsonFieldCandidates(t) {
				if strings.EqualFold(f.name, k) && fillsCycleAt(jsonShape(e), f.typ) {
					return true
				}
			}
		}
	}
	return false
}

// jsonShape is v as JSON decoding sees it: a map, a slice or a scalar the
// evaluator built as it is, any other Go value through its JSON form (a
// value with none, which the fallback cannot encode either, as nil).
func jsonShape(v any) any {
	switch v.(type) {
	case nil, map[string]any, []any, string, bool, float64:
		return v
	}
	if isUndefined(v) {
		return nil
	}
	data, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	var out any
	if json.Unmarshal(data, &out) != nil {
		return nil
	}
	return out
}

func reachesPointerCycle(t reflect.Type, seen map[reflect.Type]bool) bool {
	if seen[t] {
		return false
	}
	seen[t] = true
	switch t.Kind() {
	case reflect.Pointer:
		return pointerCycle(t) || reachesPointerCycle(t.Elem(), seen)
	case reflect.Slice, reflect.Array, reflect.Map:
		return reachesPointerCycle(t.Elem(), seen)
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if reachesPointerCycle(t.Field(i).Type, seen) {
				return true
			}
		}
	}
	return false
}

// isNilCollection reports a nil map or slice of any type.
func isNilCollection(v any) bool {
	rv := reflect.ValueOf(v)
	return (rv.Kind() == reflect.Map || rv.Kind() == reflect.Slice) && rv.IsNil()
}

// reshapeObject is reshapeJS for an object, into a map with string keys or a struct.
func reshapeObject(src map[string]any, target reflect.Type) (reflect.Value, bool) {
	// The keys go in sorted order, as JSON encodes a map and so decodes it:
	// where two keys land on one member (`"01"` and `"1"` in an integer-keyed
	// map, `"NAME"` and `"name"` on a field), the later one wins, as there.
	keys := sortedKeys(src)
	switch target.Kind() {
	case reflect.Map:
		out := reflect.MakeMapWithSize(target, len(src))
		for _, k := range keys {
			key, ok := objectKey(k, target.Key())
			if !ok {
				return reflect.Value{}, false
			}
			ev, ok := reshapeJS(src[k], target.Elem())
			if !ok {
				return reflect.Value{}, false
			}
			out.SetMapIndex(key, ev)
		}
		return out, true
	case reflect.Struct:
		out := reflect.New(target).Elem()
		fields := jsonFields(target)
		set := map[string]bool{}
		for _, k := range keys {
			f, found := fieldForKey(fields, k)
			if !found {
				continue
			}
			// Two keys reaching one field update it as JSON does (a `null`
			// keeps a string, objects merge); the walk builds each value
			// afresh, so it leaves such an input to JSON.
			if set[f.name] {
				return reflect.Value{}, false
			}
			set[f.name] = true
			ev, ok := reshapeJS(src[k], f.typ)
			if !ok {
				return reflect.Value{}, false
			}
			dst, ok := fieldByIndexAlloc(out, f.index)
			if !ok {
				return reflect.Value{}, false
			}
			dst.Set(ev)
		}
		return out, true
	}
	return reflect.Value{}, false
}

// objectKey is an object's key as a key of the map type: a string kind as
// it is, an integer kind parsed as JSON decoding parses it. False for a key
// that does not parse, and for any other key type (one with its own text
// decoding included), which the caller leaves to the JSON fallback.
func objectKey(k string, keyType reflect.Type) (reflect.Value, bool) {
	if reflect.PointerTo(keyType).Implements(textUnmarshalerType) {
		return reflect.Value{}, false
	}
	key := reflect.New(keyType).Elem()
	switch keyType.Kind() {
	case reflect.String:
		key.SetString(k)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		n, err := strconv.ParseInt(k, 10, keyType.Bits())
		if err != nil {
			return reflect.Value{}, false
		}
		key.SetInt(n)
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		n, err := strconv.ParseUint(k, 10, keyType.Bits())
		if err != nil {
			return reflect.Value{}, false
		}
		key.SetUint(n)
	default:
		return reflect.Value{}, false
	}
	return key, true
}

// jsonField is a struct field as encoding/json decodes into it: its JSON
// name, the index path to it (through embedded structs), and its type.
type jsonField struct {
	name   string
	index  []int
	typ    reflect.Type
	tagged bool
}

// jsonFieldCache caches jsonFields by type.
var jsonFieldCache sync.Map

// jsonFields is t's fields as encoding/json resolves them: a `json:"-"` or
// unexported field is left out; an untagged embedded struct, or pointer to
// one, promotes its fields one level down; of the fields one name reaches,
// the shallowest wins, a tagged one breaking a tie at that depth, and a tie
// left after that hides them all. In index order, which a key that matches
// no field exactly searches, ignoring case, for the first one it folds to.
func jsonFields(t reflect.Type) []jsonField {
	if cached, ok := jsonFieldCache.Load(t); ok {
		return cached.([]jsonField)
	}
	all := jsonFieldCandidates(t)
	byName := map[string][]jsonField{}
	for _, f := range all {
		byName[f.name] = append(byName[f.name], f)
	}
	var out []jsonField
	for _, f := range all {
		if dominant, ok := dominantField(byName[f.name]); ok && sameIndex(dominant.index, f.index) {
			out = append(out, f)
		}
	}
	sort.SliceStable(out, func(a, b int) bool { return indexLess(out[a].index, out[b].index) })
	jsonFieldCache.Store(t, out)
	return out
}

// jsonFieldCandidateCache caches jsonFieldCandidates by type.
var jsonFieldCandidateCache sync.Map

// jsonFieldCandidates is every field a key may reach, promoted ones
// included, before jsonFields settles which one a name decodes into.
func jsonFieldCandidates(t reflect.Type) []jsonField {
	if cached, ok := jsonFieldCandidateCache.Load(t); ok {
		return cached.([]jsonField)
	}
	var all []jsonField
	collectJSONFields(t, nil, map[reflect.Type]bool{}, &all)
	jsonFieldCandidateCache.Store(t, all)
	return all
}

func collectJSONFields(t reflect.Type, prefix []int, visiting map[reflect.Type]bool, out *[]jsonField) {
	if visiting[t] {
		return
	}
	visiting[t] = true
	defer delete(visiting, t)
	for i := 0; i < t.NumField(); i++ {
		sf := t.Field(i)
		ft := sf.Type
		if sf.Anonymous && ft.Kind() == reflect.Pointer {
			ft = ft.Elem()
		}
		if sf.Anonymous {
			if !sf.IsExported() && ft.Kind() != reflect.Struct {
				continue
			}
		} else if !sf.IsExported() {
			continue
		}
		tag := sf.Tag.Get("json")
		name, _, _ := strings.Cut(tag, ",")
		if name == "-" && tag == "-" {
			continue
		}
		// Named by its tag: a tag that sets only options (`,omitempty`)
		// names nothing, and the field keeps its Go name untagged.
		tagged := name != ""
		index := append(append([]int{}, prefix...), i)
		if name == "" && sf.Anonymous && ft.Kind() == reflect.Struct {
			collectJSONFields(ft, index, visiting, out)
			continue
		}
		if name == "" {
			name = sf.Name
		}
		*out = append(*out, jsonField{name: name, index: index, typ: sf.Type, tagged: tagged})
	}
}

// dominantField is the field of one name JSON decodes into, as above.
func dominantField(fields []jsonField) (jsonField, bool) {
	depth := -1
	var shallowest []jsonField
	for _, f := range fields {
		switch {
		case depth < 0 || len(f.index) < depth:
			depth, shallowest = len(f.index), []jsonField{f}
		case len(f.index) == depth:
			shallowest = append(shallowest, f)
		}
	}
	if len(shallowest) == 1 {
		return shallowest[0], true
	}
	var tagged []jsonField
	for _, f := range shallowest {
		if f.tagged {
			tagged = append(tagged, f)
		}
	}
	if len(tagged) == 1 {
		return tagged[0], true
	}
	return jsonField{}, false
}

// fieldForKey is the field JSON decodes the member `key` into: the one
// named exactly so, else the first that `key` folds to.
func fieldForKey(fields []jsonField, key string) (jsonField, bool) {
	for _, f := range fields {
		if f.name == key {
			return f, true
		}
	}
	for _, f := range fields {
		if strings.EqualFold(f.name, key) {
			return f, true
		}
	}
	return jsonField{}, false
}

// fieldByIndexAlloc is v's field at index, allocating a nil embedded
// pointer on the way, as JSON decoding does. False where that pointer
// cannot be set (an embedded pointer to an unexported struct).
func fieldByIndexAlloc(v reflect.Value, index []int) (reflect.Value, bool) {
	for i, x := range index {
		if i > 0 && v.Kind() == reflect.Pointer {
			if v.IsNil() {
				if !v.CanSet() {
					return reflect.Value{}, false
				}
				v.Set(reflect.New(v.Type().Elem()))
			}
			v = v.Elem()
		}
		v = v.Field(x)
	}
	return v, v.CanSet()
}

func sortedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func sameIndex(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func indexLess(a, b []int) bool {
	for i := 0; i < len(a) && i < len(b); i++ {
		if a[i] != b[i] {
			return a[i] < b[i]
		}
	}
	return len(a) < len(b)
}

// lossyIntConversion reports a float that is not integral, converted to an
// integer kind (JSON decoding refuses it; reflect would truncate).
func lossyIntConversion(rv reflect.Value, target reflect.Type) bool {
	if rv.Kind() != reflect.Float32 && rv.Kind() != reflect.Float64 {
		return false
	}
	switch target.Kind() {
	case reflect.Float32, reflect.Float64:
		return false
	}
	f := rv.Float()
	return f != math.Trunc(f) || math.IsInf(f, 0) || math.IsNaN(f)
}

func isCompositeKind(k reflect.Kind) bool {
	return k == reflect.Slice || k == reflect.Array || k == reflect.Map || k == reflect.Struct || k == reflect.Pointer
}

// convertible reports whether OptOf converts rv to target: between two
// numeric kinds, or between two types of the same kind (a named string type
// and string). Never a number to a string, which reflect would read as a
// code point.
func convertible(rv reflect.Value, target reflect.Type) bool {
	if !rv.Type().ConvertibleTo(target) {
		return false
	}
	return rv.Kind() == target.Kind() || (isNumericKind(rv.Kind()) && isNumericKind(target.Kind()))
}

func isNumericKind(k reflect.Kind) bool {
	switch k {
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr,
		reflect.Float32, reflect.Float64:
		return true
	}
	return false
}

// optCarrier is an Opt (of any T) seen through `any`, with its state.
type optCarrier interface{ optParts() (optState, any) }

func (o Opt[T]) optParts() (optState, any) { return o.s, o.v }

// jsAssigner is a *Opt (of any T): Coerce and the reflection setters
// (bf_reprops) assign a JS value into one through it.
type jsAssigner interface{ assignJS(v any) }

func (o *Opt[T]) assignJS(v any) { *o = optFrom[T](v) }

// optFrom is OptOf, except that an Opt source keeps its state: an absent one
// stays absent, as a `{...props}` spread carries no key the caller left out.
func optFrom[T any](v any) Opt[T] {
	c, ok := v.(optCarrier)
	if !ok {
		return OptOf[T](v)
	}
	switch s, val := c.optParts(); s {
	case optAbsent:
		return Opt[T]{}
	case optUndef:
		return Undef[T]()
	case optNull:
		return Null[T]()
	default:
		return OptOf[T](val)
	}
}

// Coerce is v as a value of the type F of zero, which the generated code
// spells as the field it assigns, `ChildInput{}.Label`, so a parent passes a
// child prop without knowing whether the child declares the field as a
// `bf.Opt[T]` or as a plain type:
//
//   - into an Opt: OptOf, except that an Opt v keeps its state (an absent
//     one stays absent);
//   - into a plain type: v itself, its JS value for an Opt v, F's zero value
//     for a nullish v, or v converted as OptOf converts (a slice, map or
//     struct of the same JS shape included, `reshape`).
//
// It panics on a value F cannot hold, which a type-checked component never
// produces.
func Coerce[F any](zero F, v any) F {
	var out F
	if a, ok := any(&out).(jsAssigner); ok {
		a.assignJS(v)
		return out
	}
	v = jsValue(v)
	if t, ok := v.(F); ok {
		return t
	}
	if isNullish(v) {
		return out
	}
	target := reflect.TypeOf((*F)(nil)).Elem()
	if rv := reflect.ValueOf(v); convertible(rv, target) {
		return rv.Convert(target).Interface().(F)
	}
	if t, ok := reshape[F](v); ok {
		return t
	}
	panic(fmt.Sprintf("bf.Coerce: a %T cannot be a %s", v, target))
}

// nullChildrenT is the type of the value PassChildren hands a child Input's
// `interface{}` Children field for a passed `null`: a host nil there means the
// caller passed no children. Only ChildrenIn reads it.
type nullChildrenT struct{}

// PassChildren is v as the children a parent passes into a child Input's
// Children field, which the generated code spells `ChildInput{}.Children`:
// Coerce, except that a `null` into an `interface{}` field stays apart from
// an omitted one, which ChildrenIn reads as `undefined`.
func PassChildren[F any](zero F, v any) F {
	if isNull(jsValue(v)) {
		if c, ok := any(nullChildrenT{}).(F); ok {
			return c
		}
	}
	return Coerce(zero, v)
}

// ChildrenIn is a component's `interface{}` Children Input field as JS reads
// `props.children`: `undefined` when the Input leaves it out, `null` when a
// parent passed `null` (PassChildren), else the children themselves.
func ChildrenIn(v any) any {
	if v == nil {
		return Undefined
	}
	if _, ok := v.(nullChildrenT); ok {
		return nil
	}
	return v
}

// jsValuer is an Opt (of any T) seen through `any`.
type jsValuer interface{ V() any }

// jsValue unwraps an Opt read off a struct to its JS value; any other value
// is itself.
func jsValue(v any) any {
	if o, ok := v.(jsValuer); ok {
		return o.V()
	}
	return v
}
