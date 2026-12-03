package simclient

import (
	"encoding/json"
	"os"
	"testing"
)

// spec/fixtures/whiteboard/board.json: the same board on every client.
func TestConformance_Whiteboard(t *testing.T) {
	raw, err := os.ReadFile("../../../spec/fixtures/whiteboard/board.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Legacy []struct {
			From   string         `json:"from"`
			Canvas map[string]any `json:"canvas_data"`
			Expect map[string]any `json:"expect"`
		} `json:"legacy"`
		Elements struct {
			Properties map[string]any `json:"properties"`
			ExpectIDs  []string       `json:"expect_ids"`
		} `json:"elements"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	for _, c := range fx.Legacy {
		if got, want := canon(BoardFromLegacy(c.Canvas)), canon(c.Expect); got != want {
			t.Errorf("legacy %s\n  got  %s\n  want %s", c.From, got, want)
		}
	}
	if got, want := canon(BoardElementIDs(fx.Elements.Properties)), canon(fx.Elements.ExpectIDs); got != want {
		t.Errorf("element order\n  got  %s\n  want %s", got, want)
	}
}
