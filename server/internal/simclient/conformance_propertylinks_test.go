package simclient

import (
	"reflect"
	"testing"
)

// spec/fixtures/property_links/derive.json: the property_links a client writes on save.
func TestConformance_PropertyLinks(t *testing.T) {
	fx := readFixtures(t, "property_links")["derive.json"]
	for _, c := range decode[[]struct {
		Name       string         `json:"name"`
		ID         string         `json:"id"`
		Properties map[string]any `json:"properties"`
		Expect     []string       `json:"expect"`
	}](t, fx["cases"]) {
		if got := DerivePropertyLinks(c.ID, c.Properties); !reflect.DeepEqual(got, c.Expect) {
			t.Errorf("%s:\n  got  %v\n  want %v", c.Name, got, c.Expect)
		}
	}
}
