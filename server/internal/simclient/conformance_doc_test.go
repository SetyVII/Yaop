package simclient

import (
	"encoding/json"
	"reflect"
	"testing"

	"yaop-server/internal/simclient/model"
)

// spec/fixtures/doc/: every document fixture normalizes (from input if present, and idempotently
// from blocks) to the exact canonical blocks of the contract (spec/text.md).
func TestConformance_Doc(t *testing.T) {
	fxs := readFixtures(t, "doc")
	if len(fxs) < 10 {
		t.Fatalf("expected at least 10 doc fixtures, got %d", len(fxs))
	}
	for file, fx := range fxs {
		want := decode[[]map[string]any](t, fx["blocks"])
		src := decode[[]any](t, fx["blocks"])
		if rawIn, ok := fx["input"]; ok {
			src = decode[[]any](t, rawIn)
		}
		got := NormalizeBlocks(src)
		if !reflect.DeepEqual(got, want) {
			gb, _ := json.Marshal(got)
			wb, _ := json.Marshal(want)
			t.Errorf("%s: NormalizeBlocks(input)\n  got  %s\n  want %s", file, gb, wb)
		}
		// Second pass must be idempotent.
		got2 := NormalizeBlocks(decode[[]any](t, fx["blocks"]))
		if !reflect.DeepEqual(got2, want) {
			gb, _ := json.Marshal(got2)
			wb, _ := json.Marshal(want)
			t.Errorf("%s: NormalizeBlocks(blocks) not idempotent\n  got  %s\n  want %s", file, gb, wb)
		}
	}
}

// spec/fixtures/object/: every object fixture round-trips through NormalizeObject + JSON
// preserving id, type_id, title, title_runs, properties, links and property_links (spec/object.md).
func TestConformance_Object(t *testing.T) {
	fxs := readFixtures(t, "object")
	if len(fxs) < 6 {
		t.Fatalf("expected at least 6 object fixtures, got %d", len(fxs))
	}
	keys := []string{"id", "type_id", "title", "title_runs", "properties", "links", "property_links"}
	for file, fx := range fxs {
		wantMap := decode[map[string]any](t, fx["object"])
		obj := decode[model.Object](t, fx["object"])
		norm := NormalizeObject(obj)

		raw, err := json.Marshal(norm)
		if err != nil {
			t.Fatalf("%s: marshal: %v", file, err)
		}
		var gotMap map[string]any
		if err := json.Unmarshal(raw, &gotMap); err != nil {
			t.Fatalf("%s: unmarshal: %v", file, err)
		}
		for _, k := range keys {
			a, b := wantMap[k], gotMap[k]
			if k == "links" || k == "property_links" {
				if a == nil {
					a = []any{}
				}
				if b == nil {
					b = []any{}
				}
			}
			if !reflect.DeepEqual(a, b) {
				ab, _ := json.Marshal(a)
				bb, _ := json.Marshal(b)
				t.Errorf("%s %s:\n  want %s\n  got  %s", file, k, ab, bb)
			}
		}
	}
}
