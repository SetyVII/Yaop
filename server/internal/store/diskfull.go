package store

import "strings"

// IsDiskFull recognizes SQLite's SQLITE_FULL and the OS's ENOSPC in an error,
// so callers answer 507 insufficient_storage instead of a bare 500.
func IsDiskFull(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "disk is full") || strings.Contains(msg, "no space left")
}
