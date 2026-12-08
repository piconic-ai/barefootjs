package bf

// Key is the key of one row of a keyed loop, as the row's root element carries
// it (`data-key`) and as the row's scope id reads it (the row path,
// spec/scope-ids.md "Positions"). It is the text JavaScript's `String(key)`
// gives, so the empty string is a key like any other: a row keyed "" carries
// `data-key=""`, which a plain string field could not tell from no key at all.
//
// A generated Props has a `BfDataKey Key` field; its zero value is no key.
type Key struct {
	text string
	set  bool
}

// RowKey is the key a loop gives a row: the text of v as `String` writes it.
func RowKey(v any) Key { return Key{text: String(v), set: true} }

// Set reports whether the row has a key (the template writes `data-key` only
// then).
func (k Key) Set() bool { return k.set }

// String is the key's text, so a template prints it as the attribute's value.
func (k Key) String() string { return k.text }

// assignJS is how bf_with_props / bf_reprops set a `BfDataKey` from a template
// value (see jsAssigner).
func (k *Key) assignJS(v any) { *k = RowKey(v) }
