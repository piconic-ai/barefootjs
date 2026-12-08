package bf

import (
	"encoding/json"
	"os"
	"strconv"
	"strings"
	"testing"
)

// scopeIDVectorsPath is the golden file the shared reference
// (packages/shared/src/scope-id.ts) generates: the hash, the id for each
// position kind, unit and async domain, and the occurrence rule. Like
// vectors.json it only exists in the monorepo checkout; consumers of the
// published Go module don't receive it, so the test skips there.
const scopeIDVectorsPath = "../../adapter-tests/vectors/scope-ids.json"

type scopeVectorUnit struct {
	Kind      string `json:"kind"`
	ID        string `json:"id"`
	Key       string `json:"key"`
	Namespace string `json:"namespace"`
}

type scopeVectorPosition struct {
	Kind         string            `json:"kind"`
	Unit         scopeVectorUnit   `json:"unit"`
	PathOrdinals []int             `json:"pathOrdinals"`
	Parent       string            `json:"parent"`
	RowKeys      []json.RawMessage `json:"rowKeys"`
	Async        []int             `json:"async"`
	Path         string            `json:"path"`
	Row          string            `json:"row"`
	Tag          string            `json:"tag"`
}

type scopeVectorID struct {
	Note     string              `json:"note"`
	Name     string              `json:"name"`
	Position scopeVectorPosition `json:"position"`
	K        int                 `json:"k"`
	Input    string              `json:"input"`
	Expect   string              `json:"expect"`
}

type scopeVectorMint struct {
	Note  string `json:"note"`
	Mints []struct {
		Name     string              `json:"name"`
		Position scopeVectorPosition `json:"position"`
	} `json:"mints"`
	Expect []string `json:"expect"`
}

type scopeVectorHash struct {
	Note   string `json:"note"`
	Text   string `json:"text"`
	Expect uint32 `json:"expect"`
}

type scopeVectorFile struct {
	Version int               `json:"version"`
	Hash    []scopeVectorHash `json:"hash"`
	IDs     []scopeVectorID   `json:"ids"`
	Mint    []scopeVectorMint `json:"mint"`
	Domains []scopeVectorMint `json:"domains"`
}

func loadScopeVectors(t *testing.T) scopeVectorFile {
	t.Helper()
	data, err := os.ReadFile(scopeIDVectorsPath)
	if os.IsNotExist(err) {
		t.Skipf("scope-id vectors not available outside the monorepo checkout (%s)", scopeIDVectorsPath)
	}
	if err != nil {
		t.Fatalf("read %s: %v", scopeIDVectorsPath, err)
	}
	var file scopeVectorFile
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatalf("parse %s: %v", scopeIDVectorsPath, err)
	}
	if len(file.Hash) == 0 || len(file.IDs) == 0 || len(file.Mint) == 0 || len(file.Domains) == 0 {
		t.Fatalf("%s: a section is empty", scopeIDVectorsPath)
	}
	return file
}

func (u scopeVectorUnit) tag(t *testing.T) string {
	t.Helper()
	switch u.Kind {
	case "document":
		return ""
	case "region":
		return RegionUnitTag(u.ID)
	case "permanent":
		return PermanentUnitTag(u.Key)
	case "fragment":
		return FragmentUnitTag(u.Namespace)
	}
	t.Fatalf("unknown unit kind %q", u.Kind)
	return ""
}

// rowKeys encodes the case's keys through this runtime's own RowKeyText and
// RowPath: a JSON string is a string key, a JSON number an integer key.
func rowKeyPath(t *testing.T, keys []json.RawMessage) string {
	t.Helper()
	path := ""
	for _, raw := range keys {
		var key any
		if err := json.Unmarshal(raw, &key); err != nil {
			t.Fatalf("row key %s: %v", raw, err)
		}
		text, err := RowKeyText(key)
		if err != nil {
			t.Fatal(err)
		}
		path = RowPath(path, text)
	}
	return path
}

func ordinalPath(ordinals []int) string {
	path := ""
	for _, n := range ordinals {
		path = RowPath(path, strconv.Itoa(n))
	}
	return path
}

// position builds the case's position through this runtime's encoders; the
// case's own path, row and tag are what it must reproduce.
func (p scopeVectorPosition) position(t *testing.T) (scopePosition, string, string) {
	t.Helper()
	async, err := scopeAsyncTag(p.Async)
	if err != nil {
		t.Fatal(err)
	}
	tag := p.Unit.tag(t)
	if p.Kind == "child" {
		row := rowKeyPath(t, p.RowKeys)
		return scopePosition{child: true, tag: tag, parent: p.Parent, row: row, async: async}, row, tag
	}
	path := ordinalPath(p.PathOrdinals)
	return scopePosition{tag: tag, path: path, async: async}, path, tag
}

func TestScopeIDHashVectors(t *testing.T) {
	for _, c := range loadScopeVectors(t).Hash {
		if got := fnv1a32(c.Text); got != c.Expect {
			t.Errorf("%s: fnv1a32(%q) = %d, want %d", c.Note, c.Text, got, c.Expect)
		}
	}
}

func TestScopeIDVectors(t *testing.T) {
	for _, c := range loadScopeVectors(t).IDs {
		pos, encoded, tag := c.Position.position(t)
		want := c.Position.Path
		if c.Position.Kind == "child" {
			want = c.Position.Row
		}
		if encoded != want {
			t.Errorf("%s: encoded path = %q, want %q", c.Note, encoded, want)
		}
		// The case's tag is the unit tag and then the async tag.
		if tags := tag + pos.async; tags != c.Position.Tag {
			t.Errorf("%s: tags = %q, want %q", c.Note, tags, c.Position.Tag)
		}
		if input := scopeIDInput(c.Name, pos, c.K); input != c.Input {
			t.Errorf("%s: hash input = %q, want %q", c.Note, input, c.Input)
		}
		if got := scopeID(c.Name, pos, c.K); got != c.Expect {
			t.Errorf("%s: id = %q, want %q", c.Note, got, c.Expect)
		}
	}
}

// mintCases runs every case of a section through ScopeSets, one per async
// domain (the domain of a position is its async tag), in order.
func mintCases(t *testing.T, cases []scopeVectorMint) {
	t.Helper()
	for _, c := range cases {
		domains := map[string]*ScopeSet{}
		var got []string
		for _, m := range c.Mints {
			pos, _, _ := m.Position.position(t)
			set := domains[pos.async]
			if set == nil {
				set = NewScopeSet()
				domains[pos.async] = set
			}
			got = append(got, set.mint(m.Name, pos))
		}
		if strings.Join(got, ",") != strings.Join(c.Expect, ",") {
			t.Errorf("%s: minted %v, want %v", c.Note, got, c.Expect)
		}
	}
}

func TestScopeIDMintVectors(t *testing.T)   { mintCases(t, loadScopeVectors(t).Mint) }
func TestScopeIDDomainVectors(t *testing.T) { mintCases(t, loadScopeVectors(t).Domains) }
