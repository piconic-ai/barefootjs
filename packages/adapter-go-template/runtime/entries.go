package bf

import (
	"cmp"
	"reflect"
	"slices"
	"strconv"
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
			if !rv.IsValid() || !convertible(rv, target) {
				return nil, false
			}
			value = rv.Convert(target).Interface().(V)
		}
		entries[i] = Entry[V]{Key: key, Value: value}
	}
	return entries, true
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
