package bf

// RowKey is the key a loop gives a row: the text JavaScript's `String(v)`
// writes, as the row's root element carries it (`data-key`) and as the row's
// scope id reads it (the row path, spec/scope-ids.md "Positions").
//
// A generated Props has a `BfDataKey *string` field. It is a pointer so the
// empty string is a key like any other: a row keyed "" carries `data-key=""`,
// which a plain string field could not tell from no key at all. A nil pointer
// is no key, which a template's `{{if .BfDataKey}}` reads as false and a
// non-nil pointer, whatever it points at, as true; `{{.BfDataKey}}` prints
// the text.
func RowKey(v any) *string {
	text := String(v)
	return &text
}
