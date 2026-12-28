package bf

import (
	"cmp"
	"iter"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// Entry is one `[key, value]` entry of a JS object held as a Go map.
type Entry[V any] struct {
	Key   string
	Value V
}

// MapEntries is `Object.entries(m)` for a string-keyed map, with each value as
// V. A Go map has no insertion order, so keys come as array indices in numeric
// order (as JS orders them), then the rest sorted. The generated
// constructor builds a loop's child rows from it. It answers false, building
// nothing, when m is not such a map or a value is not a V: a different
// numeric type or a named type of V's kind converts, anything else does not.
// As `any`, V holds every value, nil included.
func MapEntries[V any](m any) ([]Entry[V], bool) {
	object := AsMap(jsValue(m))
	if object == nil {
		return nil, false
	}
	keys := make([]string, 0, len(object))
	for key := range object {
		keys = append(keys, key)
	}
	slices.SortFunc(keys, compareObjectKeys)
	target := reflect.TypeOf((*V)(nil)).Elem()
	entries := make([]Entry[V], len(keys))
	for i, key := range keys {
		raw := jsValue(object[key])
		value, ok := raw.(V)
		if !ok {
			rv := reflect.ValueOf(raw)
			switch {
			case !rv.IsValid() && target.Kind() == reflect.Interface:
				// nil stays V's zero value.
			case !rv.IsValid() || !convertible(rv, target):
				return nil, false
			default:
				value = rv.Convert(target).Interface().(V)
			}
		}
		entries[i] = Entry[V]{Key: key, Value: value}
	}
	return entries, true
}

// jsOrder is what `{{range}}` iterates for the object v: v itself, which
// ranges a map in string key order, unless a key is an array index. Then it
// yields the entries with those keys first in numeric order, as JS does.
// Nothing is iterated for `null` or `undefined` (see Iter).
func jsOrder(v any) any {
	v = Iter(v)
	rv := reflect.Indirect(reflect.ValueOf(v))
	if rv.Kind() != reflect.Map || rv.Type().Key().Kind() != reflect.String {
		return v
	}
	keys := rv.MapKeys()
	isIndex := func(k reflect.Value) bool { _, ok := arrayIndex(k.String()); return ok }
	if !slices.ContainsFunc(keys, isIndex) {
		return v
	}
	slices.SortFunc(keys, func(a, b reflect.Value) int { return compareObjectKeys(a.String(), b.String()) })
	return iter.Seq2[string, any](func(yield func(string, any) bool) {
		for _, k := range keys {
			if !yield(k.String(), rv.MapIndex(k).Interface()) {
				return
			}
		}
	})
}

// structOrder is jsOrder over a generated struct: it yields the struct's
// fields as the object the client parses from its JSON (see structEntries).
// The generated template calls it only where the struct can write the authored
// keys. Anything it can't read that way is left to jsOrder.
func structOrder(v any) any {
	rv := reflect.Indirect(reflect.ValueOf(Iter(v)))
	if rv.Kind() != reflect.Struct {
		return jsOrder(v)
	}
	entries, ok := structEntries(rv)
	if !ok {
		return jsOrder(v)
	}
	return iter.Seq2[string, any](func(yield func(string, any) bool) {
		for _, e := range entries {
			if !yield(e.Key, e.Value) {
				return
			}
		}
	})
}

// structEntries is `Object.entries` of the object `encoding/json` writes for
// the struct rv: keys are the JSON names, array indices first and the rest in
// field order, without the members `omitempty` / `omitzero` drop. It answers
// false for a struct whose JSON does not follow from its own fields: one that
// marshals itself or embeds another.
func structEntries(rv reflect.Value) ([]Entry[any], bool) {
	t := rv.Type()
	if pt := reflect.PointerTo(t); pt.Implements(jsonMarshalerType) || pt.Implements(textMarshalerType) {
		return nil, false
	}
	entries := make([]Entry[any], 0, t.NumField())
	for i := 0; i < t.NumField(); i++ {
		sf := t.Field(i)
		if sf.Anonymous {
			return nil, false
		}
		if !sf.IsExported() || !jsonWritesField(sf) {
			continue
		}
		name, options, _ := strings.Cut(sf.Tag.Get("json"), ",")
		if name == "" {
			name = sf.Name
		}
		field := rv.Field(i)
		if jsonOmits(field, strings.Split(options, ",")) {
			continue
		}
		entries = append(entries, Entry[any]{Key: name, Value: memberValue(field.Interface())})
	}
	slices.SortStableFunc(entries, func(a, b Entry[any]) int {
		_, aIsIndex := arrayIndex(a.Key)
		_, bIsIndex := arrayIndex(b.Key)
		if aIsIndex || bIsIndex {
			return compareObjectKeys(a.Key, b.Key)
		}
		return 0
	})
	return entries, true
}

// jsonOmits reports whether `encoding/json` leaves the field out under the
// tag options.
func jsonOmits(field reflect.Value, options []string) bool {
	if slices.Contains(options, "omitzero") {
		if z, ok := field.Interface().(interface{ IsZero() bool }); ok {
			return isNilValue(z) || z.IsZero()
		}
		if field.IsZero() {
			return true
		}
	}
	if !slices.Contains(options, "omitempty") {
		return false
	}
	switch field.Kind() {
	case reflect.Array, reflect.Map, reflect.Slice, reflect.String:
		return field.Len() == 0
	case reflect.Struct:
		return false
	}
	return field.IsZero()
}

// memberValue is a struct field as the value a map would hold for the same
// JSON: an Opt as its value, `null` as nil, and a pointer to anything but a
// struct as what it points to.
func memberValue(v any) any {
	v = jsValue(v)
	if isNullish(v) {
		return nil
	}
	if rv := reflect.ValueOf(v); rv.Kind() == reflect.Pointer && rv.Elem().Kind() != reflect.Struct {
		return memberValue(rv.Elem().Interface())
	}
	return v
}

// compareObjectKeys orders array-index keys first, by number, then the other
// keys as strings.
func compareObjectKeys(a, b string) int {
	x, aIsIndex := arrayIndex(a)
	y, bIsIndex := arrayIndex(b)
	switch {
	case aIsIndex && bIsIndex:
		return cmp.Compare(x, y)
	case aIsIndex:
		return -1
	case bIsIndex:
		return 1
	}
	return cmp.Compare(a, b)
}

// arrayIndex reads key as a JS array index: the canonical decimal form of an
// integer below 2^32-1.
func arrayIndex(key string) (uint64, bool) {
	n, err := strconv.ParseUint(key, 10, 32)
	if err != nil || n == 1<<32-1 || strconv.FormatUint(n, 10) != key {
		return 0, false
	}
	return n, true
}
