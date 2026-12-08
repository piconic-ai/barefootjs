package bf

// Scope ids (spec/scope-ids.md).
//
// Every component instance a render emits is named by its scope id, the value
// of `bf-s`: `Name_` + 6 base36 characters + a unit tag. The 6 characters hash
// the instance's POSITION in its unit, never its props. This file is the Go
// port of packages/shared/src/scope-id.ts (FNV-1a, the row and call paths, the
// unit tags and the occurrence rule), held to
// packages/adapter-tests/vectors/scope-ids.json by scope_id_vectors_test.go.
// Where it and the reference disagree, this file is wrong.
//
// The reference's async tag (`:` + ordinal per async boundary) has no Go
// caller: a Go render is one synchronous template execution, so there is one
// domain per render and the async tag is always empty. The vectors that carry
// one are still checked (scopeAsyncTag, one used-set per domain).

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"sync"
)

// scopeIDSuffixLength is the length of the base36 part after `Name_`.
const scopeIDSuffixLength = 6

// scopeIDSuffixSpace is 36^6: the suffix space. Below 2^32, so a 32-bit hash
// covers it.
const scopeIDSuffixSpace = 2176782336

// fnv1a32 is FNV-1a, 32 bits, over the bytes of text. A Go string is its UTF-8
// bytes already, so its length is the UTF-8 byte length the reference counts.
func fnv1a32(text string) uint32 {
	hash := uint32(0x811c9dc5)
	for i := 0; i < len(text); i++ {
		hash ^= uint32(text[i])
		hash *= 0x01000193
	}
	return hash
}

// The tag sigil per unit kind. `!` is reserved for ids the browser mints, and
// none of these is in the escape alphabet, so a tag starts at the first sigil
// after the 6 characters.
const (
	regionSigil    = "."
	permanentSigil = "~"
	fragmentSigil  = "^"
)

// escapeUnitName spells an author-written name in the tag alphabet:
// `[A-Za-z0-9]` as it is, every other UTF-8 byte as `-` and two lowercase hex
// digits. Injective, and the result holds no `_`, no `|`, no `--` and no quote.
func escapeUnitName(text string) string {
	const hex = "0123456789abcdef"
	var b strings.Builder
	for i := 0; i < len(text); i++ {
		c := text[i]
		if (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('-')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&0x0f])
	}
	return b.String()
}

// RegionUnitTag is the tag every id minted inside `<Region id>` carries.
func RegionUnitTag(id string) string { return regionSigil + escapeUnitName(id) }

// PermanentUnitTag is the tag every id minted inside the `data-bf-permanent`
// node with this key carries.
func PermanentUnitTag(key string) string { return permanentSigil + escapeUnitName(key) }

// FragmentUnitTag is the tag every id minted inside a response rendered to be
// inserted into another document, under this declared namespace, carries.
func FragmentUnitTag(namespace string) string { return fragmentSigil + escapeUnitName(namespace) }

// scopeAsyncTag is the tag of an async domain: `:` and the ordinal of each
// async boundary around the instance in base36, outermost first.
func scopeAsyncTag(ordinals []int) (string, error) {
	var b strings.Builder
	for _, n := range ordinals {
		if n < 0 {
			return "", fmt.Errorf("[barefootjs] an async boundary ordinal must be a non-negative integer, got %d", n)
		}
		b.WriteByte(':')
		b.WriteString(strconv.FormatInt(int64(n), 36))
	}
	return b.String(), nil
}

// RowKeyText is the text one loop key contributes to a row path. A string is
// its own text, an integer its decimal form (so the string "10" and the
// integer 10 are one key). Any other number is written the way JavaScript's
// String() writes it, which other runtimes do not all reproduce: a cross-adapter
// id is only guaranteed for string and safe-integer keys. A non-finite number
// is refused.
func RowKeyText(key any) (string, error) {
	switch k := key.(type) {
	case string:
		return k, nil
	case int:
		return strconv.FormatInt(int64(k), 10), nil
	case int8, int16, int32, int64:
		return fmt.Sprint(k), nil
	case uint, uint8, uint16, uint32, uint64:
		return fmt.Sprint(k), nil
	case float32:
		return jsNumberText(float64(k))
	case float64:
		return jsNumberText(k)
	}
	return "", fmt.Errorf("[barefootjs] a scope row key must be a string or a number, got %T", key)
}

// jsNumberText writes f as JavaScript's Number::toString does for the ranges
// ids use: decimal in [1e-6, 1e21), exponent form outside it.
func jsNumberText(f float64) (string, error) {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return "", fmt.Errorf("[barefootjs] a scope row key must be finite, got %v", f)
	}
	if f == 0 {
		return "0", nil
	}
	if abs := math.Abs(f); abs >= 1e-6 && abs < 1e21 {
		return strconv.FormatFloat(f, 'f', -1, 64), nil
	}
	text := strconv.FormatFloat(f, 'e', -1, 64)
	mantissa, exponent, _ := strings.Cut(text, "e")
	sign := exponent[:1]
	digits := strings.TrimLeft(exponent[1:], "0")
	return mantissa + "e" + sign + digits, nil
}

// RowPath appends the keys of more loop rows to an encoded row path. Each key
// is written `<utf8 bytes>:<text>`, so no key text, NUL included, can make two
// different paths read the same, and appending to a received path equals
// encoding the whole key list at once.
func RowPath(prefix string, keys ...string) string {
	var b strings.Builder
	b.WriteString(prefix)
	for _, key := range keys {
		b.WriteString(strconv.Itoa(len(key)))
		b.WriteByte(':')
		b.WriteString(key)
	}
	return b.String()
}

// scopePosition is where an instance sits in a render: the unit tag it is in,
// and either the slot scope its compiled parent passed and its row path (a
// child), or its call path (a root).
type scopePosition struct {
	child bool
	// tag is the unit tag, spelled (`.main`, `~player`, ``).
	tag string
	// parent is the parent's slot scope (a child only).
	parent string
	// row is the encoded row path (a child only), `path` the encoded call path (a root only).
	row  string
	path string
	// async is the async tag the id carries after the unit tag; it is not hashed.
	async string
}

// scopeIDInput is the hash input for one position and occurrence. Fields are
// joined by NUL.
func scopeIDInput(name string, p scopePosition, k int) string {
	if p.child {
		return strings.Join([]string{"c", p.tag, p.parent, p.row, name, strconv.Itoa(k)}, "\x00")
	}
	return strings.Join([]string{"r", p.tag, p.path, name, strconv.Itoa(k)}, "\x00")
}

// scopeIDBase is `Name_` plus the 6 base36 characters, without the tags.
func scopeIDBase(name string, p scopePosition, k int) string {
	suffix := strconv.FormatUint(uint64(fnv1a32(scopeIDInput(name, p, k)))%scopeIDSuffixSpace, 36)
	return name + "_" + strings.Repeat("0", scopeIDSuffixLength-len(suffix)) + suffix
}

// scopeID is the id for one position and occurrence: the base, the unit tag
// and the async tag.
func scopeID(name string, p scopePosition, k int) string {
	return scopeIDBase(name, p, k) + p.tag + p.async
}

// ScopeSet is the set of scope-id bases (`Name_xxxxxx`, without tags) one
// render of one response has minted: spec/scope-ids.md "Occurrence number".
// Make one per render (Render, RenderFragment and Island do), never one per
// process: the set is what keeps two instances that land on one position
// (duplicate loop keys, two same-name roots a host places with no call path, a
// hash collision) apart, and it follows render order.
//
// A render is one synchronous template execution, so a ScopeSet is the one
// async domain of its render. The mutex only guards an app that renders
// fragments of one page from several goroutines.
type ScopeSet struct {
	mu   sync.Mutex
	used map[string]struct{}
}

// NewScopeSet returns an empty set: the start of one render.
func NewScopeSet() *ScopeSet { return &ScopeSet{used: map[string]struct{}{}} }

// mint is the id for position p whose base the set does not hold yet; the base
// is recorded. k starts at 0 and advances only while the base is taken, so the
// first instance at a position always gets scopeID(name, p, 0).
func (s *ScopeSet) mint(name string, p scopePosition) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := 0
	base := scopeIDBase(name, p, k)
	for {
		if _, taken := s.used[base]; !taken {
			break
		}
		k++
		base = scopeIDBase(name, p, k)
	}
	s.used[base] = struct{}{}
	return base + p.tag + p.async
}

// Child mints the id of an instance a compiled parent rendered: parent is the
// parent's slot scope (`Page_k3x9qa_s2`), row the encoded row path of the loops
// around the call since the nearest instance that minted its own id, unitTag
// the tag of the unit the instance renders in ("" for the document).
func (s *ScopeSet) Child(name, unitTag, parent, row string) string {
	return s.mint(name, scopePosition{child: true, tag: unitTag, parent: parent, row: row})
}

// Root mints the id of an instance nothing compiled placed (a host places it).
// path is its encoded call path. A Go host tracks none, so it passes "" and
// the occurrence number tells two roots of one name apart in render order, as
// the spec says for a runtime that cannot track call paths.
func (s *ScopeSet) Root(name, unitTag, path string) string {
	return s.mint(name, scopePosition{tag: unitTag, path: path})
}
