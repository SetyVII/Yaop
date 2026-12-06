package simclient

// Runs spec/fixtures/sync/server_url.json against the reference (spec/sync.md §Server URL).

import (
	"encoding/json"
	"os"
	"testing"
)

func TestServerURLFixture(t *testing.T) {
	raw, err := os.ReadFile("../../../spec/fixtures/sync/server_url.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Accepted []string `json:"accepted"`
		Refused  []string `json:"refused"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	for _, u := range fx.Accepted {
		if !ServerURLOk(u) {
			t.Errorf("ServerURLOk(%q) = false, want true", u)
		}
	}
	for _, u := range fx.Refused {
		if ServerURLOk(u) {
			t.Errorf("ServerURLOk(%q) = true, want false", u)
		}
	}
}
