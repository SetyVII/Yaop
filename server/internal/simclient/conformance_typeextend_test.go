package simclient

import (
	"encoding/json"
	"reflect"
	"testing"

	"yaop-server/internal/simclient/model"
)

// spec/fixtures/types/extend_standard.json: a synced type extends a standard one the same way on
// every client (spec/types.md rule 5).
func TestConformance_ExtendStandard(t *testing.T) {
	fxs := readFixtures(t, "types")
	std := decode[struct {
		Types []struct {
			ID         string           `json:"id"`
			Properties []map[string]any `json:"properties"`
		} `json:"types"`
	}](t, mustRaw(t, fxs["standard.json"]))
	byID := map[string][]map[string]any{}
	for _, ty := range std.Types {
		byID[ty.ID] = ty.Properties
	}
	type tcase struct {
		Name   string `json:"name"`
		TypeID string `json:"type_id"`
		Synced struct {
			Properties []map[string]any `json:"properties"`
		} `json:"synced"`
		Expect struct {
			Keys    []string            `json:"keys"`
			Kinds   map[string]string   `json:"kinds"`
			Options map[string][]string `json:"options"`
		} `json:"expect"`
	}
	for _, c := range decode[[]tcase](t, fxs["extend_standard.json"]["cases"]) {
		got := ExtendStandardProps(byID[c.TypeID], c.Synced.Properties)
		keys := []string{}
		for _, p := range got {
			key := propKey(p)
			keys = append(keys, key)
			if want, ok := c.Expect.Kinds[key]; ok && p["kind"] != want {
				t.Errorf("%s: kind of %s = %v, want %s", c.Name, key, p["kind"], want)
			}
			if want, ok := c.Expect.Options[key]; ok {
				ids := []string{}
				for _, o := range asList(p["options"]) {
					ids = append(ids, o.(map[string]any)["id"].(string))
				}
				if !reflect.DeepEqual(ids, want) {
					t.Errorf("%s: options of %s = %v, want %v", c.Name, key, ids, want)
				}
			}
		}
		if !reflect.DeepEqual(keys, c.Expect.Keys) {
			t.Errorf("%s: keys = %v, want %v", c.Name, keys, c.Expect.Keys)
		}
	}
}

func TestConformance_TaskStatusAliases(t *testing.T) {
	fxs := readFixtures(t, "types")
	type tcase struct {
		TypeID string `json:"type_id"`
		Raw    string `json:"raw"`
		Expect string `json:"expect"`
	}
	for _, c := range decode[[]tcase](t, fxs["task_status_aliases.json"]["cases"]) {
		obj := NormalizeObject(model.Object{
			ID:         "o1",
			TypeID:     c.TypeID,
			Properties: map[string]any{"status": c.Raw},
		})
		if got, _ := obj.Properties["status"].(string); got != c.Expect {
			t.Errorf("type=%s raw=%q: got %q, want %q", c.TypeID, c.Raw, got, c.Expect)
		}
	}
}

func mustRaw(t *testing.T, m map[string]json.RawMessage) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
