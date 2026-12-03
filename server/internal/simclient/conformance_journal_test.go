package simclient

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

// spec/fixtures/journal/day_start.json: the same journal day on every client.
func TestConformance_DayStart(t *testing.T) {
	raw, err := os.ReadFile("../../../spec/fixtures/journal/day_start.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Settings struct {
			ID string `json:"id"`
		} `json:"settings_object"`
		Read []struct {
			Value any `json:"value"`
			Hour  int `json:"hour"`
		} `json:"read"`
		Journal []struct {
			Local string `json:"local_time"`
			Start int    `json:"day_starts_at"`
			Date  string `json:"date"`
		} `json:"journal_date"`
	}
	if err := json.Unmarshal(raw, &fx); err != nil {
		t.Fatal(err)
	}
	if fx.Settings.ID != VaultSettingsID {
		t.Errorf("settings id %q", fx.Settings.ID)
	}
	for _, c := range fx.Read {
		if got := DayStartsAt(c.Value); got != c.Hour {
			t.Errorf("DayStartsAt(%v)=%d want %d", c.Value, got, c.Hour)
		}
	}
	for _, c := range fx.Journal {
		local, err := time.ParseInLocation("2006-01-02T15:04", c.Local, time.Local)
		if err != nil {
			t.Fatal(err)
		}
		if got := JournalDate(local, c.Start); got != c.Date {
			t.Errorf("JournalDate(%s, %d)=%s want %s", c.Local, c.Start, got, c.Date)
		}
	}
}
