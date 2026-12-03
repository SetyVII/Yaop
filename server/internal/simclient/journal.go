package simclient

import (
	"math"
	"time"
)

// VaultSettingsID is the hidden object holding vault-wide preferences (spec/object.md §Vault settings).
const VaultSettingsID = "yaop-vault-settings"

// DayStartsAt reads properties.day_starts_at: a number truncated and clamped to 0–6, else 0.
func DayStartsAt(value any) int {
	f, ok := value.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0
	}
	h := int(math.Trunc(f))
	return max(0, min(6, h))
}

// JournalDate is the journal day of a local wall-clock time: the date of local − startHour hours.
func JournalDate(local time.Time, startHour int) string {
	return local.Add(-time.Duration(startHour) * time.Hour).Format("2006-01-02")
}
