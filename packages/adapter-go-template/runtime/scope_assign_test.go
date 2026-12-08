package bf

import (
	"html/template"
	"regexp"
	"strings"
	"testing"
)

// The walk is tested on hand-written Props shaped like generated ones: the
// constructors record where each child is mounted, and AssignScopes gives every
// instance its id and host link from those positions (spec/scope-ids.md).

type walkLeaf struct {
	ScopeID      string           `json:"-"`
	BfIsRoot     bool             `json:"-"`
	BfIsChild    bool             `json:"-"`
	BfParent     string           `json:"-"`
	BfMount      string           `json:"-"`
	BfSlot       bool             `json:"-"`
	BfUnit       string           `json:"-"`
	BfUnsendable string           `json:"-"`
	BfCall       string           `json:"-"`
	BfRow        string           `json:"-"`
	Scopes       *ScopeSet        `json:"-"`
	BfDataKey    *string          `json:"-"`
	Scripts      *ScriptCollector `json:"-"`
	Label        string           `json:"label"`
}

type walkHost struct {
	ScopeID   string           `json:"-"`
	BfIsRoot  bool             `json:"-"`
	BfIsChild bool             `json:"-"`
	BfParent  string           `json:"-"`
	BfMount   string           `json:"-"`
	BfCall    string           `json:"-"`
	BfRow     string           `json:"-"`
	BfUnit    string           `json:"-"`
	Scopes    *ScopeSet        `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	Slot      walkLeaf         `json:"-"`
	Rows      []walkLeaf       `json:"-"`
	Groups    []walkGroup      `json:"-"`
}

type walkGroup struct {
	ScopeID   string           `json:"-"`
	BfIsChild bool             `json:"-"`
	BfMount   string           `json:"-"`
	BfParent  string           `json:"-"`
	BfRow     string           `json:"-"`
	Scopes    *ScopeSet        `json:"-"`
	BfDataKey *string          `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	Items     []walkLeaf       `json:"-"`
}

var scopeSuffix = regexp.MustCompile(`^[A-Za-z]+_[0-9a-z]{6}(_s[0-9]+)?$`)

func assigned(t *testing.T, props interface{}, set *ScopeSet) {
	t.Helper()
	if err := AssignScopes(props, set); err != nil {
		t.Fatal(err)
	}
}

func TestAssignScopes_RootAndSlotAdoption(t *testing.T) {
	h := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true}}
	assigned(t, &h, NewScopeSet())

	if !regexp.MustCompile(`^walkHost_[0-9a-z]{6}$`).MatchString(h.ScopeID) {
		t.Fatalf("root id = %q, want walkHost_<6 base36>", h.ScopeID)
	}
	if h.Slot.ScopeID != h.ScopeID+"_s0" || h.Slot.BfParent != h.ScopeID {
		t.Errorf("slot = %q under %q, want %q under the root", h.Slot.ScopeID, h.Slot.BfParent, h.ScopeID+"_s0")
	}
	if !h.Slot.BfIsChild {
		t.Error("a slot hangs off its host: it is no root")
	}
}

func TestAssignScopes_TwoRendersAreEqual(t *testing.T) {
	build := func() walkHost {
		return walkHost{
			Slot: walkLeaf{BfMount: "s0", BfSlot: true},
			Rows: []walkLeaf{{BfMount: "s1", BfDataKey: RowKey("a")}, {BfMount: "s1", BfDataKey: RowKey("b")}},
		}
	}
	a, b := build(), build()
	assigned(t, &a, NewScopeSet())
	assigned(t, &b, NewScopeSet())
	if a.ScopeID != b.ScopeID || a.Rows[0].ScopeID != b.Rows[0].ScopeID || a.Rows[1].ScopeID != b.Rows[1].ScopeID {
		t.Errorf("a fresh render must give the same ids:\n%+v\n%+v", a, b)
	}
	if a.Rows[0].ScopeID == a.Rows[1].ScopeID {
		t.Errorf("two keys share the id %q", a.Rows[0].ScopeID)
	}
}

func TestAssignScopes_SameNameRootsTellApartByOccurrence(t *testing.T) {
	set := NewScopeSet()
	a, b := walkHost{}, walkHost{}
	assigned(t, &a, set)
	assigned(t, &b, set)
	if a.ScopeID == b.ScopeID {
		t.Fatalf("two roots of one name share %q", a.ScopeID)
	}
	// k advances only on a collision: the first of a name is k=0, the same id a
	// render of that name alone gets.
	alone := walkHost{}
	assigned(t, &alone, NewScopeSet())
	if a.ScopeID != alone.ScopeID {
		t.Errorf("first root = %q, want %q (k=0)", a.ScopeID, alone.ScopeID)
	}
}

func TestAssignScopes_FreshSetPerRender(t *testing.T) {
	first, second := walkHost{}, walkHost{}
	assigned(t, &first, NewScopeSet())
	assigned(t, &second, NewScopeSet())
	if first.ScopeID != second.ScopeID {
		t.Errorf("a second render must not inherit the first's used ids: %q vs %q", first.ScopeID, second.ScopeID)
	}
}

func TestAssignScopes_RowKeysAndNestedLoops(t *testing.T) {
	h := walkHost{Groups: []walkGroup{
		{BfMount: "s2", BfDataKey: RowKey("x"), Items: []walkLeaf{{BfMount: "s3", BfDataKey: RowKey("1")}, {BfMount: "s3", BfDataKey: RowKey("2")}}},
		{BfMount: "s2", BfDataKey: RowKey("y"), Items: []walkLeaf{{BfMount: "s3", BfDataKey: RowKey("1")}}},
	}}
	assigned(t, &h, NewScopeSet())

	seen := map[string]bool{}
	for _, g := range h.Groups {
		for _, it := range g.Items {
			if seen[it.ScopeID] {
				t.Errorf("item %q repeats across groups: the inner key 1 must be told apart by its outer row", it.ScopeID)
			}
			seen[it.ScopeID] = true
			if it.BfParent != g.ScopeID {
				t.Errorf("item hangs off %q, want its group row %q", it.BfParent, g.ScopeID)
			}
		}
	}
	if len(seen) != 3 {
		t.Errorf("want three distinct item ids, got %d", len(seen))
	}
}

func TestAssignScopes_UnkeyedRowUsesIndex(t *testing.T) {
	h := walkHost{Rows: []walkLeaf{{BfMount: "s1"}, {BfMount: "s1"}}}
	assigned(t, &h, NewScopeSet())
	keyed := walkHost{Rows: []walkLeaf{{BfMount: "s1", BfDataKey: RowKey("0")}, {BfMount: "s1", BfDataKey: RowKey("1")}}}
	assigned(t, &keyed, NewScopeSet())
	if h.Rows[0].ScopeID != keyed.Rows[0].ScopeID || h.Rows[1].ScopeID != keyed.Rows[1].ScopeID {
		t.Errorf("an unkeyed row is told apart by its index: %v vs %v", h.Rows, keyed.Rows)
	}
}

func TestAssignScopes_DuplicateKeysStayDistinct(t *testing.T) {
	h := walkHost{Rows: []walkLeaf{{BfMount: "s1", BfDataKey: RowKey("dup")}, {BfMount: "s1", BfDataKey: RowKey("dup")}}}
	assigned(t, &h, NewScopeSet())
	if h.Rows[0].ScopeID == h.Rows[1].ScopeID {
		t.Errorf("duplicate keys share %q; the second takes the next occurrence", h.Rows[0].ScopeID)
	}
}

func TestAssignScopes_EmptyRowKeyIsAKey(t *testing.T) {
	if k := RowKey(""); k == nil || *k != "" {
		t.Fatalf("RowKey(\"\") = %v, want a set empty key", k)
	}
	// A template reads a non-nil pointer to "" as present, and no pointer as absent.
	tmpl := template.Must(template.New("k").Parse(`{{if .K}} data-key="{{.K}}"{{end}}`))
	render := func(k *string) string {
		var b strings.Builder
		if err := tmpl.Execute(&b, struct{ K *string }{k}); err != nil {
			t.Fatal(err)
		}
		return b.String()
	}
	if got := render(RowKey("")); got != ` data-key=""` {
		t.Errorf("an empty key must keep data-key: %q", got)
	}
	if got := render(nil); got != "" {
		t.Errorf("no key writes no data-key: %q", got)
	}
	h := walkHost{Rows: []walkLeaf{{BfMount: "s1", BfDataKey: RowKey("")}, {BfMount: "s1", BfDataKey: RowKey("a")}}}
	assigned(t, &h, NewScopeSet())
	if h.Rows[0].ScopeID == h.Rows[1].ScopeID {
		t.Errorf("the empty key and \"a\" share %q", h.Rows[0].ScopeID)
	}
}

func TestAssignScopes_RegionChildIsAnIndependentRoot(t *testing.T) {
	region := RegionUnitTag("main")
	h := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnit: region, Label: "Ada"}}
	assigned(t, &h, NewScopeSet())

	c := h.Slot
	if !strings.HasSuffix(c.ScopeID, region) {
		t.Errorf("a region's instance carries the unit tag: %q", c.ScopeID)
	}
	if c.BfParent != "" {
		t.Errorf("an independent root has no host link: parent %q", c.BfParent)
	}
	if c.BfCall != h.ScopeID+"_s0" {
		t.Errorf("bf-call = %q, want the slot scope %q", c.BfCall, h.ScopeID+"_s0")
	}
	if !c.BfIsRoot || c.BfIsChild {
		t.Errorf("an independent root is a root: %+v", c)
	}
	attrs := string(HydrationAttrs(&c))
	if strings.Contains(attrs, "bf-h=") || strings.Contains(attrs, "bf-m=") || !strings.Contains(attrs, `bf-call="`+h.ScopeID+`_s0"`) || !strings.Contains(attrs, `bf-r=""`) {
		t.Errorf("HydrationAttrs = %s", attrs)
	}
}

func TestAssignScopes_PermanentChildCarriesItsUnit(t *testing.T) {
	tag := PermanentUnitTag("player")
	h := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnit: tag}}
	assigned(t, &h, NewScopeSet())
	if !strings.HasSuffix(h.Slot.ScopeID, tag) || h.Slot.BfCall == "" {
		t.Errorf("a permanent node's instance is an independent root in its own unit: %+v", h.Slot)
	}
}

func TestAssignScopes_SameUnitChildKeepsTheHostLink(t *testing.T) {
	region := RegionUnitTag("main")
	// Both are written in the region: the child's unit is its host's.
	h := walkHost{BfUnit: region, Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnit: region}}
	assigned(t, &h, NewScopeSet())
	if h.Slot.BfParent != h.ScopeID || h.Slot.BfCall != "" {
		t.Errorf("a child in its host's unit hangs off the host: %+v", h.Slot)
	}
}

func TestAssignScopes_UnsendablePropsRefuseTheCrossing(t *testing.T) {
	message := "'Like' is written in " + UnitToken + ", outside its host's unit; it cannot take a signal"
	h := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnit: RegionUnitTag("main"), BfUnsendable: message}}
	err := AssignScopes(&h, NewScopeSet())
	if err == nil {
		t.Fatal("a signal handed across a unit must be refused")
	}
	if !strings.Contains(err.Error(), `the region "main"`) || strings.Contains(err.Error(), UnitToken) {
		t.Errorf("the refusal must name the unit: %v", err)
	}

	// Within the host's unit the same call is fine: nothing crosses.
	same := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnsendable: message}}
	if err := AssignScopes(&same, NewScopeSet()); err != nil {
		t.Errorf("no crossing, no refusal: %v", err)
	}
}

func TestRowScopeAndRowPath(t *testing.T) {
	a := RowPath("", "x")
	b := RowPath(a, "y")
	if a == b || RowPath("", "x") != a {
		t.Errorf("a row path is a function of its keys: %q %q", a, b)
	}
	// Length-prefixed, so a separator inside a key cannot forge another path.
	if RowPath("", "a:b") == RowPath(RowPath("", "a"), "b") {
		t.Error("keys must not be ambiguous")
	}
}

func TestDescribeUnitTag(t *testing.T) {
	cases := map[string]string{
		"":                         "the document",
		RegionUnitTag("main"):      `the region "main"`,
		PermanentUnitTag("player"): `the permanent node "player"`,
		FragmentUnitTag("ns"):      `the fragment "ns"`,
		RegionUnitTag("a.b~c^d-e"): `the region "a.b~c^d-e"`,
	}
	for tag, want := range cases {
		if got := describeUnitTag(tag); got != want {
			t.Errorf("describeUnitTag(%q) = %q, want %q", tag, got, want)
		}
	}
}

func TestScopeSuffixShape(t *testing.T) {
	h := walkHost{Slot: walkLeaf{BfMount: "s0", BfSlot: true}}
	assigned(t, &h, NewScopeSet())
	for _, id := range []string{h.ScopeID, h.Slot.ScopeID} {
		if !scopeSuffix.MatchString(id) {
			t.Errorf("scope id %q has no Name_<6 base36> shape", id)
		}
	}
}

// A host that renders the same Props value again (props built once, rendered
// per request) must get the same ids and markers: the walk reads what the
// constructor recorded and writes only what it settles, so a crossing leaves
// the recorded mount in place.
func TestAssignScopes_SecondRenderOfSamePropsIsEqual(t *testing.T) {
	h := walkHost{
		Slot: walkLeaf{BfMount: "s0", BfSlot: true, BfUnit: RegionUnitTag("main")},
		Rows: []walkLeaf{{BfMount: "s1", BfDataKey: RowKey("a")}},
	}
	assigned(t, &h, NewScopeSet())
	first := h
	firstAttrs := string(HydrationAttrs(&h.Slot))
	assigned(t, &h, NewScopeSet())

	if h.ScopeID != first.ScopeID || h.Slot.ScopeID != first.Slot.ScopeID || h.Slot.BfCall != first.Slot.BfCall || h.Rows[0].ScopeID != first.Rows[0].ScopeID {
		t.Errorf("a second render of the same props changed the ids:\n%+v\n%+v", first, h)
	}
	if again := string(HydrationAttrs(&h.Slot)); again != firstAttrs || strings.Contains(again, "bf-m=") {
		t.Errorf("an independent root writes no host link, in either render: %q vs %q", firstAttrs, again)
	}
}
