package bf

import (
	"reflect"
	"slices"
)

// Entry is one `[key, value]` entry of a JS object held as a Go map.
type Entry[V any] struct {
	Key   string
	Value V
}

// MapEntries is `Object.entries(m)` for a string-keyed map, in sorted key
// order (how `{{range}}` walks a map), with each value as V. The generated
// constructor builds a loop's child rows from it. It answers false, building
// nothing, when m is not such a map or a value is not a V: a different
// numeric type or a named type of V's kind converts, anything else does not.
func MapEntries[V any](m any) ([]Entry[V], bool) {
	object := AsMap(jsValue(m))
	if object == nil {
		return nil, false
	}
	keys := make([]string, 0, len(object))
	for key := range object {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	target := reflect.TypeOf((*V)(nil)).Elem()
	entries := make([]Entry[V], len(keys))
	for i, key := range keys {
		raw := jsValue(object[key])
		value, ok := raw.(V)
		if !ok {
			rv := reflect.ValueOf(raw)
			if !rv.IsValid() || !convertible(rv, target) {
				return nil, false
			}
			value = rv.Convert(target).Interface().(V)
		}
		entries[i] = Entry[V]{Key: key, Value: value}
	}
	return entries, true
}
