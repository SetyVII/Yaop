package simclient

import (
	"encoding/json"
	"os"
	"testing"
)

// spec/fixtures/tags/colors.json: the same tag colour on every client.
func TestConformance_TagColors(t *testing.T) {
	raw, err := os.ReadFile("../../../spec/fixtures/tags/colors.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Palette map[string]string `json:"palette"`
		Read    []struct {
			Value string  `json:"value"`
			Name  *string `json:"name"`
		} `json:"read"`
		Default []struct{ Tag, Key, Name string } `json:"default"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	for name, hex := range fx.Palette {
		if got := TagColorHex(name); got != hex {
			t.Errorf("TagColorHex(%q)=%q want %q", name, got, hex)
		}
	}
	for _, c := range fx.Read {
		want := ""
		if c.Name != nil {
			want = *c.Name
		}
		if got := TagColorName(c.Value); got != want {
			t.Errorf("TagColorName(%q)=%q want %q", c.Value, got, want)
		}
	}
	for _, c := range fx.Default {
		if got := TagKey(c.Tag); got != c.Key {
			t.Errorf("TagKey(%q)=%q want %q", c.Tag, got, c.Key)
		}
		if got := TagDefaultColor(c.Tag); got != c.Name {
			t.Errorf("TagDefaultColor(%q)=%q want %q", c.Tag, got, c.Name)
		}
	}
}
